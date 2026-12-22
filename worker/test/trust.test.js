// 로그인 2차 인증 · 기억된 브라우저 (2026-12-18): 실제 migrations 를 메모리 SQLite 에 넣고 trust.service 를 그대로 돌린다
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setEnv, runWith } from '../src/env.js';
import { signToken, verifyToken } from '../src/modules/auth/auth.service.js';
import {
  signTicket,
  readTicket,
  loginMethods,
  claimTrust,
  touchTrust,
  rememberBrowser,
  listTrust,
  revokeTrust,
  revokeAllTrust,
  TRUST_PER_KIND,
} from '../src/modules/auth/trust.service.js';

const dir = new URL('../migrations/', import.meta.url);
let db;
let env; // beforeEach 에서 만든 env (회사 안에서 돌릴 때 같은 DB 를 쓰려고)

function prepare(sql, args = []) {
  const all = () => {
    const st = db.prepare(sql);
    if (st.columns().length) return { results: st.all(...args).map((r) => ({ ...r })), meta: {} };
    const r = st.run(...args);
    return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  return { bind: (...a) => prepare(sql, a), all: async () => all(), now: all };
}

const ID = 201;
const OTHER = 202;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// 기억의 마지막 사용 · 만료 시각을 과거로 돌리기 (날짜 계산은 서버와 같은 KST 글자)
const setTimes = (sqlLastUsed, sqlExpires) =>
  db.prepare(`UPDATE trusted_browsers SET last_used_at = datetime('now', '+9 hours', ?), expires_at = datetime('now', '+9 hours', ?)`).run(sqlLastUsed, sqlExpires);

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  db.prepare("INSERT INTO users (id, username, password_hash, nickname, work_email) VALUES (201, 'u201', 'x', '사람201', 'me@company.com'), (202, 'u202', 'x', '사람202', NULL)").run();
  // batch: 인증된 기기 바꾸기(rememberBrowser)가 지우기 · 넣기를 한 번에 함 (2026-12-18) — 순서대로 실행 (트랜잭션은 생략)
  const batch = async (stmts) => stmts.map((st) => st.now());
  env = { JWT_SECRET: 'test-secret-0123456789', DB: { prepare, batch } };
  setEnv(env);
});

test('2차 인증 표: 읽히고, 로그인 토큰으로는 못 씀 (반대도)', () =>
  // 서명 열쇠가 회사마다 달라서(lib/signingKey.js) 표는 회사 객체 안에서만 만들고 읽을 수 있음
  runWith({ env, company: { slug: 'acme', name: 'acme' } }, async () => {
    const ticket = await signTicket(ID, { remember: true });
    assert.deepEqual(await readTicket(ticket), { userId: ID, remember: true });
    assert.deepEqual(await readTicket(await signTicket(ID)), { userId: ID, remember: false });
    await assert.rejects(verifyToken(ticket)); // 표를 Authorization 에 넣어도 거절 (열쇠가 다름)
    assert.equal(await readTicket(await signToken({ id: ID }, 'sid1')), null); // 로그인 토큰은 표가 아님
    assert.equal(await readTicket('엉터리'), null);
  }));

test('로그인 수단: 등록한 것만 (회사 메일 인증 · OTP · 지금 주소의 패스키)', async () => {
  assert.deepEqual(await loginMethods(ID, 'localhost'), []);
  db.prepare("UPDATE users SET work_email_verified = 'me@company.com' WHERE id = 201").run();
  assert.deepEqual(await loginMethods(ID, 'localhost'), ['email']);
  db.prepare("UPDATE users SET otp_enabled_at = '2026-12-18 10:00:00' WHERE id = 201").run();
  db.prepare("INSERT INTO passkeys (user_id, credential_id, public_key, name, rp_id) VALUES (201, 'cred1', 'pk', '노트북', 'localhost')").run();
  assert.deepEqual(await loginMethods(ID, 'localhost'), ['email', 'otp', 'passkey']);
  assert.deepEqual(await loginMethods(ID, 'teamtalk.example.dev'), ['email', 'otp']); // 다른 주소에서 만든 패스키는 못 씀
  assert.deepEqual(await loginMethods(ID, null), ['email', 'otp']);
  assert.deepEqual(await loginMethods(OTHER, 'localhost'), []);
});

test('기억하기 → 그 사람 · 그 기억표로만 통과, DB 에는 해시만', async () => {
  const token = (await rememberBrowser(ID, { userAgent: CHROME, ip: '1.2.3.4' })).token;
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.ok(!db.prepare('SELECT token_hash FROM trusted_browsers').get().token_hash.includes(token));
  assert.equal(Boolean(await claimTrust(ID, token)), true);
  assert.equal(Boolean(await claimTrust(OTHER, token)), false); // 다른 사람이 그 브라우저에서 로그인하면 기억 안 됨
  assert.equal(Boolean(await claimTrust(ID, 'f'.repeat(64))), false);
  assert.equal(Boolean(await claimTrust(ID, undefined)), false);
  const [b] = await listTrust(ID, token);
  assert.equal(b.device, 'Chrome · Windows');
  assert.equal(b.ip, '1.2.3.4');
  assert.equal(b.current, true);
  assert.equal((await listTrust(ID))[0].current, false);
});

// 2026-12-18 바꿈 (종환님 결정): 인증된 기기는 기간 없이 유지, PC · 모바일 종류마다 하나 (새 기기가 이김)
test('기간 없음: 오래 안 써도 그 기기면 계속 통과', async () => {
  const token = (await rememberBrowser(ID, { userAgent: CHROME })).token;
  db.prepare("UPDATE trusted_browsers SET created_at = datetime('now', '+9 hours', '-90 days'), last_used_at = datetime('now', '+9 hours', '-60 days')").run();
  assert.equal(Boolean(await claimTrust(ID, token)), true);
  assert.equal(Boolean(await touchTrust(ID, token)), true);
  // 예전 규칙으로 만든 기억(30일 기한)은 기한이 지나면 끝
  db.prepare("UPDATE trusted_browsers SET expires_at = datetime('now', '+9 hours', '-1 minutes')").run();
  assert.equal(Boolean(await claimTrust(ID, token)), false);
});

test(`PC · 모바일 종류마다 ${TRUST_PER_KIND}개 — 같은 종류 새 기기를 인증하면 예전 것은 풀림, 다른 종류는 그대로`, async () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
  const pc1 = (await rememberBrowser(ID, { userAgent: CHROME })).token;
  const phone = (await rememberBrowser(ID, { userAgent: IPHONE })).token;
  (await rememberBrowser(OTHER, { userAgent: MAC })).token; // 다른 사람 것은 상관없음
  assert.deepEqual((await listTrust(ID)).map((t) => t.kind).sort(), ['mobile', 'pc']);
  const pc2 = (await rememberBrowser(ID, { userAgent: MAC })).token; // 새 PC
  assert.equal(Boolean(await claimTrust(ID, pc1)), false); // 예전 PC 는 풀림
  assert.equal(Boolean(await claimTrust(ID, pc2)), true);
  assert.equal(Boolean(await claimTrust(ID, phone)), true); // 모바일은 그대로
  assert.equal((await listTrust(ID)).length, 2);
  assert.equal((await listTrust(OTHER)).length, 1);
});

test('해제: 하나 (내 것만) · 전부', async () => {
  const a = (await rememberBrowser(ID, { userAgent: CHROME })).token;
  const b = (await rememberBrowser(ID, { userAgent: 'Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36' })).token; // 다른 종류(모바일)라 둘 다 남음
  const theirs = (await rememberBrowser(OTHER)).token;
  const [first] = await listTrust(ID, a);
  const otherId = (await listTrust(OTHER))[0].id;
  assert.equal(await revokeTrust(ID, otherId), false); // 남의 것은 못 지움
  assert.equal(Boolean(await claimTrust(OTHER, theirs)), true);
  const aId = (await listTrust(ID, a)).find((x) => x.current).id;
  assert.ok(first);
  assert.equal(await revokeTrust(ID, aId), true);
  assert.equal(Boolean(await claimTrust(ID, a)), false);
  assert.equal(Boolean(await claimTrust(ID, b)), true);
  assert.equal(await revokeAllTrust(ID), 1);
  assert.equal(Boolean(await claimTrust(ID, b)), false);
  assert.equal(Boolean(await claimTrust(OTHER, theirs)), true);
});

test('인증된 기기는 같은 종류에서만: PC 기억표를 모바일 브라우저로 보내면 2차 인증을 건너뛰지 못함', async () => {
  const token = (await rememberBrowser(ID, { userAgent: CHROME })).token;
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
  assert.equal(Boolean(await claimTrust(ID, token, { userAgent: CHROME })), true);
  assert.equal(Boolean(await claimTrust(ID, token, { userAgent: IPHONE })), false);
});
