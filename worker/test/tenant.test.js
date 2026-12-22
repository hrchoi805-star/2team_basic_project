// 멀티 테넌시 (2026-12-18): 회사 DB 에 넣을 마이그레이션 목록 · 회사 코드 규칙 · 로그인 표의 회사 확인 · R2 회사 폴더
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { setEnv, runWith } from '../src/env.js';
import { companyInputError, SLUG_RULE } from '../src/tenant/platform.js';
import { prefixedBucket } from '../src/tenant/r2Prefix.js';
import { SignJWT } from 'jose';
import { signToken, verifyToken } from '../src/modules/auth/auth.service.js';
import { signingKey } from '../src/lib/signingKey.js';

test('migrations/ 의 파일이 모두 회사 DB 목록(src/tenant/migrations.js)에 순서대로 있음', () => {
  const files = readdirSync(new URL('../migrations/', import.meta.url)).filter((n) => n.endsWith('.sql')).sort();
  const listed = [...readFileSync(new URL('../src/tenant/migrations.js', import.meta.url), 'utf8').matchAll(/\['(\d{4}_[^']+\.sql)'/g)].map((m) => m[1]);
  assert.deepEqual(listed, files, 'migrations/ 에 새 파일을 만들면 src/tenant/migrations.js 에도 한 줄 추가해 주세요');
});

test('회사 코드 규칙', () => {
  assert.ok(SLUG_RULE.test('techup') && SLUG_RULE.test('acme-2'));
  for (const bad of ['ab', 'Acme', '1abc', 'a b', 'a'.repeat(21), '한글회사']) assert.ok(!SLUG_RULE.test(bad), bad);
  assert.match(companyInputError('api', '회사'), /쓸 수 없는/);
  assert.match(companyInputError('acme', 'a'), /2~30자/);
  assert.equal(companyInputError('acme', '에이크미'), null);
});

test('로그인 표: 만든 회사에서만 통과, 다른 회사 · 회사 없는 예전 표 · 파생키 전 표는 거절', async () => {
  const env = { JWT_SECRET: 'test-secret-0123456789' };
  setEnv(env);
  const inCompany = (slug, fn) => runWith({ env, company: { slug, name: slug } }, fn);
  const token = await inCompany('acme', () => signToken({ id: 7 }, 'sid1'));
  assert.equal((await inCompany('acme', () => verifyToken(token))).userId, 7);
  await assert.rejects(inCompany('techup', () => verifyToken(token)));
  // 회사 밖에서는 아예 만들 수 없음 (공용 열쇠로 조용히 서명되지 않게)
  await assert.rejects(signToken({ id: 7 }, 'sid1'), /회사 밖/);
  // 파생키 전에 받은 표 (JWT_SECRET 을 그대로 열쇠로 씀). cid 가 맞아도 서명이 달라 거절 → 배포 뒤 한 번 다시 로그인
  const raw = new TextEncoder().encode(env.JWT_SECRET);
  const old = await new SignJWT({ sid: 'sid1', cid: 'acme' }).setProtectedHeader({ alg: 'HS256' }).setSubject('7').setExpirationTime('7d').sign(raw);
  await assert.rejects(inCompany('acme', () => verifyToken(old)));
  // 멀티 테넌시 전 표 (cid 없음)도 거절
  const legacy = await new SignJWT({ sid: 'sid1' }).setProtectedHeader({ alg: 'HS256' }).setSubject('7').setExpirationTime('7d').sign(raw);
  await assert.rejects(inCompany('acme', () => verifyToken(legacy)));
});

test('서명 열쇠(파생키): 회사마다 · 용도마다 다르고, 같은 회사 · 용도면 항상 같음', async () => {
  const env = { JWT_SECRET: 'test-secret-0123456789' };
  const inCompany = (slug, fn) => runWith({ env, company: { slug, name: slug } }, fn);
  const hex = (k) => Buffer.from(k).toString('hex');
  const acmeLogin = hex(await inCompany('acme', () => signingKey('login')));
  assert.equal(acmeLogin.length, 64); // 32바이트
  assert.equal(hex(await inCompany('acme', () => signingKey('login'))), acmeLogin); // 다시 계산해도 같음 (저장할 필요 없음)
  assert.notEqual(hex(await inCompany('techup', () => signingKey('login'))), acmeLogin); // 회사가 다르면 다름
  assert.notEqual(hex(await inCompany('acme', () => signingKey('download'))), acmeLogin); // 용도가 다르면 다름
  assert.notEqual(acmeLogin, hex(new TextEncoder().encode(env.JWT_SECRET))); // 원본을 그대로 쓰지 않음
  // 원본(JWT_SECRET)이 바뀌면 열쇠도 바뀜 (기억해 둔 값을 잘못 쓰지 않음)
  const other = { JWT_SECRET: 'another-secret-0123456789' };
  assert.notEqual(hex(await runWith({ env: other, company: { slug: 'acme', name: 'acme' } }, () => signingKey('login'))), acmeLogin);
  await assert.rejects(signingKey('login'), /회사 밖/);
  await assert.rejects(inCompany('acme', () => signingKey('Bad Name')), /용도 이름/);
});

test('R2: 회사 폴더를 앞에 붙이고, 첫 회사(prefix 없음)는 그대로', async () => {
  const calls = [];
  const bucket = { get: async (k) => calls.push(['get', k]), put: async (k) => calls.push(['put', k]), delete: async (k) => calls.push(['delete', k]), head: async (k) => calls.push(['head', k]) };
  const acme = prefixedBucket(bucket, 'c/acme/');
  await acme.put('avatars/a.png', 'x');
  await acme.get('drive/1');
  await acme.delete(['a', 'b']);
  assert.deepEqual(calls, [['put', 'c/acme/avatars/a.png'], ['get', 'c/acme/drive/1'], ['delete', ['c/acme/a', 'c/acme/b']]]);
  assert.equal(prefixedBucket(bucket, ''), bucket);
});

test('내려받기 주소 · 봇 표: 만든 회사에서만 통과', async () => {
  const { signDownload, verifyDownload } = await import('../src/modules/drive/downloadLink.js');
  const { signPayload, verifyPayload } = await import('../src/modules/bot/actionToken.js');
  const env = { JWT_SECRET: 'test-secret-0123456789' };
  const inCompany = (slug, fn) => runWith({ env, company: { slug, name: slug } }, fn);
  const link = await inCompany('acme', () => signDownload(5, 9));
  assert.equal((await inCompany('acme', () => verifyDownload(link))).fileId, 9);
  await assert.rejects(inCompany('techup', () => verifyDownload(link)));
  const t = await inCompany('acme', () => signPayload({ a: 1 }, 'bot-action', '5m'));
  assert.equal((await inCompany('acme', () => verifyPayload(t, 'bot-action'))).a, 1);
  assert.equal(await inCompany('techup', () => verifyPayload(t, 'bot-action')), null);
  // 용도가 다른 표끼리 대신 쓸 수 없음 (열쇠부터 다름)
  assert.equal(await inCompany('acme', () => verifyPayload(t, 'bot-share')), null);
  const login = await inCompany('acme', () => signToken({ id: 5 }, 'sid1'));
  await assert.rejects(inCompany('acme', () => verifyDownload(login)));
  assert.equal(await inCompany('acme', () => verifyPayload(login, 'bot-action')), null);
  await assert.rejects(inCompany('acme', () => verifyToken(link)));
});

test('모듈 기억 · 횟수 제한은 회사마다 따로 (같은 사람 번호라도)', async () => {
  const { perCompany, tenantKey } = await import('../src/env.js');
  const { createLimiter } = await import('../src/lib/rateLimit.js');
  const env = { JWT_SECRET: 'test-secret-0123456789' };
  const inCompany = (slug, fn) => runWith({ env, company: { slug, name: slug } }, fn);
  const one = perCompany(0);
  inCompany('acme', () => one.set(5));
  assert.equal(inCompany('acme', () => one.get()), 5);
  assert.equal(inCompany('techup', () => one.get()), 0);
  assert.notEqual(inCompany('acme', () => tenantKey(2)), inCompany('techup', () => tenantKey(2)));
  const limit = createLimiter({ windowMs: 60_000, max: 1 });
  inCompany('acme', () => limit.hit('user:2'));
  assert.ok(inCompany('acme', () => limit.blockedFor('user:2')) > 0);
  assert.equal(inCompany('techup', () => limit.blockedFor('user:2')), 0);
});
