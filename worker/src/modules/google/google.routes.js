import { Hono } from 'hono';
import { SignJWT, jwtVerify } from 'jose';
import { config, getCompany } from '../../env.js';
import { randomHex } from '../../lib/crypto.js';
import { signingKey } from '../../lib/signingKey.js';
import { requireAuth } from '../../middleware/requireAuth.js';
import { isConfigured, buildAuthUrl, exchangeCode, revokeToken, googleError, hasScope, CALENDAR_SCOPE, DRIVE_SCOPE } from './google.oauth.js';
import { saveAccount, getAccount, removeAccount, getLostLink, clearLostLink } from './google.store.js';
import { pool } from '../../lib/db.js';
import { listEvents, createEvent } from './google.calendar.js';
import { getFeed, saveFeed, removeFeed, feedResponse, HOLIDAY_FEED } from './google.ical.js';

// /api/google — 구글 캘린더 연동 (사람마다 자기 캘린더). 연결 방법 두 가지:
//   ① 주소로 연결 (ical): 구글 캘린더의 "iCal 비공개 주소"를 붙여 넣기. 콘솔 설정 없이 바로, 보기만
//   ② 구글 계정으로 연결 (oauth): 비밀 값 GOOGLE_CLIENT_ID·SECRET 이 있을 때만. 보기 + 일정 추가
//   둘 다 연결돼 있으면 ② 를 쓴다.
//
//   GET    /status       { configured, connected, mode: 'oauth'|'ical'|null, canAdd, email, connectedAt,
//                           account: { email, calendar, drive } | null }  ← account: 구글 계정 연결 (드라이브 구글 문서도 이것을 씀)
//   PUT    /ical         { url } 주소로 연결 (한 번 받아 보고 저장)
//   GET    /ical-feed    (주소 연결) .ics 파일 그대로 → 브라우저가 해석
//   GET    /holidays     대한민국 공휴일 .ics 그대로 (구글 연결 없어도 됨, 브라우저가 하루 동안 다시 받지 않음)
//   GET    /auth-url?back=/drive/3?file=9   구글 허락 화면 주소 { url } (② 설정 없으면 503). back: 끝나고 돌아갈 화면 (없으면 캘린더)
//   GET    /callback     구글이 돌려보내는 곳 (state 로 누구인지 확인) → back 화면으로 이동
//   DELETE /             연결 끊기 (두 방법 모두)
//   GET    /lost         본인이 끊지 않았는데 끊긴 연결 알림 { lost: { email, reason: 'expired'|'revoked', lostAt } | null }
//   DELETE /lost         알림 닫기 (다시 연결해도 지워짐)
//   GET    /events?from&to   ② 이면 { mode: 'oauth', events }, ① 이면 { mode: 'ical', feed: '/api/google/ical-feed' }
//   POST   /events       일정 추가 (② 만)
const router = new Hono();

// state 는 주소창·방문 기록에 남으므로 로그인 표와 다른 열쇠로 서명한다 (새어도 로그인 표로 쓸 수 없게)
// 열쇠: 회사마다 다른 'google-state' 전용 열쇠 (lib/signingKey.js, 2026-12-22. 예전에는 SHA-256('teamtalk-google-state:' + JWT_SECRET))
//   구글이 돌려보낼 때(/callback)도 index.js stateCompany 가 state 의 c 를 보고 그 회사 객체로 넘기므로 같은 회사 열쇠로 확인됨
const stateKey = () => signingKey('google-state');

// 구글이 돌려보낼 주소: 비밀 값 GOOGLE_REDIRECT_URI 가 있으면 그것, 없으면 지금 접속한 주소 기준
const redirectUriOf = (c) => config.google.redirectUri ?? `${new URL(c.req.url).origin}/api/google/callback`;

// 구글 쪽 오류는 { message, code } 로 (공통 오류 처리는 code 를 같이 보냄)
const needConfig = () => {
  if (!isConfigured()) throw googleError(503, '구글 계정으로 연결은 현재 이용할 수 없어요 (관리자 설정 필요). 주소로 연결을 이용해 주세요.', 'google_not_configured');
};

// 끝나고 돌아갈 화면: 캘린더 또는 드라이브(폴더·파일)만. 다른 주소는 받지 않음 (아무 주소로나 보내는 데 쓰이지 않게)
const BACK_RE = /^\/(w\/calendar|drive(\/\d{1,9})?(\?file=\d{1,9})?)$/;
const backPath = (value) => (typeof value === 'string' && BACK_RE.test(value) ? value : '/w/calendar');

// 지금 쓸 캘린더 연결: 구글 계정(oauth, 캘린더 권한까지 받았을 때) > 주소(ical) > 없음
async function connectionOf(userId) {
  const account = isConfigured() ? await getAccount(userId) : null;
  if (account && hasScope(account.scope, CALENDAR_SCOPE)) return { mode: 'oauth', account };
  const feed = await getFeed(userId);
  if (feed) return { mode: 'ical', feed, account };
  return { mode: null, account };
}

// 공휴일: 구글 연결과 상관없이 누구나 (캘린더 빨간 날)
router.get('/holidays', requireAuth, () => feedResponse(HOLIDAY_FEED, 86400));

router.get('/status', requireAuth, async (c) => {
  const conn = await connectionOf(c.get('user').id);
  // 내가 만든 구글 문서 수 (연결을 끊으면 팀원이 그 문서를 못 열게 되니 화면에서 경고)
  const [[owned]] = conn.account
    ? await pool.query('SELECT COUNT(*) AS n FROM google_files g JOIN files f ON f.id = g.file_id WHERE g.owner_id = ? AND f.deleted_at IS NULL', [c.get('user').id])
    : [[{ n: 0 }]];
  return c.json({
    configured: isConfigured(),
    connected: Boolean(conn.mode),
    mode: conn.mode,
    canAdd: conn.mode === 'oauth',
    email: conn.mode === 'oauth' ? conn.account.email : null,
    connectedAt: (conn.mode === 'oauth' ? conn.account?.connectedAt : conn.feed?.connectedAt) ?? null,
    account: conn.account
      ? { email: conn.account.email, calendar: hasScope(conn.account.scope, CALENDAR_SCOPE), drive: hasScope(conn.account.scope, DRIVE_SCOPE), ownedDocs: Number(owned.n) }
      : null,
  });
});

router.put('/ical', requireAuth, async (c) => {
  const b = await c.req.json().catch(() => ({}));
  await saveFeed(c.get('user').id, b?.url);
  return c.json({ ok: true });
});

router.get('/ical-feed', requireAuth, async (c) => {
  const feed = await getFeed(c.get('user').id);
  if (!feed) throw googleError(409, '구글 캘린더가 연결돼 있지 않아요.', 'google_not_connected');
  return feedResponse(feed.url);
});

router.get('/auth-url', requireAuth, async (c) => {
  needConfig();
  // c: 회사 코드 (멀티 테넌시, 2026-12-18) — 구글이 돌려보낼 때 입구(index.js)가 이걸 보고 회사 객체를 찾음
  const state = await new SignJWT({ n: randomHex(8), b: backPath(c.req.query('back')), c: getCompany()?.slug })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(c.get('user').id))
    .setExpirationTime('10m')
    .sign(await stateKey());
  return c.json({ url: buildAuthUrl(state, redirectUriOf(c)) });
});

// 구글 → 여기 → 시작한 화면(캘린더·드라이브)으로. 결과는 ?google=connected | denied | scope | expired | error
router.get('/callback', async (c) => {
  const redirectUri = redirectUriOf(c);
  let path = '/w/calendar';
  const back = (result) => c.redirect(`${new URL(redirectUri).origin}${path}${path.includes('?') ? '&' : '?'}google=${result}`);
  const { code, state, error } = c.req.query();

  let userId;
  try {
    const { payload } = await jwtVerify(String(state ?? ''), await stateKey(), { algorithms: ['HS256'] });
    if (getCompany() && payload.c !== getCompany().slug) throw new Error('other company state'); // 다른 회사에서 시작한 연결
    userId = Number(payload.sub);
    path = backPath(payload.b);
  } catch {
    return back(error ? 'denied' : 'expired'); // 10분이 지났거나 위조된 state
  }
  if (error) return back('denied'); // 사용자가 "취소"를 누름
  if (!isConfigured() || typeof code !== 'string') return back('error');
  try {
    const got = await exchangeCode(code, redirectUri);
    if (!hasScope(got.scope, CALENDAR_SCOPE) && !hasScope(got.scope, DRIVE_SCOPE)) {
      await revokeToken(got.accessToken); // 허락 화면에서 캘린더·드라이브 체크를 둘 다 뺀 경우
      return back('scope');
    }
    if (!got.refreshToken) return back('error');
    await saveAccount(userId, got);
    return back('connected');
  } catch (err) {
    if (!err.code) console.error(err);
    return back('error');
  }
});

router.delete('/', requireAuth, async (c) => {
  const userId = c.get('user').id;
  await removeFeed(userId);
  const refreshToken = await removeAccount(userId);
  if (refreshToken) await revokeToken(refreshToken);
  return c.json({ ok: true });
});

router.get('/lost', requireAuth, async (c) => c.json({ lost: await getLostLink(c.get('user').id) }));
router.delete('/lost', requireAuth, async (c) => {
  await clearLostLink(c.get('user').id);
  return c.json({ ok: true });
});

router.get('/events', requireAuth, async (c) => {
  const userId = c.get('user').id;
  const conn = await connectionOf(userId);
  if (conn.mode === 'oauth') return c.json({ mode: 'oauth', events: await listEvents(userId, c.req.query('from'), c.req.query('to')) });
  if (conn.mode === 'ical') return c.json({ mode: 'ical', feed: '/api/google/ical-feed' });
  throw googleError(409, '구글 캘린더가 연결돼 있지 않아요.', 'google_not_connected');
});

router.post('/events', requireAuth, async (c) => {
  needConfig();
  return c.json({ event: await createEvent(c.get('user').id, (await c.req.json().catch(() => ({}))) ?? {}) }, 201);
});

export default router;
