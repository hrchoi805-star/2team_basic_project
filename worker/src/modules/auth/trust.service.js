import { SignJWT, jwtVerify } from 'jose';
import { pool, batch, NOW } from '../../lib/db.js';
import { config, getCompany } from '../../env.js';
import { randomHex, hmacHex } from '../../lib/crypto.js';
import { signingKey } from '../../lib/signingKey.js';
import { deviceLabel, deviceKind } from '../../lib/userAgent.js';
import { securityState } from '../security/securityGate.js';

// ── 로그인 2차 인증 · 기억된 브라우저 (2026-12-18, 부팀장 기기 인증) — 0027_trusted_browsers.sql ──
//
// 로그인 순서
//   ① 아이디 · 비밀번호가 맞으면, 이 사람이 등록한 본인 확인 수단(loginMethods)을 본다
//      - 없으면: 예전처럼 바로 로그인 (첫 로그인 → 보안 등록 필수가 켜져 있으면 설정 › 보안으로 잠김, securityGate)
//      - 있는데 이 브라우저가 "기억된 브라우저"면: 바로 로그인 (claimTrust)
//      - 그 밖에는: 진짜 토큰 대신 5분짜리 "2차 인증 표"(ticket)를 준다
//   ② 화면이 수단을 골라 확인 (이메일 코드 · OTP · 패스키 — 확인 함수는 security/ 의 'device' 용도를 그대로 씀)
//   ③ 통과하면 진짜 토큰 + 기억표(rememberBrowser) — 그 기기는 "인증된 기기"가 됨
//
// 인증된 기기 (2026-12-18 바꿈, 종환님 결정 — 한 계정 PC 1대 · 모바일 1대):
//   - 2차 인증을 통과하면 항상 기억 ("이 브라우저 기억하기" 체크는 없앰). 종류(PC · 모바일)마다 하나 → 새 기기가 인증하면 예전 것은 풀림
//   - 기간 없음: 같은 기기면 계속 안 물어봄. 풀리는 때는 같은 종류 새 기기 인증 · 비밀번호 변경 · 임시 비밀번호 · 관리자 해제
//   (예전 #59: 7일 안 쓰면 · 30일이 지나면 풀림, 한 사람 5개)

export const TRUST_PER_KIND = 1; // 종류(PC · 모바일)마다 인증된 기기 수
const NO_EXPIRY = '9999-12-31 23:59:59'; // expires_at 칸이 NOT NULL 이라 아주 먼 날짜
const TICKET_MINUTES = 5;

// SQL 조건: 아직 쓸 수 있는 기억 (예전에 만든 것은 30일 기한이 남아 있을 수 있어서 기한만 봄)
const VALID = `expires_at > ${NOW}`;

// ── 2차 인증 표 (ticket) ──
// "비밀번호는 맞았다"는 짧은 증거. 로그인 토큰과 섞이지 않게 서명 열쇠를 따로 쓴다
//   열쇠: 회사마다 다른 '2차 인증 표' 전용 열쇠 (lib/signingKey.js, 2026-12-22. 예전에는 jwtSecret 뒤에 ':login-2fa' 를 붙여 씀)
//   → 이 표를 Authorization 에 넣어도 verifyToken 에서 서명이 안 맞아 거절됨. typ 도 따로 확인
// rem: 로그인 화면의 "로그인 유지" 체크 — ②를 통과한 뒤 진짜 토큰을 만들 때 그대로 적용
const ticketKey = () => signingKey('login-2fa');

export async function signTicket(userId, { remember = false } = {}) {
  // cid: 회사 코드 (멀티 테넌시) — 다른 회사에서는 이 표로 2차 인증을 이어 갈 수 없게
  return new SignJWT({ typ: '2fa', ...(remember ? { rem: 1 } : {}), cid: getCompany()?.slug ?? null })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${TICKET_MINUTES}m`)
    .sign(await ticketKey());
}

// 표가 맞으면 { userId, remember }, 위조 · 만료면 null
export async function readTicket(ticket) {
  try {
    const { payload } = await jwtVerify(String(ticket ?? ''), await ticketKey(), { algorithms: ['HS256'] });
    const userId = Number(payload.sub);
    if (payload.typ !== '2fa' || !Number.isSafeInteger(userId) || userId <= 0) return null;
    if ((payload.cid ?? null) !== (getCompany()?.slug ?? null)) return null; // 다른 회사에서 받은 표
    return { userId, remember: payload.rem === 1 };
  } catch {
    return null;
  }
}

// ── 이 사람이 로그인 때 쓸 수 있는 수단 ── ['email', 'otp', 'passkey'] 중 등록한 것만
// 보안 등록 필수(securityGate)와 같은 기준: 인증된 회사 메일 · 켜진 OTP · 지금 주소(rpID)에서 만든 패스키
// (패스키는 주소에 묶여 있어서 로컬에서 만든 것은 배포 사이트에서 못 씀 → rpID 가 없으면 패스키는 뺌)
export async function loginMethods(userId, rpID = null) {
  const state = await securityState(userId, rpID);
  if (!state) return [];
  return ['email', 'otp', 'passkey'].filter((m) => state.factors[m]);
}

// ── 기억표 ── 브라우저에 주는 무작위 값. DB 에는 HMAC 해시만
const hashOf = (token) => hmacHex(config.jwtSecret, `trusted-browser:${token}`);
const looksLikeToken = (t) => typeof t === 'string' && /^[0-9a-f]{64}$/.test(t);

// 로그인 때: 이 브라우저가 이 사람의 기억된 브라우저인지. 맞으면 마지막 사용 시각을 지금으로 → 그 기억의 번호 (아니면 null)
// 번호는 로그인 기록(login_logs.trusted_id)에 남겨 기기 관리에서 같은 기기를 한 줄로 묶음 (2026-12-18)
// 표가 아직 없으면(배포가 마이그레이션보다 먼저 나간 경우) 기억이 없는 것으로 봄 → 2차 인증을 물어봄 (로그인이 500 으로 막히지 않게)
// userAgent: 지금 요청의 브라우저 — 인증한 기기와 종류(PC · 모바일)가 다르면 인정하지 않음 (PC 기억표를 모바일인 척 보내 2차 인증을 건너뛰지 못하게)
export async function claimTrust(userId, token, { userAgent = null } = {}) {
  if (!looksLikeToken(token)) return null;
  try {
    const [[found]] = await pool.query(`SELECT id, user_agent AS ua FROM trusted_browsers WHERE user_id = ? AND token_hash = ? AND ${VALID}`, [userId, await hashOf(token)]);
    if (!found) return null;
    if (userAgent !== null && deviceKind(String(userAgent).slice(0, 300)) !== deviceKind(found.ua)) return null;
    await pool.query(`UPDATE trusted_browsers SET last_used_at = ${NOW} WHERE id = ?`, [found.id]);
    const rows = [{ id: found.id }];
    return rows[0]?.id ?? null;
  } catch (err) {
    console.error('[trust] 기억된 브라우저 확인 실패', err);
    return null;
  }
}

// 화면을 쓰는 동안 (하루 한 번쯤): "이 브라우저 아직 쓰고 있어요" → 7일 시계를 다시 0부터.
// 이미 풀린(7일 지남 · 30일 지남 · 해제됨) 기억은 살리지 않는다 → null (화면이 기억표를 지움)
export const touchTrust = claimTrust;

// 2차 인증을 통과했을 때 → { token: 기억표 (한 번만 돌려줌), id }. 이 기기가 그 종류(PC · 모바일)의 인증된 기기가 됨
// 같은 종류의 예전 인증은 지움 (새 기기가 이김). 다른 종류는 그대로
// 지우기 · 넣기는 batch 하나로 (해시 계산처럼 기다리는 일을 먼저 끝내서, 동시에 두 기기가 인증해도 같은 종류가 둘 남지 않게)
export async function rememberBrowser(userId, { userAgent = '', ip = '' } = {}) {
  const token = randomHex(32);
  const hash = await hashOf(token);
  const ua = String(userAgent).slice(0, 300); // 저장하는 글자와 같은 것으로 종류를 정함 (나중에 목록 · 비교가 같은 결과)
  const kind = deviceKind(ua);
  const [old] = await pool.query('SELECT id, user_agent FROM trusted_browsers WHERE user_id = ?', [userId]);
  const replaced = old.filter((r) => deviceKind(r.user_agent) === kind).map((r) => r.id);
  const results = await batch([
    ...(replaced.length ? [['DELETE FROM trusted_browsers WHERE user_id = ? AND id IN (?)', [userId, replaced]]] : []),
    [`DELETE FROM trusted_browsers WHERE user_id = ? AND NOT (${VALID})`, [userId]],
    ['INSERT INTO trusted_browsers (user_id, token_hash, user_agent, ip, expires_at) VALUES (?, ?, ?, ?, ?) RETURNING id', [userId, hash, ua, String(ip).slice(0, 64), NO_EXPIRY]],
  ]);
  return { token, id: results.at(-1).results[0].id };
}

// ── 목록 · 해제 ── (설정 › 보안 › 기억된 브라우저, 관리자 '사용자' 탭)
// currentToken: 지금 이 화면의 기억표 (있으면 그 줄에 current: true — "지금 쓰는 브라우저" 표시)
export async function listTrust(userId, currentToken = null) {
  const currentHash = looksLikeToken(currentToken) ? await hashOf(currentToken) : null;
  const [rows] = await pool.query(
    `SELECT id, token_hash, user_agent, ip, created_at, last_used_at, expires_at FROM trusted_browsers WHERE user_id = ? AND ${VALID} ORDER BY last_used_at DESC, id DESC`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    kind: deviceKind(r.user_agent),
    device: deviceLabel(r.user_agent),
    ip: r.ip,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    expiresAt: r.expires_at,
    current: currentHash !== null && r.token_hash === currentHash,
  }));
}

// 하나 해제 (내 것만). 반환: 지웠으면 true
export async function revokeTrust(userId, id) {
  const [res] = await pool.query('DELETE FROM trusted_browsers WHERE id = ? AND user_id = ?', [id, userId]);
  return res.affectedRows > 0;
}

// 전부 해제 → 지운 개수. 비밀번호를 바꿨을 때 · 임시 비밀번호를 받았을 때도 부름 (recovery.service)
// 표가 아직 없을 때(배포가 마이그레이션보다 먼저 나간 경우)도 비밀번호 바꾸기는 되게 오류는 삼킴
export async function revokeAllTrust(userId) {
  try {
    const [res] = await pool.query('DELETE FROM trusted_browsers WHERE user_id = ?', [userId]);
    return res.affectedRows;
  } catch (err) {
    console.error('[trust] 기억된 브라우저 지우기 실패', err);
    return 0;
  }
}
