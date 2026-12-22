import { config, getCompany } from '../env.js';

// ── 회사 · 용도별 서명 열쇠 (파생키, 2026-12-22) ──
//
// 왜 필요한가
//   예전에는 JWT_SECRET 하나를 그대로 모든 표(로그인 토큰 · 2차 인증 표 · 내려받기 주소 · 봇 표 · 구글 state)의 서명 열쇠로 썼다.
//   회사가 달라도 열쇠가 같아서, 다른 회사 표를 막는 건 표 안의 회사 코드(cid) 검사 하나뿐이었다.
//   → 회사마다 · 용도마다 다른 열쇠로 서명해서, cid 검사를 빠뜨리는 실수가 있어도 서명 단계에서 거절되게 한다.
//
// 어떻게 만드나
//   열쇠 = HMAC-SHA256(JWT_SECRET, "jwt:v1:<회사 코드>:<용도>")  → 32바이트
//   - 새 비밀 값을 만들거나 저장하지 않는다. 같은 JWT_SECRET · 회사 코드 · 용도면 언제 계산해도 같은 열쇠가 나온다
//     (그래서 DB 테이블 · 마이그레이션 · Cloudflare 설정 변경이 없고, 회사가 새로 생겨도 할 일이 없다)
//   - HMAC 는 한쪽으로만 계산된다: 열쇠 하나가 새도 JWT_SECRET 이나 다른 회사 · 다른 용도 열쇠는 알아낼 수 없다
//   - 단, JWT_SECRET 자체가 새면 공식(이 파일)과 회사 코드로 모든 열쇠를 계산할 수 있다 → 원본 관리가 가장 중요
//   - v1: 나중에 계산 방식을 바꿔야 하면 v2 로 올려서 옛 표를 한 번에 무효로 만들 수 있게 붙여 둔 판 번호
//
// 쓰지 않는 곳 (JWT_SECRET 을 그대로 두어야 하는 곳)
//   - DB 에 저장된 값을 만드는 데 쓰인 곳: 기억된 브라우저 해시(trust.service hashOf), OTP · 구글 암호화(otpKey · tokenKey),
//     이메일 인증 코드 해시 → 열쇠가 바뀌면 저장된 값을 못 풀거나 못 맞춰 봄
//   - 회사가 정해지기 전 단계(tenant/platformMail.js): 회사 코드가 없음
//
// 회사 밖에서 부르면 에러를 낸다
//   회사 코드 없이 "공용 열쇠"로 조용히 서명되면 회사별 분리가 깨지므로, 일부러 실패시킨다.
//   서명 · 확인하는 곳은 모두 회사 객체(Realtime.run) 안에서 돈다 — 구글 콜백도 index.js stateCompany 로 회사 객체에 들어옴

const enc = new TextEncoder();
const VERSION = 'v1';

// 용도 이름: 소문자 · 숫자 · '-' · ':' 만 (봇 표는 'bot:bot-action' 처럼 audience 를 붙여 씀)
const PURPOSE_RULE = /^[a-z0-9][a-z0-9:-]*$/;

// 계산 결과 기억: "회사|용도" → { secret, key }
// HMAC 한 번은 아주 가볍지만, 요청마다 importKey 를 다시 하지 않게 isolate 안에서 재사용한다.
// secret 도 같이 기억해서 JWT_SECRET 이 바뀌면(테스트 · 다른 env) 옛 열쇠를 쓰지 않고 다시 계산한다.
// 회사 수 × 용도 수(5~6개)만큼만 쌓이므로 따로 비우지 않음
const cache = new Map();

/**
 * 지금 회사 · 주어진 용도의 서명 열쇠 (jose SignJWT.sign / jwtVerify 에 그대로 넣는 Uint8Array)
 * @param {string} purpose 'login' | 'login-2fa' | 'download' | 'google-state' | 'bot:<audience>'
 * @returns {Promise<Uint8Array>}
 */
export async function signingKey(purpose) {
  if (typeof purpose !== 'string' || !PURPOSE_RULE.test(purpose)) throw new Error(`서명 열쇠 용도 이름이 잘못됐어요: ${purpose}`);
  const slug = getCompany()?.slug;
  if (!slug) throw new Error('회사 밖에서는 서명 열쇠를 만들 수 없어요. (회사 객체 안에서 불러야 함)');

  const secret = config.jwtSecret; // 없거나 16자 미만이면 env.js 가 에러를 냄
  const id = `${slug}|${purpose}`;
  const hit = cache.get(id);
  if (hit && hit.secret === secret) return hit.key;

  const master = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const key = new Uint8Array(await crypto.subtle.sign('HMAC', master, enc.encode(`jwt:${VERSION}:${slug}:${purpose}`)));
  cache.set(id, { secret, key });
  return key;
}
