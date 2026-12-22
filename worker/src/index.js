import { Hono } from 'hono';
import { runWith } from './env.js';
import { findCompany, listCompanies, searchCompanies, claimCompany, removeCompany, companyInputError } from './tenant/platform.js';
import { PlatformMailError, cleanEmail, sendNewCompanyCode, claimNewCompanyCode, restoreNewCompanyCode, reserveFind, mailCompanyCodes, demoMail } from './tenant/platformMail.js';
import { createLimiter, tooMany, clientIp } from './lib/rateLimit.js';
import { cellStub, tenantRequest } from './tenant/route.js';
import { Scalar } from '@scalar/hono-api-reference';
import { openApiSpec } from './openapi.js';
export { Realtime } from './realtime/Realtime.js';

// ── TAVO Worker 입구 (멀티 테넌시, 2026-12-18) ──
// 화면(정적 파일)은 Cloudflare 가 바로 주고, /api · /ws · /uploads 만 여기로 온다 (wrangler.jsonc run_worker_first).
// 여기서는 "어느 회사 요청인지"만 정해서 그 회사 객체(Durable Object)로 넘긴다. 실제 API 는 회사 객체 안의 app.js
//   회사 고르기: 머리글 X-Company → 주소 ?company= (WebSocket) → 쿠키 tt_company (사진 <img> · 구글 연동처럼 머리글을 못 붙이는 요청)
//   → 회사 목록(D1 companies)에 없으면 404, 아예 없으면 400 (화면이 회사 코드 입력으로 보냄)
// 회사를 잘못 골라도 다른 회사 데이터를 볼 수는 없다: 로그인 표에 회사 코드(cid)가 들어 있고 회사 객체가 맞는지 확인함 (auth.service verifyToken)
//
// 여기서 직접 하는 것 (회사 위의 일)
//   GET  /api/platform/companies?q=     회사 찾기 (이름 일부 · 코드 앞부분) → { companies: [{ slug, name }] } 최대 5개 (로그인 화면 자동 완성)
//   GET  /api/platform/companies/:slug  회사 코드 확인 → { company: { slug, name } }  (로그인 · 가입 화면)
//   POST /api/platform/email-code       새 회사 만들기 전 최종 관리자 메일 인증 코드 { email } → { sentTo, demo, demoCode? }
//   POST /api/platform/companies        새 회사 만들기 { company: { slug, name }, owner: { 가입 칸 그대로 }, emailCode } → { company, token, user }
//                                       만든 사람이 그 회사의 최종 관리자(회사 메일 인증됨). 회사 기본 구성(부서 6개 · 자유 채팅방 · 공유 폴더 · 봇 …)은 migrations 의 기본값 (공지방은 0034 에서 뺌)
//   POST /api/platform/find-company     회사 코드 찾기 (최종 관리자만) { email } → 그 메일이 최종 관리자인 회사 코드를 메일로. 답은 늘 같음
const platform = new Hono();
platform.use('*', (c, next) => runWith({ env: c.env, ctx: c.executionCtx }, next));

const bad = (c, status, message, code) => c.json({ message, ...(code ? { code } : {}) }, status);
const mailError = (c, err) => {
  if (!(err instanceof PlatformMailError)) throw err;
  return c.json({ message: err.message, ...(err.code ? { code: err.code } : {}), ...(err.wait ? { wait: err.wait } : {}) }, err.status);
};
// 메일 보내기 · 회사 만들기 횟수 제한 (IP 마다, 입구 isolate 메모리 — 시연 규모)
const mailPerIp = createLimiter({ windowMs: 60 * 60 * 1000, max: 10 });
const createPerIp = createLimiter({ windowMs: 60 * 60 * 1000, max: 10 }); // 맞든 틀리든 시도마다 셈 (코드 맞혀 보기 막기)

platform.get('/api/platform/companies', async (c) => c.json({ companies: await searchCompanies(c.req.query('q')) }));

platform.get('/api/platform/companies/:slug', async (c) => {
  const company = await findCompany(c.req.param('slug'));
  return company ? c.json({ company }) : bad(c, 404, '없는 회사 코드예요. 회사 코드를 다시 확인해 주세요.', 'COMPANY_NOT_FOUND');
});

platform.post('/api/platform/companies', async (c) => {
  const b = (await c.req.json().catch(() => null)) ?? {};
  const slug = String(b.company?.slug ?? '').trim().toLowerCase();
  const name = String(b.company?.name ?? '').trim();
  const error = companyInputError(slug, name);
  if (error) return bad(c, 400, error);
  if (!b.owner || typeof b.owner !== 'object') return bad(c, 400, '최종 관리자 계정 정보를 적어 주세요.');
  const ip = clientIp(c);
  const wait = createPerIp.blockedFor(ip);
  if (wait) return tooMany(c, wait, '회사 만들기');

  createPerIp.hit(ip);

  // 최종 관리자 회사 메일 인증 (회사 코드 찾기 메일을 받을 수 있게). 맞으면 코드를 바로 잡아 둠(한 코드로 회사 하나), 실패하면 되돌림
  let claim;
  try {
    claim = await claimNewCompanyCode(b.owner.workEmail, b.emailCode);
  } catch (err) {
    return mailError(c, err);
  }
  const verifiedEmail = claim.email;
  const giveBack = () => restoreNewCompanyCode(claim).catch((e) => console.error('[new company] 코드 되돌리기 실패', e));

  const claimed = await claimCompany(slug, name);
  if (claimed.error) {
    await giveBack();
    return bad(c, 409, claimed.error);
  }
  // 최종 관리자 = 그 회사의 가입 API 를 그대로 (입력 규칙 · 약관 동의 · 비밀번호 정책 같음) + 역할만 owner 로 (Realtime.bootstrapOwner)
  const headers = new Headers(c.req.raw.headers); // IP · 브라우저 정보는 그대로 (가입 기록 · 횟수 제한)
  headers.delete('Content-Length');
  headers.set('Content-Type', 'application/json');
  const signup = new Request(new URL('/api/auth/signup', c.req.url), { method: 'POST', headers, body: JSON.stringify(b.owner) });
  try {
    const res = await cellStub(c.env, slug).fetch(tenantRequest(signup, claimed.company, { bootstrap: true, verifiedEmail }));
    const data = await res.json().catch(() => ({}));
    if (res.status !== 201) {
      await removeCompany(slug); // 자리만 잡힌 회사가 남지 않게 (회사 DB 는 사람 없이 남지만, 같은 코드로 다시 만들면 그대로 씀)
      await giveBack();
      return c.json(data, res.status);
    }
    return c.json({ company: claimed.company, ...data }, 201);
  } catch (err) {
    // 응답을 못 받았어도 최종 관리자는 만들어졌을 수 있음 → 사람이 있으면 회사를 남김 (지우면 그 코드를 다시 못 씀: "이미 사람이 있는 회사")
    const made = await cellStub(c.env, slug)
      .hasPeople(claimed.company)
      .catch(() => false);
    if (!made) {
      await removeCompany(slug).catch(() => {});
      await giveBack();
    }
    throw err;
  }
});

platform.post('/api/platform/email-code', async (c) => {
  const ip = clientIp(c);
  const wait = mailPerIp.blockedFor(ip);
  if (wait) return tooMany(c, wait, '메일 보내기');
  const { email } = (await c.req.json().catch(() => null)) ?? {};
  try {
    const result = await sendNewCompanyCode(email);
    mailPerIp.hit(ip);
    return c.json({ sentTo: cleanEmail(email), ...result });
  } catch (err) {
    return mailError(c, err);
  }
});

// 회사 코드 찾기: 회사마다 그 메일의 최종 관리자가 있는지 물어봄 (회사 최대 5개라 하나씩). 있든 없든 같은 답
platform.post('/api/platform/find-company', async (c) => {
  const ip = clientIp(c);
  const wait = mailPerIp.blockedFor(ip);
  if (wait) return tooMany(c, wait, '회사 코드 찾기');
  const email = cleanEmail(((await c.req.json().catch(() => null)) ?? {}).email);
  if (!email) return bad(c, 400, '메일 주소 모양을 확인해 주세요. (예: name@company.com)');
  mailPerIp.hit(ip);
  try {
    await reserveFind(email); // 같은 메일 1분 간격 (있든 없든 똑같이)
  } catch (err) {
    return mailError(c, err);
  }
  const findMine = async () => {
    const mine = [];
    for (const company of await listCompanies()) {
      const yes = await cellStub(c.env, company.slug)
        .ownerHasEmail({ slug: company.slug, name: company.name }, email)
        .catch((err) => (console.error(`[${company.slug}] 회사 코드 찾기 실패`, err), false));
      if (yes) mine.push({ slug: company.slug, name: company.name });
    }
    return mine;
  };
  const message = '최종 관리자 메일이 맞으면 회사 코드를 보냈어요. 메일함을 확인해 주세요.';
  // 메일 설정이 없는 로컬(시연 모드)만 화면에 목록. 배포에서는 응답을 먼저 주고 찾기 · 메일은 뒤에서 → 걸리는 시간이 같음
  if (demoMail()) return c.json({ ok: true, message, demo: true, companies: await findMine() });
  c.executionCtx.waitUntil(
    findMine()
      .then((mine) => mailCompanyCodes(email, mine))
      .catch((err) => console.error('[find company] 메일 실패', err)),
  );
  return c.json({ ok: true, message });
});

// 회사 없이 서버만 살아 있는지 (회사를 고른 요청은 회사 객체의 /api/health 로 — DB 까지 확인)
platform.get('/api/health', async (c, next) => (companySlug(c) ? next() : c.json({ ok: true, platform: true, time: new Date().toISOString() })));

// 구글 연동 콜백은 구글이 보내 주는 요청이라 머리글이 없다 → 쿠키, 없으면 state 에 적어 둔 회사 코드 (서명 확인은 회사 객체가 함)
function stateCompany(c) {
  if (!c.req.path.startsWith('/api/google/callback')) return null;
  try {
    const part = String(c.req.query('state') ?? '').split('.')[1] ?? '';
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).c ?? null;
  } catch {
    return null;
  }
}

function cookie(c, name) {
  const found = (c.req.header('Cookie') ?? '').split(';').map((s) => s.trim()).find((s) => s.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : null;
}

// 구글 콜백은 서명된 state 의 회사를 먼저 (연결하는 사이 다른 탭에서 회사를 바꿨어도 시작한 회사로)
const companySlug = (c) => stateCompany(c) || c.req.header('X-Company') || c.req.query('company') || cookie(c, 'tt_company');

async function toCompany(c) {
  const slug = companySlug(c);
  if (!slug) return bad(c, 400, '회사 코드를 먼저 입력해 주세요.', 'COMPANY_REQUIRED');
  const company = await findCompany(slug);
  if (!company) return bad(c, 404, '없는 회사 코드예요. 회사 코드를 다시 확인해 주세요.', 'COMPANY_NOT_FOUND');
  return cellStub(c.env, company.slug).fetch(tenantRequest(c.req.raw, company));
}

// API 문서 (2026-12-23): 회사를 고르기 전에 줌 → 회사와 상관없이 같은 문서, 회사 데이터는 건드리지 않음 (명세: openapi.js)
platform.get('/api/doc', (c) => c.json(openApiSpec));
platform.get('/api/swagger', Scalar({ url: '/api/doc', pageTitle: 'TeamTalk API' }));

platform.all('/api/*', toCompany);
platform.get('/ws', toCompany);
platform.get('/uploads/*', toCompany);

platform.onError((err, c) => {
  console.error(err);
  return c.json({ message: '서버 오류가 났어요.' }, 500);
});

export default {
  fetch: platform.fetch,
  // 예약 실행 (wrangler.jsonc triggers.crons, 2시간마다): 회사마다 그 회사 객체 안에서 (tenant/scheduled.js)
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      runWith({ env, ctx }, async () => {
        for (const company of await listCompanies()) {
          await cellStub(env, company.slug)
            .runScheduled({ slug: company.slug, name: company.name })
            .catch((err) => console.error(`[${company.slug}] 예약 실행 실패`, err));
        }
      }),
    );
  },
};
