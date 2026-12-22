// 회사 위의 API (index.js — 회사 객체로 넘기기 전) + /api/health · /api/departments · 프로필 사진
//   index.js · modules/health/health.routes.js · modules/departments/departments.routes.js · app.js(/uploads/avatars)
import { op, ref, obj, str, int, bool, arr, pathParam, query } from './common.js';

const P = 'Platform';
const H = 'Health';
const D = 'Departments';
const company = obj({ slug: str('회사 코드', { example: 'acme' }), name: str('회사 이름', { example: '에이크미' }) }, ['slug', 'name']);
const mailSent = obj(
  {
    sentTo: str('보낸 주소'),
    demo: bool('시연 모드 (메일 설정이 없는 로컬) — 실제로 보내지 않음'),
    demoCode: str('시연 모드일 때만: 6자리 코드'),
  },
  ['demo'],
);

export const tags = [
  { name: P, description: '회사 찾기 · 새 회사 만들기. 회사를 고르기 전에 쓰므로 X-Company 가 필요 없어요.' },
  { name: H, description: '서버 상태' },
  { name: D, description: '부서 목록 (가입 화면에서도 쓰므로 로그인 없이)' },
];

export const paths = {
  '/api/platform/companies': {
    get: op({
      tag: P,
      summary: '회사 찾기 (자동 완성)',
      description: '이름 일부 · 코드 앞부분으로 찾기. 최대 5개 (로그인 화면 자동 완성)',
      auth: 'none',
      params: [query('q', '찾을 글자')],
      res: { 200: ['찾은 회사', obj({ companies: arr(company) }, ['companies'])] },
    }),
    post: op({
      tag: P,
      summary: '새 회사 만들기',
      description: [
        '새 회사와 그 회사의 최종 관리자 계정을 함께 만들고 바로 로그인합니다.',
        '먼저 POST /api/platform/email-code 로 받은 메일 코드가 필요해요. owner 는 회원가입(POST /api/auth/signup) 칸과 같아요.',
        'IP 마다 1시간에 10번까지.',
      ].join('\n\n'),
      auth: 'none',
      body: obj(
        {
          company: obj({ slug: str('회사 코드 (영어 소문자 · 숫자)'), name: str('회사 이름') }, ['slug', 'name']),
          owner: ref('SignupInput'),
          emailCode: str('메일로 받은 6자리 코드'),
        },
        ['company', 'owner', 'emailCode'],
      ),
      res: { 201: ['만든 회사 + 로그인', obj({ company, token: str('로그인 토큰'), user: ref('User') }, ['company', 'token', 'user'])] },
      errors: [400, 409, 429],
    }),
  },
  '/api/platform/companies/{slug}': {
    get: op({
      tag: P,
      summary: '회사 코드 확인',
      auth: 'none',
      params: [pathParam('slug', '회사 코드', str('', { example: 'acme' }))],
      res: { 200: ['있는 회사', obj({ company }, ['company'])] },
      errors: [404],
    }),
  },
  '/api/platform/email-code': {
    post: op({
      tag: P,
      summary: '새 회사용 메일 인증 코드 보내기',
      description: '새 회사의 최종 관리자 회사 메일로 6자리 코드를 보냅니다. IP 마다 1시간에 10번까지.',
      auth: 'none',
      body: obj({ email: str('최종 관리자 회사 메일', { format: 'email' }) }, ['email']),
      res: { 200: ['보냄', mailSent] },
      errors: [400, 429],
    }),
  },
  '/api/platform/find-company': {
    post: op({
      tag: P,
      summary: '회사 코드 찾기 (최종 관리자)',
      description: '그 메일이 최종 관리자인 회사 코드를 메일로 보냅니다. 있든 없든 같은 답이에요. 시연 모드(로컬)에서만 companies 로 바로 보여 줘요.',
      auth: 'none',
      body: obj({ email: str('최종 관리자 메일', { format: 'email' }) }, ['email']),
      res: { 200: ['접수', obj({ ok: bool(), message: str(), demo: bool(), companies: arr(company, '시연 모드일 때만') }, ['ok', 'message'])] },
      errors: [400, 429],
    }),
  },

  '/api/health': {
    get: op({
      tag: H,
      summary: '서버 상태',
      description: 'X-Company 가 없으면 서버만 확인 ({ ok, platform: true, time }), 있으면 그 회사 DB 까지 확인 ({ ok, db, rooms, time }).',
      auth: 'none',
      res: {
        200: [
          '살아 있음',
          obj({ ok: bool(), platform: bool('회사 없이 서버만 확인했을 때'), db: bool(), rooms: int('채팅방 수'), time: str('서버 시각 (ISO)') }, ['ok']),
        ],
        503: ['DB 에 연결할 수 없음', obj({ ok: bool(), db: bool(), message: str() })],
      },
    }),
  },

  '/api/departments': {
    get: op({
      tag: D,
      summary: '부서 목록',
      auth: 'company',
      res: { 200: ['부서 목록 (보이는 순서)', obj({ departments: arr(obj({ id: int(), name: str() }, ['id', 'name'])) }, ['departments'])] },
    }),
  },

  '/uploads/avatars/{name}': {
    get: op({
      tag: 'Users',
      summary: '프로필 사진 파일',
      description: 'User.avatarUrl 이 가리키는 주소. <img> 에서 쓰므로 머리글 대신 tt_company 쿠키로 회사를 정해도 돼요.',
      auth: 'company',
      params: [pathParam('name', '파일 이름', str())],
      res: { 200: ['사진', { type: 'string', format: 'binary' }, 'image/*'] },
      errors: [404],
    }),
  },
};

export const schemas = {};
