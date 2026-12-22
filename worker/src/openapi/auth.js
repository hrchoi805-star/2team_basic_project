// /api/auth — modules/auth/auth.routes.js · /api/users — modules/users/users.routes.js
import { BOT_NAME_MAX, DEFAULT_BOT_NAME } from '../../../shared/botName.js';
import { op, ref, obj, str, int, bool, arr, nullable, pathParam, header, ok } from './common.js';

const A = 'Auth';
const U = 'Users';
const login = obj({ token: str('로그인 토큰 (Authorization: Bearer 에 넣음)'), user: ref('User') }, ['token', 'user']);
const user = obj({ user: ref('User') }, ['user']);
const mailSent = obj({ sentTo: str('보낸 주소 (일부 가림)'), demo: bool('시연 모드 — 실제로 보내지 않음'), demoCode: str('시연 모드일 때만: 6자리 코드') }, ['demo']);
const ticket = str('2차 인증 표 (로그인 응답의 twoFactor.ticket, 5분)');
const trustHeader = header('X-Trust-Token', '이 브라우저가 기억해 둔 기억표 (있으면 "지금 쓰는 브라우저" 표시)');
const pwBody = obj({ currentPassword: str('지금 비밀번호') }, ['currentPassword']);
// 조직도 · 프로필 카드: 공개 칸 + 업무 연락처
const colleague = { allOf: [ref('PublicUser'), obj({ officePhone: nullable(str('사내 전화번호')), workEmail: nullable(str('회사 메일')) })] };

export const tags = [
  { name: A, description: '회원가입 · 로그인 · 2차 인증 · 로그인된 기기 · 아이디/비밀번호 찾기' },
  { name: U, description: '사람 목록 · 내 프로필 · 비밀번호 · 프로필 사진' },
];

export const paths = {
  '/api/auth/signup': {
    post: op({
      tag: A,
      summary: '회원가입 (가입 요청)',
      description: [
        '보통은 가입 **요청**만 쌓이고(202), 최종 관리자가 승인해야 계정이 생겨요 (관리자 › 가입 요청).',
        '부서는 고르지 않아요 (부서 없음으로 가입 → 관리자가 조직도에서 정함).',
        '필수 동의가 빠지면 400, 화면이 보던 약관 버전이 지금과 다르면 409. IP 마다 1시간에 20번까지.',
      ].join('\n\n'),
      auth: 'company',
      body: ref('SignupInput'),
      res: {
        202: ['가입 요청 접수 (승인 대기)', obj({ pending: bool('', { const: true }), nickname: str() }, ['pending'])],
        201: ['새 회사의 첫 사람(최종 관리자)만: 바로 계정 + 로그인', login],
      },
      errors: [400, 409, 429],
    }),
  },
  '/api/auth/login': {
    post: op({
      tag: A,
      summary: '로그인',
      description: [
        '본인 확인 수단(인증 메일 · OTP · 패스키)을 등록한 사람은 기억된 브라우저가 아니면 2차 인증이 필요해요 → twoFactor 를 받으면 /api/auth/2fa/verify 로.',
        '가입 승인을 기다리는 사람은 403 (code SIGNUP_PENDING). 같은 곳+같은 아이디 15분에 10번, 같은 곳 전체 15분에 50번 틀리면 429.',
      ].join('\n\n'),
      auth: 'company',
      body: obj(
        {
          username: str('아이디'),
          password: str('비밀번호', { format: 'password' }),
          remember: bool('로그인 유지 (토큰 30일)'),
          trustToken: str('이 브라우저의 기억표 (맞으면 2차 인증 건너뜀)'),
        },
        ['username', 'password'],
      ),
      res: {
        200: [
          '바로 로그인되면 { token, user }, 2차 인증이 필요하면 { twoFactor }',
          {
            oneOf: [
              login,
              obj(
                {
                  twoFactor: obj(
                    {
                      ticket,
                      methods: arr(str('', { enum: ['email', 'otp', 'passkey'] }), '고를 수 있는 수단'),
                      emailTo: nullable(str('코드를 보낼 메일 (일부 가림)')),
                    },
                    ['ticket', 'methods'],
                  ),
                },
                ['twoFactor'],
              ),
            ],
          },
        ],
      },
      errors: [401, 403, 429],
    }),
  },
  '/api/auth/2fa/email': {
    post: op({
      tag: A,
      summary: '2차 인증: 메일 코드 보내기',
      description: '인증된 회사 메일로 6자리 코드 (10분, 5번 틀리면 끝, 다시 보내기 1분 뒤). 같은 곳 15분에 30번까지.',
      auth: 'company',
      body: obj({ ticket }, ['ticket']),
      res: { 200: ['보냄', mailSent] },
      errors: [401, 429],
    }),
  },
  '/api/auth/2fa/passkey': {
    post: op({
      tag: A,
      summary: '2차 인증: 패스키 옵션',
      description: '브라우저의 navigator.credentials.get 에 넘길 옵션 (WebAuthn).',
      auth: 'company',
      body: obj({ ticket }, ['ticket']),
      res: { 200: ['WebAuthn 인증 옵션', obj({}, [], 'PublicKeyCredentialRequestOptionsJSON')] },
      errors: [400, 401, 429],
    }),
  },
  '/api/auth/2fa/verify': {
    post: op({
      tag: A,
      summary: '2차 인증 확인 → 로그인',
      description: '통과하면 이 기기를 인증된 기기로 기억하고 기억표(trustToken)를 같이 줘요. 화면이 저장했다가 다음 로그인 때 보냄.',
      auth: 'company',
      body: obj(
        {
          ticket,
          method: str('고른 수단', { enum: ['email', 'otp', 'passkey'] }),
          code: str('메일 6자리 · OTP 6자리 · 복구 코드 (email · otp)'),
          response: obj({}, [], 'WebAuthn 응답 (passkey)'),
        },
        ['ticket', 'method'],
      ),
      res: { 200: ['로그인', { allOf: [login, obj({ trustToken: str('이 브라우저의 기억표') })] }] },
      errors: [400, 401, 429],
    }),
  },
  '/api/auth/trust/touch': {
    post: op({
      tag: A,
      summary: '기억된 브라우저: 아직 쓰는 중',
      description: '하루 한 번쯤. valid=false 면 이미 풀린 인증이라 화면이 기억표를 지워요.',
      params: [trustHeader],
      res: { 200: ['결과', obj({ valid: bool() }, ['valid'])] },
    }),
  },
  '/api/auth/trusted-browsers': {
    get: op({
      tag: A,
      summary: '기억된 브라우저 목록',
      params: [trustHeader],
      res: {
        200: [
          '목록',
          obj(
            {
              browsers: arr(
                obj({
                  id: int(),
                  kind: str('', { enum: ['pc', 'mobile'] }),
                  device: str(),
                  ip: nullable(str()),
                  createdAt: str(),
                  lastUsedAt: nullable(str()),
                  expiresAt: str(),
                  current: bool('지금 쓰는 브라우저'),
                }),
              ),
              perKind: int('종류마다 기억할 수 있는 수'),
            },
            ['browsers'],
          ),
        ],
      },
    }),
    delete: op({ tag: A, summary: '기억된 브라우저 전부 해제', res: { 200: ['해제한 수', obj({ removed: int() }, ['removed'])] } }),
  },
  '/api/auth/trusted-browsers/{id}': {
    delete: op({
      tag: A,
      summary: '기억된 브라우저 하나 해제',
      description: '다음 로그인 때 그 브라우저에서 다시 2차 인증.',
      params: [pathParam('id', '기억된 브라우저 번호')],
      res: { 200: ['해제', ok] },
      errors: [404],
    }),
  },
  '/api/auth/logout': {
    post: op({
      tag: A,
      summary: '로그아웃',
      description: '서버에서도 이 로그인을 끝내요. 토큰이 틀렸거나 이미 끝난 로그인이어도 그냥 ok (Authorization 머리글은 있으면 씀).',
      auth: 'company',
      body: obj({ reason: str('끝난 이유', { enum: ['logout', 'idle', 'closed'], default: 'logout' }) }),
      bodyRequired: false,
      res: { 200: ['끝', ok] },
    }),
  },
  '/api/auth/sessions': {
    get: op({
      tag: A,
      summary: '로그인된 기기 목록',
      res: {
        200: [
          '목록',
          obj(
            {
              sessions: arr(
                obj({
                  id: int(),
                  device: str(),
                  ip: nullable(str()),
                  createdAt: str(),
                  lastSeenAt: nullable(str()),
                  keep: bool('로그인 유지'),
                  current: bool('지금 이 브라우저'),
                  online: bool('지금 접속 중'),
                }),
              ),
            },
            ['sessions'],
          ),
        ],
      },
    }),
    delete: op({ tag: A, summary: '이 브라우저만 남기고 모두 로그아웃', res: { 200: ['끝낸 수', obj({ ended: int() }, ['ended'])] } }),
  },
  '/api/auth/sessions/{id}': {
    delete: op({
      tag: A,
      summary: '그 기기 로그아웃',
      description: '지금 이 브라우저는 400 (로그아웃 버튼으로).',
      params: [pathParam('id', '로그인 번호')],
      res: { 200: ['끝', ok] },
      errors: [400, 404],
    }),
  },
  '/api/auth/find-id': {
    post: op({
      tag: A,
      summary: '아이디 찾기',
      description: '이름 + 회사 메일이 맞으면 아이디를 일부 가려서 알려 줘요. 같은 곳 15분에 10번까지.',
      auth: 'company',
      body: obj({ nickname: str('이름'), workEmail: str('회사 메일') }, ['nickname', 'workEmail']),
      res: { 200: ['찾음', obj({ username: str('가린 아이디', { example: 'te**1' }) }, ['username'])] },
      errors: [400, 404, 429],
    }),
  },
  '/api/auth/password-reset': {
    post: op({
      tag: A,
      summary: '비밀번호 찾기 요청',
      description: '관리자가 임시 비밀번호를 만들어 직접 전해 줘요. 같은 곳 15분에 10번까지.',
      auth: 'company',
      body: obj({ username: str('아이디'), workEmail: str('회사 메일') }, ['username', 'workEmail']),
      res: { 200: ['접수', ok] },
      errors: [400, 404, 429],
    }),
  },
  '/api/auth/me': {
    get: op({
      tag: A,
      summary: '내 정보',
      description: '임시 비밀번호 상태에서도 쓸 수 있어요.',
      res: { 200: ['내 정보', user] },
    }),
  },

  // ── /api/users ──
  '/api/users': {
    get: op({
      tag: U,
      summary: '사람 목록 (조직도)',
      description: '봇은 빼고, 부서 · 이름 순.',
      res: { 200: ['사람 목록', obj({ users: arr(colleague) }, ['users'])] },
    }),
  },
  '/api/users/{userId}': {
    get: op({
      tag: U,
      summary: '사람 한 명 (프로필 카드)',
      params: [pathParam('userId', '사람 번호')],
      res: { 200: ['프로필', obj({ user: colleague }, ['user'])] },
      errors: [404],
    }),
  },
  '/api/users/me': {
    patch: op({
      tag: U,
      summary: '내 프로필 고치기',
      description: [
        '보낸 칸만 바꿔요. 회사 메일 · 사내 전화번호는 비울 수 없고, 구글 메일 · 핸드폰은 빈 글자면 지워요.',
        '부서는 관리자만(지금과 다르면 403), 회사 메일은 설정 › 보안에서 인증하고 바꿔요(지금과 다르면 403). 메일이 다른 사람과 겹치면 409.',
      ].join('\n\n'),
      body: obj({
        nickname: str('이름 (1~20자)', { maxLength: 20 }),
        googleEmail: str('구글 메일 (빈 글자 = 지움)'),
        officePhone: str('사내 전화번호'),
        mobilePhone: str('핸드폰 (빈 글자 = 지움)'),
      }),
      res: { 200: ['바뀐 내 정보', user] },
      errors: [400, 409],
    }),
  },
  '/api/users/me/bot-name': {
    put: op({
      tag: U,
      summary: 'AI 비서 이름 바꾸기',
      description: `나에게만 보여요. 비우면 기본 이름 '${DEFAULT_BOT_NAME}'.`,
      body: obj({ botName: str(`AI 비서 이름 (최대 ${BOT_NAME_MAX}자, 빈 글자 = 기본)`, { maxLength: BOT_NAME_MAX }) }, ['botName']),
      res: { 200: ['바뀐 내 정보', user] },
      errors: [400],
    }),
  },
  '/api/users/me/password/verify': {
    post: op({
      tag: U,
      summary: '비밀번호 바꾸기 1단계: 지금 비밀번호 확인',
      description: '한 사람 15분에 5번 틀리면 429 (바꾸기 2단계 · 설정 › 보안과 같이 셈). 임시 비밀번호 상태에서도 쓸 수 있어요.',
      body: pwBody,
      res: { 200: ['맞음', ok] },
      errors: [400, 429],
    }),
  },
  '/api/users/me/password': {
    put: op({
      tag: U,
      summary: '비밀번호 바꾸기',
      description: '새 비밀번호 규칙: 8~20자, 2가지 이상, 공백 · 아이디 · 3자 연속/반복 금지 (shared/passwordPolicy.js). 바꾸면 지금 로그인만 남기고 다른 기기는 로그아웃. 임시 비밀번호도 여기서 풀어요.',
      body: obj({ currentPassword: str('지금 비밀번호'), newPassword: str('새 비밀번호', { minLength: 8, maxLength: 20 }) }, ['currentPassword', 'newPassword']),
      res: { 200: ['바뀐 내 정보 (mustChangePassword: false)', user] },
      errors: [400, 429],
    }),
  },
  '/api/users/me/password-status': {
    get: op({
      tag: U,
      summary: '비밀번호 바꾼 지 며칠',
      description: 'due = 90일이 지나 변경 알림을 띄울 때 (강제 아님).',
      res: { 200: ['상태', obj({ changedAt: str(), days: int(), due: bool() }, ['days', 'due'])] },
      errors: [404],
    }),
  },
  '/api/users/me/avatar': {
    put: op({
      tag: U,
      summary: '프로필 사진 올리기',
      description: '본문 = 이미지 파일 그대로 (JSON 아님). JPG · PNG · WEBP, 2MB 이하.',
      rawBody: { types: ['image/jpeg', 'image/png', 'image/webp'], description: '이미지 파일 그대로' },
      res: { 200: ['바뀐 내 정보', user] },
      errors: [400, 413],
    }),
    delete: op({ tag: U, summary: '프로필 사진 지우기', res: { 200: ['바뀐 내 정보', user] } }),
  },
};

export const schemas = {
  SignupInput: obj(
    {
      username: str('아이디: 영어 소문자 · 숫자 · _ 4~20자', { pattern: '^[a-z0-9_]{4,20}$', example: 'hana_kim' }),
      password: str('비밀번호: 8~20자, 2가지 이상, 공백 · 아이디 · 3자 연속/반복 금지', { format: 'password', minLength: 8, maxLength: 20 }),
      nickname: str('이름 (1~20자)', { maxLength: 20, example: '김하나' }),
      workEmail: str('회사 메일 (사람마다 달라야 함)', { format: 'email' }),
      officePhone: str('사내 전화번호 (예: 02-123-4567 또는 내선 1234)'),
      googleEmail: str('구글 메일 (선택)'),
      mobilePhone: str('핸드폰 (선택, 예: 010-1234-5678)'),
      agreements: obj({ terms: bool('이용약관 동의'), privacy: bool('개인정보 동의') }, ['terms', 'privacy']),
      consentVersions: obj({ terms: str('화면이 보던 약관 버전'), privacy: str('화면이 보던 개인정보 버전') }, ['terms', 'privacy']),
    },
    ['username', 'password', 'nickname', 'workEmail', 'officePhone', 'agreements', 'consentVersions'],
  ),
};
