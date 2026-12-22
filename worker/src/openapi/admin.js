// 설정 › 보안 (modules/security/security.routes.js) · 관리자 페이지 (modules/admin/admin.routes.js)
import { SECURITY_PLEDGE } from '../../../shared/legal.js';
import { ROLES } from '../lib/roles.js';
import { LOG_KINDS } from '../modules/admin/admin.logs.js';
import { REVIEW_RESULTS, REVIEW_NOTE_MAX } from '../modules/messages/reports.service.js';
import { HANDLE_STATES } from '../modules/opsReports/opsReports.service.js';
import { MAX_LINK_DAYS } from '../modules/google/google.expiry.js';
import { op, ref, obj, str, int, bool, arr, nullable, pathParam, query, paging, ok } from './common.js';

const S = 'Security';
const AD = 'Admin';
const any = (description) => obj({}, [], description);
const pw = str('지금 비밀번호', { format: 'password' });
const otpCode = str('OTP 앱의 6자리 또는 복구 코드');
const recovery = obj({ recoveryCodes: arr(str(), '복구 코드 (이 응답에서 한 번만 보여 줌)') }, ['recoveryCodes']);
const webauthn = any('WebAuthn 옵션 (브라우저 navigator.credentials 에 그대로)');
const passkeyId = pathParam('id', '패스키 번호');
const userId = pathParam('userId', '사람 번호');
const count = obj({ count: int() }, ['count']);
const publicUser = obj({ user: ref('PublicUser') }, ['user']);
const ownerOnly = '최종 관리자만.';

export const tags = [
  { name: S, description: '설정 › 보안: OTP · 이메일 인증 · 패스키 · 보안 서약. 수단을 새로 등록하려면 보안 서약부터 (아니면 403 code PLEDGE_REQUIRED)' },
  {
    name: AD,
    description: [
      '관리자 페이지. **모든 API 가 관리자(admin) 이상**이고, 일부는 최종 관리자(owner)만 (설명에 적음). 바꾸는 작업은 모두 관리자 작업 기록(로그 탭)에 남아요.',
      '권한이 없으면 403.',
    ].join('\n\n'),
  },
];

export const paths = {
  // ── 설정 › 보안 ──
  '/api/security': {
    get: op({
      tag: S,
      summary: '보안 설정 상태',
      res: {
        200: [
          '상태',
          obj(
            {
              otp: obj({ enabled: bool(), enabledAt: nullable(str()), recoveryLeft: int('남은 복구 코드') }),
              email: any('이메일 인증 상태 (workEmail, workVerified, googleVerified, demo …)'),
              passkeys: arr(any('패스키 (id, name, createdAt, lastUsedAt, usableHere …)')),
              gate: obj({
                required: bool('보안 등록 필수가 켜져 있는지'),
                ok: bool('서약 + 수단 하나 이상'),
                locked: bool('지금 막혀 있는지'),
                pledge: obj({ agreed: bool(), agreedAt: nullable(str()), version: str('', { example: SECURITY_PLEDGE.version }) }),
                factors: any('등록한 수단'),
              }),
            },
            ['otp', 'email', 'passkeys', 'gate'],
          ),
        ],
      },
    }),
  },
  '/api/security/pledge': {
    post: op({
      tag: S,
      summary: '보안 서약 동의',
      description: '서약 버전이 지금 것과 다르면 409 (새로 고침 안내).',
      body: obj({ agree: bool('', { const: true }), version: str('화면이 보던 서약 버전', { example: SECURITY_PLEDGE.version }) }, ['agree', 'version']),
      res: { 200: ['동의', ok] },
      errors: [400, 409],
    }),
  },
  '/api/security/otp/setup': {
    post: op({
      tag: S,
      summary: 'OTP 등록 시작',
      description: '지금 비밀번호 확인 (15분에 5번 틀리면 429). 받은 uri 를 QR 로 보여 주고 /otp/enable 로 확인.',
      body: obj({ currentPassword: pw }, ['currentPassword']),
      res: { 200: ['비밀 값', obj({ secret: str('OTP 비밀 값'), uri: str('otpauth:// 주소') }, ['secret', 'uri'])] },
      errors: [400, 409, 429],
    }),
  },
  '/api/security/otp/enable': {
    post: op({ tag: S, summary: 'OTP 켜기 (앱의 코드 확인)', body: obj({ code: str('앱의 6자리') }, ['code']), res: { 200: ['켜짐', recovery] }, errors: [400, 409, 429] }),
  },
  '/api/security/otp/disable': {
    post: op({
      tag: S,
      summary: 'OTP 끄기',
      body: obj({ currentPassword: pw, code: otpCode }, ['currentPassword', 'code']),
      res: { 200: ['꺼짐', ok] },
      errors: [400, 429],
    }),
  },
  '/api/security/otp/recovery-codes': {
    post: op({
      tag: S,
      summary: '복구 코드 새로 받기',
      description: '예전 코드는 모두 무효.',
      body: obj({ currentPassword: pw, code: otpCode }, ['currentPassword', 'code']),
      res: { 200: ['새 코드', recovery] },
      errors: [400, 429],
    }),
  },
  '/api/security/email/send': {
    post: op({
      tag: S,
      summary: '이메일 인증 코드 보내기',
      description: 'email 없음: 지금 회사 메일 인증 / email 있음: 그 새 주소로 바꾸기 (코드를 새 주소로, 맞히면 바뀜).',
      body: obj({ email: str('새 회사 메일 (바꿀 때만)', { format: 'email' }) }),
      bodyRequired: false,
      res: { 200: ['보냄', obj({ sentTo: str(), demo: bool('시연 모드 — 실제로 보내지 않음'), demoCode: str('시연 모드일 때만') }, ['demo'])] },
      errors: [400, 409, 429],
    }),
  },
  '/api/security/email/verify': {
    post: op({
      tag: S,
      summary: '이메일 인증 코드 확인',
      body: obj({ code: str('6자리') }, ['code']),
      res: { 200: ['인증됨 (회사 메일이 바뀌었을 수 있어 내 정보도)', obj({ email: any('이메일 인증 상태'), user: ref('User') }, ['email', 'user'])] },
      errors: [400, 429],
    }),
  },
  '/api/security/passkeys/register/options': {
    post: op({
      tag: S,
      summary: '패스키 등록 옵션',
      description: '지금 비밀번호 확인.',
      body: obj({ currentPassword: pw }, ['currentPassword']),
      res: { 200: ['옵션', webauthn] },
      errors: [400, 429],
    }),
  },
  '/api/security/passkeys/register/verify': {
    post: op({
      tag: S,
      summary: '패스키 등록 확인',
      body: obj({ response: any('브라우저 navigator.credentials.create 결과'), name: str('이 패스키 이름') }, ['response']),
      res: { 200: ['등록', obj({ passkey: any() }, ['passkey'])] },
      errors: [400],
    }),
  },
  '/api/security/passkeys/test/options': {
    post: op({ tag: S, summary: '패스키 시험: 옵션', description: '"이 기기로 확인해 보기".', res: { 200: ['옵션', webauthn] }, errors: [400] }),
  },
  '/api/security/passkeys/test/verify': {
    post: op({
      tag: S,
      summary: '패스키 시험: 확인',
      body: obj({ response: any('브라우저 navigator.credentials.get 결과') }, ['response']),
      res: { 200: ['결과', obj({ ok: bool(), passkey: any() })] },
      errors: [400],
    }),
  },
  '/api/security/passkeys/{id}': {
    parameters: [passkeyId],
    patch: op({ tag: S, summary: '패스키 이름 바꾸기', body: obj({ name: str() }, ['name']), res: { 200: ['바뀜', ok] }, errors: [400, 404] }),
    delete: op({
      tag: S,
      summary: '패스키 지우기',
      description: '지금 비밀번호 확인 (본문에).',
      body: obj({ currentPassword: pw }, ['currentPassword']),
      res: { 200: ['지움', ok] },
      errors: [400, 404, 429],
    }),
  },

  // ── 관리자: 계정 ──
  '/api/admin/password-resets': {
    get: op({
      tag: AD,
      summary: '비밀번호 찾기 요청 목록',
      res: { 200: ['요청', obj({ requests: arr(obj({ id: int(), userId: int(), createdAt: str(), username: str(), nickname: str(), department: nullable(str()), avatarUrl: nullable(str()) })) }, ['requests'])] },
    }),
  },
  '/api/admin/password-resets/count': {
    get: op({ tag: AD, summary: '비밀번호 찾기 요청 수', res: { 200: ['수', count] } }),
  },
  '/api/admin/signup-requests': {
    get: op({
      tag: AD,
      summary: '가입 요청 목록',
      res: {
        200: [
          '요청',
          obj(
            {
              requests: arr(
                obj({
                  id: int(),
                  username: str(),
                  nickname: str(),
                  workEmail: str(),
                  googleEmail: nullable(str()),
                  officePhone: str(),
                  mobilePhone: nullable(str()),
                  ip: nullable(str()),
                  device: nullable(str()),
                  createdAt: str(),
                }),
              ),
              canDecide: bool('승인 · 거절할 수 있는지 (최종 관리자)'),
            },
            ['requests', 'canDecide'],
          ),
        ],
      },
    }),
  },
  '/api/admin/signup-requests/count': {
    get: op({ tag: AD, summary: '가입 요청 수', res: { 200: ['수', count] } }),
  },
  '/api/admin/signup-requests/{id}/approve': {
    post: op({
      tag: AD,
      summary: '가입 승인',
      description: `${ownerOnly} 계정이 생기고 부서 없음 → '신규 입사자 안내' 방으로.`,
      params: [pathParam('id', '요청 번호')],
      res: { 200: ['만든 계정', obj({ user: any() }, ['user'])] },
      errors: [404, 409],
    }),
  },
  '/api/admin/signup-requests/{id}/reject': {
    post: op({
      tag: AD,
      summary: '가입 거절',
      description: `${ownerOnly} 요청만 지워요 (같은 아이디로 다시 요청 가능).`,
      params: [pathParam('id', '요청 번호')],
      res: { 200: ['거절', ok] },
      errors: [404],
    }),
  },
  '/api/admin/users': {
    get: op({
      tag: AD,
      summary: '사람 목록 (아이디 포함)',
      res: { 200: ['목록', obj({ users: arr({ allOf: [ref('PublicUser'), obj({ username: str(), mustChangePassword: bool() })] }) }, ['users'])] },
    }),
  },
  '/api/admin/users/{userId}/temp-password': {
    post: op({
      tag: AD,
      summary: '임시 비밀번호 만들기',
      description: '이 응답에서 한 번만 보여요. 그 사람은 다음 로그인 때 새 비밀번호를 정해야 해요. 나 자신은 400, 관리자 계정은 최종 관리자만.',
      params: [userId],
      res: { 200: ['임시 비밀번호', obj({ tempPassword: str() }, ['tempPassword'])] },
      errors: [400, 404],
    }),
  },
  '/api/admin/users/{userId}/department': {
    put: op({
      tag: AD,
      summary: '부서 바꾸기',
      params: [userId],
      body: obj({ department: nullable(str('부서 이름 (null 또는 빈 글자 = 부서 없음)')) }, ['department']),
      res: { 200: ['바뀐 사람', publicUser] },
      errors: [400, 404],
    }),
  },
  '/api/admin/users/{userId}/position': {
    put: op({
      tag: AD,
      summary: '직책 바꾸기',
      description: '직책 목록에 있는 이름만. 그 직책의 팀원 · 팀장급으로 position 도 맞춰요.',
      params: [userId],
      body: obj({ title: nullable(str('직책 이름 (null = 직책 없음)')) }, ['title']),
      res: { 200: ['바뀐 사람', publicUser] },
      errors: [400, 404],
    }),
  },
  '/api/admin/users/{userId}/role': {
    put: op({
      tag: AD,
      summary: '권한 바꾸기',
      description: `${ownerOnly} 최종 관리자가 한 명도 안 남게는 못 바꿔요 (409).`,
      params: [userId],
      body: obj({ role: str('', { enum: ROLES }) }, ['role']),
      res: { 200: ['바뀐 사람', publicUser] },
      errors: [400, 404, 409],
    }),
  },
  '/api/admin/users/{userId}/sessions': {
    get: op({
      tag: AD,
      summary: '그 사람 로그인 기록',
      description: '최근 30개 + 기억된 브라우저.',
      params: [userId],
      res: { 200: ['기록', obj({ user: any(), onlineKnown: bool(), logs: arr(obj({ id: int(), at: str(), result: str(), ip: nullable(str()), device: nullable(str()), endedAt: nullable(str()), endReason: nullable(str()) })), trusted: arr(any()) })] },
      errors: [404],
    }),
  },
  '/api/admin/users/{userId}/trusted-browsers': {
    delete: op({
      tag: AD,
      summary: '그 사람 기억된 브라우저 전부 해제',
      description: '관리자 계정은 최종 관리자만.',
      params: [userId],
      res: { 200: ['해제한 수', obj({ removed: int() }, ['removed'])] },
      errors: [404],
    }),
  },
  '/api/admin/users/{userId}/trusted-browsers/{id}': {
    delete: op({
      tag: AD,
      summary: '그 사람 기억된 브라우저 하나 해제',
      params: [userId, pathParam('id', '기억된 브라우저 번호')],
      res: { 200: ['해제', ok] },
      errors: [404],
    }),
  },
  '/api/admin/users/{userId}/logout': {
    post: op({
      tag: AD,
      summary: '강제 로그아웃',
      description: '그 사람의 모든 기기를 끊어요 (다시 로그인은 가능). 나 자신은 400, 관리자 계정은 최종 관리자만, 로그인된 곳이 없으면 409.',
      params: [userId],
      res: { 200: ['끊음', obj({ ok: bool(), ended: int('끊은 곳 수') }, ['ok'])] },
      errors: [400, 404, 409],
    }),
  },
  '/api/admin/sessions': {
    get: op({
      tag: AD,
      summary: '접속 상태 목록',
      res: { 200: ['사람마다', obj({ users: arr(any('사람 + state, lastLoginAt, lastIp, lastDevice, endedAt, endReason')), onlineKnown: bool() }, ['users'])] },
    }),
  },

  // ── 관리자: 조직 ──
  '/api/admin/departments': {
    get: op({ tag: AD, summary: '부서 목록 (인원 수)', res: { 200: ['부서', obj({ departments: arr(obj({ id: int(), name: str(), sortOrder: int(), people: int() })) }, ['departments'])] } }),
    post: op({
      tag: AD,
      summary: '부서 만들기',
      body: obj({ name: str('부서 이름 (1~30자)', { maxLength: 30 }) }, ['name']),
      res: { 201: ['만든 부서', obj({ department: obj({ id: int(), name: str(), people: int() }) }, ['department'])] },
      errors: [400, 409],
    }),
  },
  '/api/admin/departments/order': {
    put: op({ tag: AD, summary: '부서 순서', body: obj({ ids: arr(int(), '부서 번호 (보일 순서대로, 최대 200)', { maxItems: 200 }) }, ['ids']), res: { 200: ['저장', ok] }, errors: [400] }),
  },
  '/api/admin/departments/{id}': {
    parameters: [pathParam('id', '부서 번호')],
    put: op({
      tag: AD,
      summary: '부서 이름 바꾸기',
      description: '사람 · 부서방 · 권한 등에 같이 반영돼요.',
      body: obj({ name: str('새 이름 (1~30자)', { maxLength: 30 }) }, ['name']),
      res: { 200: ['바뀐 부서', obj({ department: obj({ id: int(), name: str() }) }, ['department'])] },
      errors: [400, 404, 409],
    }),
    delete: op({ tag: AD, summary: '부서 지우기', description: '사람이 없는 부서만 (아니면 409).', res: { 200: ['지움', ok] }, errors: [404, 409] }),
  },
  '/api/admin/positions': {
    get: op({
      tag: AD,
      summary: '직책 목록 (인원 수)',
      res: { 200: ['직책', obj({ positions: arr(obj({ id: int(), name: str(), level: str('', { enum: ['사원', '팀장'] }), sortOrder: int(), people: int() })) }, ['positions'])] },
    }),
    post: op({
      tag: AD,
      summary: '직책 만들기',
      description: ownerOnly,
      body: obj({ name: str('직책 이름 (1~20자)', { maxLength: 20 }), level: str('사원 = 팀원 / 팀장 = 팀장급', { enum: ['사원', '팀장'], default: '사원' }) }, ['name']),
      res: { 201: ['만든 직책', obj({ position: any() }, ['position'])] },
      errors: [400, 409],
    }),
  },
  '/api/admin/positions/order': {
    put: op({ tag: AD, summary: '직책 순서', description: ownerOnly, body: obj({ ids: arr(int(), '직책 번호 (최대 100)', { maxItems: 100 }) }, ['ids']), res: { 200: ['저장', ok] }, errors: [400] }),
  },
  '/api/admin/positions/{id}': {
    parameters: [pathParam('id', '직책 번호')],
    put: op({
      tag: AD,
      summary: '직책 바꾸기',
      description: ownerOnly,
      body: obj({ name: str('새 이름'), level: str('', { enum: ['사원', '팀장'] }) }),
      res: { 200: ['바뀐 직책', obj({ position: any() }, ['position'])] },
      errors: [400, 404, 409],
    }),
    delete: op({ tag: AD, summary: '직책 지우기', description: `${ownerOnly} 그 직책인 사람이 없을 때만.`, res: { 200: ['지움', ok] }, errors: [404, 409] }),
  },

  // ── 관리자: 정책 ──
  '/api/admin/security-policy': {
    get: op({
      tag: AD,
      summary: '보안 등록 필수 상태',
      res: { 200: ['상태', obj({ required: bool(), total: int(), ready: int(), unready: int('켜면 막히는 사람 수'), meReady: bool() })] },
    }),
    put: op({ tag: AD, summary: '보안 등록 필수 켜기 · 끄기', description: ownerOnly, body: obj({ required: bool() }, ['required']), res: { 200: ['저장', obj({ required: bool() }, ['required'])] }, errors: [400] }),
  },
  '/api/admin/google-expiry': {
    get: op({ tag: AD, summary: '구글 연결 유지기간', res: { 200: ['설정', obj({ days: nullable(int('일 (null = 무제한)')), connected: int('연결한 사람 수') })] } }),
    put: op({
      tag: AD,
      summary: '구글 연결 유지기간 저장',
      description: '저장하고 이미 지난 연결은 바로 끊어요.',
      body: obj({ days: nullable(int(`1~${MAX_LINK_DAYS}일 (null = 무제한)`, { minimum: 1, maximum: MAX_LINK_DAYS })) }, ['days']),
      res: { 200: ['저장', obj({ days: nullable(int()), expired: int('바로 끊은 사람 수') })] },
      errors: [400],
    }),
  },
  '/api/admin/google-expiry/preview': {
    get: op({
      tag: AD,
      summary: '유지기간 미리 보기',
      description: '저장하면 바로 끊기는 사람 수 · 그 사람들의 구글 문서 수.',
      params: [query('days', `1~${MAX_LINK_DAYS}`, int(), true)],
      res: { 200: ['미리 보기', obj({ connected: int(), expiring: int(), docs: int() })] },
      errors: [400],
    }),
  },

  // ── 관리자: 로그 · 대시보드 ──
  '/api/admin/logs/{kind}': {
    get: op({
      tag: AD,
      summary: '기록',
      description: 'admin 관리자 작업 · drive 드라이브 활동 · work 결재 · 공문 처리 · login 로그인 성공 · 실패',
      params: [pathParam('kind', '기록 종류', str('', { enum: LOG_KINDS })), query('q', '검색'), ...paging(100, 50)],
      res: { 200: ['기록', obj({ logs: arr(obj({ id: int(), at: str(), who: str(), action: str(), target: str(), detail: str() })), more: bool() }, ['logs', 'more'])] },
      errors: [404],
    }),
  },
  '/api/admin/ops': {
    get: op({ tag: AD, summary: '운영 대시보드', res: { 200: ['요약', any('at, alerts, services, kpis, week, … + owner')] } }),
  },
  '/api/admin/ops/chat-flags/{id}/review': {
    post: op({
      tag: AD,
      summary: '채팅 신고 · 금칙어 확인하기',
      description: '이미 확인한 것이면 409.',
      params: [pathParam('id', '기록 번호')],
      body: obj(
        {
          result: str(Object.entries(REVIEW_RESULTS).map(([k, v]) => `${k} = ${v}`).join(' / '), { enum: Object.keys(REVIEW_RESULTS) }),
          note: str(`사유 (1~${REVIEW_NOTE_MAX}자)`, { minLength: 1, maxLength: REVIEW_NOTE_MAX }),
        },
        ['result', 'note'],
      ),
      res: { 200: ['처리', ok] },
      errors: [400, 409],
    }),
  },
  '/api/admin/ops/reports/{id}/handle': {
    post: op({
      tag: AD,
      summary: '문제 신고 처리하기',
      description: '처리 완료면 보낸 사람에게 알림. 이미 처리 완료면 409.',
      params: [pathParam('id', '신고 번호')],
      body: obj(
        {
          state: str(Object.entries(HANDLE_STATES).map(([k, v]) => `${k} = ${v}`).join(' / '), { enum: Object.keys(HANDLE_STATES) }),
          reply: str('답변 (1~500자)', { minLength: 1, maxLength: 500 }),
        },
        ['state', 'reply'],
      ),
      res: { 200: ['처리', ok] },
      errors: [400, 404, 409],
    }),
  },
  '/api/admin/banned-words': {
    get: op({
      tag: AD,
      summary: '금칙어 목록',
      description: '걸려도 보내기는 막지 않고 대시보드에 기록만. 바꾸면 최대 1분 뒤 반영.',
      res: { 200: ['목록', obj({ words: arr(obj({ word: str(), source: str('', { enum: ['default', 'custom'] }), on: bool() })) }, ['words'])] },
    }),
    post: op({
      tag: AD,
      summary: '금칙어 더하기',
      description: '기본 목록에서 뺐던 낱말이면 다시 켜요.',
      body: obj({ word: str() }, ['word']),
      res: { 201: ['더함', obj({ word: str() }, ['word'])] },
      errors: [400, 409],
    }),
  },
  '/api/admin/banned-words/{word}': {
    delete: op({
      tag: AD,
      summary: '금칙어 빼기',
      description: '기본 목록 낱말이면 꺼 둬요.',
      params: [pathParam('word', '낱말', str())],
      res: { 200: ['뺌', obj({ word: str() }, ['word'])] },
      errors: [404],
    }),
  },

  // ── 관리자: 데이터 (최종 관리자) ──
  '/api/admin/data': {
    get: op({ tag: AD, summary: '데이터 현황', description: ownerOnly, res: { 200: ['현황', obj({ db: any(), storage: any(), tables: arr(any()) })] } }),
  },
  '/api/admin/data/search': {
    get: op({
      tag: AD,
      summary: '모든 표에서 찾기',
      description: ownerOnly,
      params: [query('q', '찾을 글자')],
      res: { 200: ['결과', obj({ q: str(), results: arr(obj({ name: str(), label: str(), area: str(), count: int() })) })] },
    }),
  },
  '/api/admin/data/tables/{name}': {
    get: op({
      tag: AD,
      summary: '표 보기 (읽기 전용, 비밀 칸 가림)',
      description: ownerOnly,
      params: [
        pathParam('name', '표 이름', str('', { pattern: '^[a-z_0-9]+$' })),
        ...paging(100, 30),
        query('q', '검색'),
        query('sort', '정렬 칸'),
        query('dir', '정렬 방향', str('', { enum: ['asc', 'desc'], default: 'desc' })),
        query('days', '최근 며칠'),
        query('mins', '최근 몇 분'),
        query('f', '칸 걸러내기'),
      ],
      res: { 200: ['줄', any('table, label, columns, rows, rowids, refs, notes, dateColumn, total, all, offset, limit')] },
      errors: [400, 404],
    }),
  },
  '/api/admin/data/tables/{name}/rows/{rowid}': {
    get: op({
      tag: AD,
      summary: '줄 하나 자세히',
      description: ownerOnly,
      params: [pathParam('name', '표 이름', str('', { pattern: '^[a-z_0-9]+$' })), pathParam('rowid', '줄 번호')],
      res: { 200: ['줄', any('table, label, columns, row, refs')] },
      errors: [404],
    }),
  },
  '/api/admin/data/cleanups': {
    get: op({ tag: AD, summary: '정리 작업 목록', description: ownerOnly, res: { 200: ['목록', obj({ cleanups: arr(obj({ key: str(), label: str(), desc: str(), count: int('지울 줄 수') })) }, ['cleanups'])] } }),
  },
  '/api/admin/data/cleanups/{key}': {
    post: op({
      tag: AD,
      summary: '정리 작업 실행',
      description: `${ownerOnly} 되돌릴 수 없어요.`,
      params: [pathParam('key', '정리 작업', str('', { pattern: '^[a-z0-9-]+$' }))],
      res: { 200: ['결과', obj({ label: str(), deleted: int() }, ['label', 'deleted'])] },
      errors: [404],
    }),
  },
};

export const schemas = {};
