import { SignJWT, jwtVerify } from 'jose';
import { pool } from '../../lib/db.js';
import { getCompany } from '../../env.js';
import { hashPassword, verifyPassword } from '../../lib/crypto.js';
import { signingKey } from '../../lib/signingKey.js';

// 화면에 내보내도 되는 칸만 (password_hash 는 절대 내보내지 않음)
// 본인에게 돌려주는 칸 (로그인·내 정보·프로필 수정). email·phone 은 본인만 — 남에게는 publicProfile 만
// (예외: 사내 전화번호·회사 메일은 프로필 카드 GET /api/users/:userId 에서 같은 회사 사람에게 보여 줌)
const PUBLIC_COLUMNS = `id, username, nickname, department, role, position, title, avatar_url AS avatarUrl,
  work_email AS workEmail, google_email AS googleEmail, office_phone AS officePhone, mobile_phone AS mobilePhone, created_at AS createdAt,
  must_change_password AS mustChangePassword, bot_name AS botName`; // 임시 비밀번호 (0011) · AI 비서 이름 (0031) — 본인에게만 (publicProfile 엔 없음)

// 다른 사람에게 보여도 되는 칸만 (username 은 로그인 아이디라 남에게 보내지 않는다)
export const publicProfile = (u) => ({
  id: u.id,
  nickname: u.nickname,
  department: u.department,
  role: u.role,
  position: u.position ?? null, // 팀원 · 팀장급 (사원 · 팀장, 비어 있으면 사원) — 결재선 자동 채움 · 전결 · 주간보고 확인에 씀
  title: u.title ?? u.position ?? null, // 직책 이름 (대리 · 과장 … 최종 관리자가 관리하는 목록, 0014) — 화면에 보이는 직책
  avatarUrl: u.avatarUrl ?? null,
});

export async function findUserById(id) {
  const [rows] = await pool.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ?`, [id]);
  if (!rows[0]) return null;
  return { ...rows[0], mustChangePassword: Boolean(rows[0].mustChangePassword) }; // D1 은 0/1 숫자로 줘서 참·거짓으로
}

// ── 중복 로그인 막기 (0015, 2026-12-11) ──
// 로그인 확인용: 사용자 + 이 토큰의 로그인(세션) 상태를 한 번에 읽는다 (requireAuth·실시간 연결이 요청마다 부름 → DB 왕복은 예전처럼 한 번).
// 중복 로그인 허용 (0029, 2026-12-18): 로그인 하나 = login_logs 의 한 줄. 그 줄이 열려 있으면(ended_at 없음) 유효
//   sessionOpen: 1 열림 · 0 끝남 · null 기록 없음(0020 전 로그인) / sessionSeen: 그 로그인의 마지막 활동 (requireAuth 가 갱신)
// session_id 는 user 객체에 넣지 않는다 — user 는 화면·다른 코드로 그대로 퍼져 나가니까 따로 돌려줌
export async function findAuthUser(id, sid = null) {
  const [rows] = await pool.query(
    `SELECT ${PUBLIC_COLUMNS}, session_id AS sessionId,
            (SELECT ended_at IS NULL FROM login_logs WHERE user_id = users.id AND session_id = ? ORDER BY id DESC LIMIT 1) AS sessionOpen,
            (SELECT last_seen_at FROM login_logs WHERE user_id = users.id AND session_id = ? ORDER BY id DESC LIMIT 1) AS sessionSeen
       FROM users WHERE id = ?`,
    [sid ?? '', sid ?? '', id],
  );
  if (!rows[0]) return null;
  const { sessionId, sessionOpen, sessionSeen, ...user } = rows[0];
  return {
    user: { ...user, mustChangePassword: Boolean(user.mustChangePassword) },
    sessionId: sessionId ?? null,
    sessionOpen: sessionOpen == null ? null : Number(sessionOpen),
    sessionSeen: sessionSeen ?? null,
  };
}

// 토큰의 sid 로 된 로그인이 아직 살아 있는지
//   - 기록이 있으면 그 줄이 열려 있어야 함 (로그아웃 · 다른 기기에서 끝냄 · 관리자 강제 로그아웃이면 닫힘)
//   - 기록이 없으면(0020 전 로그인) 예전 규칙: users.session_id 와 같아야 함. sid 가 없는 아주 예전 토큰은 session_id 가 비어 있을 때만
export function sessionValid(found, tokenSid) {
  if (!tokenSid) return found.sessionId == null;
  if (found.sessionOpen != null) return found.sessionOpen === 1;
  return found.sessionId === tokenSid;
}

// 세션을 시작 · 끝내는 일과 로그인 기록은 session.service.js (2026-12-17)

// 살아 있는 로그인 하나의 세션 값 (봇이 그 사람 대신 내부 API 를 부를 때 그 세션으로 토큰을 만들려고)
// 중복 로그인 허용 뒤로는 가장 최근에 열린 로그인. 없으면 예전 칸(users.session_id)
export async function currentSessionId(userId) {
  const [[open]] = await pool.query('SELECT session_id AS sid FROM login_logs WHERE user_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1', [userId]);
  if (open) return open.sid;
  const [rows] = await pool.query('SELECT session_id AS sessionId FROM users WHERE id = ?', [userId]);
  const sid = rows[0]?.sessionId ?? null;
  return sid && sid.startsWith('x') ? null : sid; // x… = 끝낸 자리 (session.service deadSid) — 그 값으로 표를 만들지 않음
}

export async function createUser({ username, password, nickname, department, contact = {} }) {
  const passwordHash = await hashPassword(password);
  const [result] = await pool.query(
    'INSERT INTO users (username, password_hash, nickname, department, work_email, google_email, office_phone, mobile_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [username, passwordHash, nickname, department || null, contact.workEmail ?? null, contact.googleEmail ?? null, contact.officePhone ?? null, contact.mobilePhone ?? null],
  );
  return findUserById(result.insertId);
}

// 아이디·비밀번호가 맞으면 사용자, 틀리면 null
export async function checkLogin(username, password) {
  // 아이디는 대소문자 무시로 찾는다 (휴대폰 자판이 첫 글자를 대문자로 바꿔도 로그인되게, 2026-12-09 점검).
  // 양쪽을 다 lower() — 규칙(소문자만)이 생기기 전 대문자 아이디가 있어도 그대로 로그인됨
  const [rows] = await pool.query('SELECT id, password_hash, role FROM users WHERE lower(username) = lower(?)', [username]);
  const row = rows[0];
  if (!row || row.role === 'bot') return null; // 봇 계정은 로그인할 수 없음
  const ok = await verifyPassword(password, row.password_hash);
  return ok ? findUserById(row.id) : null;
}

// 서명 열쇠: 회사마다 다른 로그인용 열쇠 (lib/signingKey.js, 2026-12-22)
//   예전에는 JWT_SECRET 을 그대로 썼다 → 그때 받은 토큰은 서명이 안 맞아 거절되고 다시 로그인하게 됨
const key = () => signingKey('login');

// 토큰 = "이 사람은 id N번, 세션 sid" 라는 서명된 표. 7일 동안 유효
// sid: 로그인할 때 만든 세션 값 (startSession). 요청마다 그 로그인이 살아 있는지 확인해서 끝났으면 401 (sessionValid)
// remember: 로그인 화면의 "로그인 유지" (2026-12-17) → 30일 유효 + rem: 1 표시.
//   30일은 "최대" 기간이다: 계속 써도 30일이 지나면 다시 로그인. "7일 동안 안 쓰면 로그아웃"은 화면(AuthContext)이 rem 을 보고 잰다
//   체크 안 함: 예전처럼 7일 (실제로는 브라우저를 닫으면 화면이 먼저 로그아웃시킴)
export const KEEP_LOGIN_DAYS = 30;
export async function signToken(user, sid = null, { remember = false } = {}) {
  // cid: 회사 코드 (멀티 테넌시, 2026-12-18) — 다른 회사 객체에 이 표를 내밀어도 verifyToken 이 거절
  const cid = getCompany()?.slug;
  const claims = { ...(sid ? { sid } : {}), ...(remember ? { rem: 1 } : {}), ...(cid ? { cid } : {}) };
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(remember ? `${KEEP_LOGIN_DAYS}d` : '7d')
    .sign(await key());
}

// 토큰이 위조·만료면 예외. → { userId, sid } (sid 는 이 기능 전에 받은 토큰이면 null)
export async function verifyToken(token) {
  const { payload } = await jwtVerify(String(token ?? ''), await key(), { algorithms: ['HS256'] });
  const userId = Number(payload.sub);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('bad token');
  // 로그인 토큰에는 typ 이 없다. 다른 용도의 표(2차 인증 표 typ '2fa' 등, trust.service)는 열쇠도 다르지만 혹시 몰라 한 번 더 거름
  if (payload.typ !== undefined) throw new Error('not a login token');
  // 회사가 다른 표 (또는 멀티 테넌시 전에 받은 표) → 거절. 회사마다 DB 가 달라서 같은 번호가 다른 사람일 수 있음
  const company = getCompany();
  if (company && payload.cid !== company.slug) throw new Error('other company token');
  return { userId, sid: typeof payload.sid === 'string' ? payload.sid : null };
}

