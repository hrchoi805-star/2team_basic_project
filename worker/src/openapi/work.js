// 업무 기능: 공지 · 구글 캘린더 연동 · AI 봇 · 문제 신고
//   modules/notices/notices.routes.js · google/google.routes.js · bot/bot.routes.js · opsReports/opsReports.routes.js
import { REPORT_PAGES, TITLE_MAX, BODY_MAX } from '../modules/opsReports/opsReports.service.js';
import { op, obj, str, int, num, bool, arr, nullable, date, time, pathParam, query, range, paging, ok } from './common.js';

const N = 'Notices';
const G = 'Google';
const B = 'Bot';
const O = 'OpsReports';
const noticeId = pathParam('id', '공지 번호');
const notice = obj({ notice: obj({}, [], '공지 (id, scope, department, title, body, must, pinned, files, event…, author, read, starred …)') }, ['notice']);
const ics = { type: 'string' };

export const tags = [
  { name: N, description: '공지. 쓰기 권한: 전체 공지 = 관리자, 부서 공지 = 그 부서 팀장 · 관리자 (목록의 canWrite 참고)' },
  { name: G, description: '구글 캘린더 연동 (사람마다 자기 캘린더): ① iCal 비공개 주소로 연결(보기만) ② 구글 계정으로 연결(보기 + 일정 추가, 서버 설정이 있을 때만)' },
  { name: B, description: 'AI 비서. 질문 · 답은 채팅 메시지(실시간)로 오가고, 여기는 봇 방 열기 · 상태 · 파일 글 받기' },
  { name: O, description: '설정 › 문제 신고. 관리자 처리는 POST /api/admin/ops/reports/{id}/handle' },
];

const noticeInput = obj(
  {
    scope: str('대상', { enum: ['all', 'department'] }),
    department: str('scope=department 일 때 부서 이름'),
    title: str('제목'),
    body: str('내용'),
    must: bool('필독'),
    pinned: bool('위에 고정'),
    fileIds: arr(int(), '첨부할 드라이브 파일 번호'),
    eventDate: nullable(date('일시가 있는 공지: 날짜 (캘린더에 보임)')),
    eventStart: nullable(time('시작 시각')),
    eventEnd: nullable(time('끝 시각')),
  },
  ['scope', 'title', 'body'],
);

export const paths = {
  // ── 공지 ──
  '/api/notices': {
    get: op({
      tag: N,
      summary: '공지 목록',
      params: [query('q', '제목 · 내용 · 쓴 사람 검색'), ...paging(100, 100)],
      res: {
        200: [
          '목록',
          obj(
            {
              notices: arr(obj({})),
              total: int(),
              unread: int('안 읽은 공지 수'),
              canWrite: obj({ all: bool('전체 공지를 쓸 수 있는지'), departments: arr(str(), '공지를 쓸 수 있는 부서') }),
            },
            ['notices', 'total'],
          ),
        ],
      },
    }),
    post: op({ tag: N, summary: '공지 쓰기', body: noticeInput, res: { 201: ['쓴 공지', notice] }, errors: [400] }),
  },
  '/api/notices/events': {
    get: op({
      tag: N,
      summary: '캘린더용 일시 공지',
      description: '그 기간에 일시가 있는 공지 (내가 대상이거나 내가 쓴 것).',
      params: range('조회'),
      res: { 200: ['공지 일정', obj({ events: arr(obj({})) }, ['events'])] },
      errors: [400],
    }),
  },
  '/api/notices/{id}': {
    parameters: [noticeId],
    get: op({ tag: N, summary: '공지 하나', description: '고칠 수 있는 사람에게는 readers: { read, unread } 도.', res: { 200: ['공지', notice] }, errors: [404] }),
    patch: op({ tag: N, summary: '공지 고치기', description: '전체를 다시 보내요.', body: noticeInput, res: { 200: ['고친 공지', notice] }, errors: [400, 404] }),
    delete: op({ tag: N, summary: '공지 지우기', res: { 200: ['지움', ok] }, errors: [404] }),
  },
  '/api/notices/{id}/read': {
    post: op({ tag: N, summary: '읽음 표시', params: [noticeId], res: { 200: ['읽음', ok] }, errors: [404] }),
  },
  '/api/notices/{id}/remind': {
    post: op({
      tag: N,
      summary: '안 읽은 사람에게 다시 알림',
      description: '10분에 한 번.',
      params: [noticeId],
      res: { 200: ['보낸 수', obj({ sent: int() }, ['sent'])] },
      errors: [404, 429],
    }),
  },
  '/api/notices/{id}/star': {
    put: op({
      tag: N,
      summary: '★ 중요 표시',
      description: '나만 보여요.',
      params: [noticeId],
      body: obj({ on: bool() }, ['on']),
      res: { 200: ['결과', obj({ starred: bool() }, ['starred'])] },
      errors: [404],
    }),
  },

  // ── 구글 ──
  '/api/google': {
    delete: op({ tag: G, summary: '연결 끊기 (두 방법 모두)', res: { 200: ['끊음', ok] } }),
  },
  '/api/google/status': {
    get: op({
      tag: G,
      summary: '연결 상태',
      res: {
        200: [
          '상태',
          obj(
            {
              configured: bool('구글 계정으로 연결을 쓸 수 있는지 (서버 설정)'),
              connected: bool(),
              mode: nullable(str('', { enum: ['oauth', 'ical'] })),
              canAdd: bool('일정을 추가할 수 있는지 (oauth)'),
              email: nullable(str()),
              connectedAt: nullable(str()),
              account: nullable(obj({ email: str(), calendar: bool(), drive: bool(), ownedDocs: int('내가 만든 구글 문서 수') }, [], '구글 계정 연결 (드라이브 구글 문서도 씀)')),
            },
            ['configured', 'connected', 'mode'],
          ),
        ],
      },
    }),
  },
  '/api/google/ical': {
    put: op({
      tag: G,
      summary: 'iCal 주소로 연결',
      description: '구글 캘린더의 "iCal 비공개 주소". 한 번 받아 보고 저장해요.',
      body: obj({ url: str('iCal 비공개 주소') }, ['url']),
      res: { 200: ['연결', ok] },
      errors: [400, 502],
    }),
  },
  '/api/google/ical-feed': {
    get: op({ tag: G, summary: '연결한 iCal 그대로 (.ics)', res: { 200: ['.ics', ics, 'text/calendar'] }, errors: [409, 502] }),
  },
  '/api/google/holidays': {
    get: op({ tag: G, summary: '대한민국 공휴일 (.ics)', description: '구글 연결 없어도 돼요. 하루 동안 캐시.', res: { 200: ['.ics', ics, 'text/calendar'] }, errors: [502] }),
  },
  '/api/google/auth-url': {
    get: op({
      tag: G,
      summary: '구글 허락 화면 주소',
      description: '서버 설정이 없으면 503 (code google_not_configured).',
      params: [query('back', '끝나고 돌아갈 화면 (/w/calendar · /drive · /drive/3 · /drive/3?file=9 만)', str('', { example: '/w/calendar' }))],
      res: { 200: ['주소', obj({ url: str() }, ['url'])] },
      errors: [503],
    }),
  },
  '/api/google/callback': {
    get: op({
      tag: G,
      summary: '구글이 돌려보내는 곳',
      description: '사람이 부르는 API 가 아니에요. 결과를 붙여 시작한 화면으로 302: ?google=connected | denied | scope | expired | error',
      auth: 'none',
      params: [query('code', '구글이 준 코드'), query('state', '서명된 상태 값'), query('error', '사용자가 취소했을 때')],
      res: { 302: ['시작한 화면으로 이동'] },
    }),
  },
  '/api/google/lost': {
    get: op({
      tag: G,
      summary: '끊긴 연결 알림',
      description: '본인이 끊지 않았는데 끊긴 연결 (유지기간 만료 · 구글에서 해제).',
      res: { 200: ['알림', obj({ lost: nullable(obj({ email: str(), reason: str('', { enum: ['expired', 'revoked'] }), lostAt: str() })) }, ['lost'])] },
    }),
    delete: op({ tag: G, summary: '알림 닫기', res: { 200: ['닫음', ok] } }),
  },
  '/api/google/events': {
    get: op({
      tag: G,
      summary: '구글 일정',
      description: 'oauth 면 일정 목록, ical 이면 .ics 주소를 줘요 (브라우저가 해석). 연결이 없으면 409.',
      params: range('조회'),
      res: {
        200: [
          '일정',
          { oneOf: [obj({ mode: str('', { const: 'oauth' }), events: arr(obj({})) }, ['mode', 'events']), obj({ mode: str('', { const: 'ical' }), feed: str('', { example: '/api/google/ical-feed' }) }, ['mode', 'feed'])] },
        ],
      },
      errors: [400, 409, 502],
    }),
    post: op({
      tag: G,
      summary: '구글 일정 추가 (구글 계정 연결만)',
      body: obj(
        {
          title: str('제목 (최대 100자)', { maxLength: 100 }),
          date: date('시작하는 날'),
          endDate: date('끝나는 날 (최대 31일)'),
          allDay: bool('하루 종일'),
          start: time('시작 시각 (allDay 가 아닐 때)'),
          end: time('끝 시각 (allDay 가 아닐 때)'),
          description: str('설명 (최대 500자)', { maxLength: 500 }),
          location: str('장소 (최대 100자)', { maxLength: 100 }),
        },
        ['title', 'date'],
      ),
      res: { 201: ['추가한 일정', obj({ event: obj({}) }, ['event'])] },
      errors: [400, 409, 502, 503],
    }),
  },

  // ── AI 봇 ──
  '/api/bot/status': {
    get: op({
      tag: B,
      summary: 'AI 상태',
      description: 'usage: Gemma(Workers AI) 오늘 사용량 (UTC 0시 초기화). Claude 면 null.',
      res: {
        200: [
          '상태',
          obj(
            {
              ai: bool('지금 답할 수 있는지'),
              provider: str('', { example: 'claude' }),
              model: str(),
              files: int('글을 읽어 둔 파일 수'),
              usage: nullable(obj({ used: num(), limit: num(), exhausted: bool() })),
            },
            ['ai', 'provider'],
          ),
        ],
      },
    }),
  },
  '/api/bot/room': {
    post: op({ tag: B, summary: '내 AI 비서 방 열기', description: '없으면 만들고 인사말을 남겨요.', res: { 200: ['방', obj({ room: obj({}) }, ['room'])] } }),
  },
  '/api/bot/pending': {
    get: op({
      tag: B,
      summary: '글을 뽑아 보내 줄 파일',
      description: '내가 편집 권한이 있고 아직 봇이 못 읽은 파일 (최대 5개). 브라우저가 글을 뽑아 PUT /api/bot/index/{fileId} 로 보내요.',
      res: { 200: ['파일', obj({ files: arr(obj({ id: int(), name: str(), size: int(), version: str() })) }, ['files'])] },
    }),
  },
  '/api/bot/index/{fileId}': {
    put: op({
      tag: B,
      summary: '파일 글 저장 (봇 색인)',
      params: [pathParam('fileId', '파일 번호')],
      body: obj({ version: str('글을 뽑은 판'), text: nullable(str('뽑은 글 (null = 글을 못 뽑음)')), status: str('글을 못 뽑은 이유') }, ['version', 'text']),
      res: { 200: ['결과', obj({ status: str(), chunks: int('나눈 조각 수') })] },
      errors: [400, 404, 413],
    }),
  },

  // ── 문제 신고 ──
  '/api/ops-reports': {
    post: op({
      tag: O,
      summary: '문제 신고 보내기',
      description: '하루 10건까지.',
      body: obj(
        {
          page: str('문제가 생긴 화면 (목록에 없으면 기타)', { enum: REPORT_PAGES }),
          title: str(`제목 (1~${TITLE_MAX}자)`, { minLength: 1, maxLength: TITLE_MAX }),
          body: str(`내용 (최대 ${BODY_MAX}자)`, { maxLength: BODY_MAX }),
        },
        ['title'],
      ),
      res: { 201: ['접수', obj({ id: int() }, ['id'])] },
      errors: [400, 429],
    }),
  },
  '/api/ops-reports/mine': {
    get: op({ tag: O, summary: '내가 보낸 신고', description: '최근 30개 + 안 본 답변 수.', res: { 200: ['목록', obj({ reports: arr(obj({})), unread: int() }, ['reports', 'unread'])] } }),
  },
  '/api/ops-reports/unread': {
    get: op({ tag: O, summary: '안 본 답변 수', res: { 200: ['수', obj({ unread: int() }, ['unread'])] } }),
  },
  '/api/ops-reports/mine/read': {
    post: op({ tag: O, summary: '답변 읽음으로', res: { 200: ['읽음', ok] } }),
  },
};

export const schemas = {};
