// API 문서 공용 도우미 (openapi.js 가 모듈별 파일을 모아 하나의 명세로)
// 모듈마다 openapi/<이름>.js 에서 { tags, paths, schemas } 를 내보낸다. 실제 API 코드는 건드리지 않음

export const json = (schema) => ({ 'application/json': { schema } });
export const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

// ── 값 모양 ──
export const str = (description, extra = {}) => ({ type: 'string', ...(description ? { description } : {}), ...extra });
export const int = (description, extra = {}) => ({ type: 'integer', ...(description ? { description } : {}), ...extra });
export const num = (description, extra = {}) => ({ type: 'number', ...(description ? { description } : {}), ...extra });
export const bool = (description, extra = {}) => ({ type: 'boolean', ...(description ? { description } : {}), ...extra });
export const arr = (items, description, extra = {}) => ({ type: 'array', items, ...(description ? { description } : {}), ...extra });
export const nullable = (schema) => ({ ...schema, type: [schema.type, 'null'] });
export const date = (description = '날짜 YYYY-MM-DD') => ({ type: 'string', format: 'date', description, example: '2026-12-24' });
export const time = (description = '시각 HH:mm') => ({ type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', description, example: '10:00' });
export const id = (description = '번호') => ({ type: 'integer', minimum: 1, description });
// 칸 목록 + 꼭 있는 칸. 서버가 칸을 더 붙여 줄 수 있어서 additionalProperties 는 막지 않음
export const obj = (properties = {}, required, description) => ({
  type: 'object',
  ...(description ? { description } : {}),
  ...(required?.length ? { required } : {}),
  properties,
});
export const ok = obj({ ok: bool('', { const: true }) }, ['ok']);

// ── 주소 · 쿼리 · 머리글 값 ──
export const pathParam = (name, description = '번호', schema = id()) => ({ name, in: 'path', required: true, description, schema });
export const query = (name, description, schema = str(), required = false) => ({ name, in: 'query', required, description, schema });
export const header = (name, description, schema = str(), required = false) => ({ name, in: 'header', required, description, schema });
export const range = (what = '기간', max = 62) => [
  query('from', `${what} 시작 날짜 (YYYY-MM-DD)`, date(), true),
  query('to', `${what} 끝 날짜 (YYYY-MM-DD, 둘 다 포함, 최대 ${max}일)`, { ...date(), example: '2026-12-31' }, true),
];
export const paging = (maxLimit = 100, fallback = 50) => [
  query('offset', '건너뛸 개수', int('', { minimum: 0, default: 0 })),
  query('limit', `가져올 개수 (1~${maxLimit})`, int('', { minimum: 1, maximum: maxLimit, default: fallback })),
];

// ── 인증 ──
// login: 회사 코드 + 로그인 토큰 (기본) / company: 회사 코드만 (로그인 전) / none: 아무것도 (회사 고르기 전 · 구글이 부르는 주소)
const SECURITY = {
  login: undefined, // 명세 전체 기본값 (openapi.js)
  company: [{ company: [] }],
  none: [],
};

// 오류 응답 (상태 코드 → components.responses 이름)
const ERRORS = {
  400: 'BadRequest',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'NotFound',
  409: 'Conflict',
  410: 'Gone',
  413: 'TooLarge',
  429: 'TooMany',
  502: 'BadGateway',
  503: 'Unavailable',
  507: 'StorageFull',
};

// API 하나
//   auth: 'login'(기본) | 'company' | 'none'. login 이면 401 · 403 을 자동으로 붙임 (로그인 · 임시 비밀번호 · 보안 등록 필수)
//   body: JSON 본문 모양, rawBody: { type, description } JSON 이 아닌 본문 (파일 그대로 등)
//   res: 성공 응답 { 200: [설명, 모양] } — 모양이 없으면 내용 없이, 문자열 type 이면 그 형식
//   errors: 더 붙일 오류 상태 코드 [400, 404 …]
export function op({ tag, summary, description, auth = 'login', params = [], body, bodyRequired = true, rawBody, res = {}, errors = [] }) {
  const responses = {};
  for (const [status, value] of Object.entries(res)) {
    const [desc, schema, type] = Array.isArray(value) ? value : [value];
    if (type) responses[status] = { description: desc, content: { [type]: { schema: schema ?? str() } } };
    else responses[status] = schema ? { description: desc, content: json(schema) } : { description: desc };
  }
  const codes = new Set(errors);
  if (auth === 'login') {
    codes.add(401);
    codes.add(403);
  }
  for (const code of [...codes].sort()) responses[code] = { $ref: `#/components/responses/${ERRORS[code]}` };
  return {
    tags: [tag],
    summary,
    ...(description ? { description } : {}),
    ...(SECURITY[auth] !== undefined ? { security: SECURITY[auth] } : {}),
    ...(params.length ? { parameters: params } : {}),
    ...(body ? { requestBody: { required: bodyRequired, content: json(body) } } : {}),
    ...(rawBody ? { requestBody: { required: true, description: rawBody.description, content: Object.fromEntries(rawBody.types.map((t) => [t, { schema: { type: 'string', format: 'binary' } }])) } } : {}),
    responses,
  };
}

// ── 여러 모듈이 같이 쓰는 모양 ──
export const commonSchemas = {
  Error: obj(
    {
      message: str('사용자에게 보여 줄 문구', { example: '잘못된 요청이에요.' }),
      code: str('화면이 구분할 때 쓰는 코드 (있을 때만)', { example: 'SECURITY_REQUIRED' }),
      wait: int('다시 할 수 있을 때까지 남은 초 (있을 때만)'),
    },
    ['message'],
  ),
  // 다른 사람에게 보여도 되는 칸 (publicProfile)
  PublicUser: obj(
    {
      id: int('', { example: 3 }),
      nickname: str('이름', { example: '김하나' }),
      department: nullable(str('부서 (없으면 null)', { example: '개발팀' })),
      role: str('권한', { enum: ['user', 'admin', 'owner', 'bot'] }),
      position: nullable(str('팀원 · 팀장급 (사원 · 팀장)')),
      title: nullable(str('직책 이름 (대리 · 과장 …)')),
      avatarUrl: nullable(str('프로필 사진 주소')),
    },
    ['id', 'nickname'],
  ),
  // 본인에게만 주는 칸 (로그인 · 내 정보 · 프로필 수정)
  User: {
    allOf: [
      ref('PublicUser'),
      obj({
        username: str('로그인 아이디', { example: 'hana_kim' }),
        workEmail: nullable(str('회사 메일')),
        googleEmail: nullable(str('구글 메일')),
        officePhone: nullable(str('사내 전화번호')),
        mobilePhone: nullable(str('핸드폰')),
        createdAt: str('가입한 때'),
        mustChangePassword: bool('임시 비밀번호로 들어와 새 비밀번호를 정해야 하는지'),
        botName: nullable(str('AI 비서 이름 (나에게만 보임)')),
        securityLocked: bool('보안 등록 필수 때문에 설정 › 보안만 쓸 수 있는 상태 (GET /api/auth/me)'),
      }),
    ],
  },
};

export const commonResponses = {
  BadRequest: { description: '입력이 틀림', content: json(ref('Error')) },
  Unauthorized: { description: '로그인이 필요하거나 만료됨 (code: 다른 기기에서 끝냄 · 강제 로그아웃 등 이유)', content: json(ref('Error')) },
  Forbidden: {
    description: '권한이 없거나 쓸 수 없는 상태: 임시 비밀번호(code MUST_CHANGE_PASSWORD) · 보안 설정 필요(code SECURITY_REQUIRED) · 관리자만 등',
    content: json(ref('Error')),
  },
  NotFound: { description: '없거나 볼 수 없음', content: json(ref('Error')) },
  Conflict: { description: '지금 상태와 맞지 않음 (이미 있음 · 그사이 바뀜 · 겹침 등)', content: json(ref('Error')) },
  Gone: { description: '더는 쓸 수 없는 주소', content: json(ref('Error')) },
  TooLarge: { description: '보낸 내용이 너무 큼', content: json(ref('Error')) },
  TooMany: {
    description: '시도가 너무 많음. Retry-After 머리글 = 다시 할 수 있을 때까지 초',
    headers: { 'Retry-After': { schema: int(), description: '기다릴 초' } },
    content: json(ref('Error')),
  },
  BadGateway: { description: '바깥 서비스(구글 등) 오류', content: json(ref('Error')) },
  Unavailable: { description: '지금 쓸 수 없음 (설정이 없거나 DB 연결 실패 등)', content: json(ref('Error')) },
  StorageFull: { description: '저장 공간 한도를 넘음', content: json(ref('Error')) },
};
