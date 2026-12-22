// TeamTalk API 문서 (OpenAPI 3.1) — 2026-12-23
// 기존 API 코드는 그대로 두고 명세만 따로 적는다. 기능(모듈)마다 openapi/<이름>.js 에 나눠 두고 여기서 하나로 모음
//   API 를 고치거나 새로 만들면 그 기능의 openapi/*.js 도 같이 고칠 것 (주소 · 본문 · 응답 · 오류)
// 보는 곳 (index.js): GET /api/doc → 이 JSON, GET /api/swagger → Scalar 화면
// 회사를 고르기 전(index.js 입구)에서 주므로 회사와 상관없이 모두 같은 문서
// 문서에 넣지 않은 것: 실시간 연결 /ws (WebSocket), 개발용 POST /api/_dev/sql (로컬 DEV_SQL=1 에서만)

import { commonSchemas, commonResponses } from './openapi/common.js';
import * as platform from './openapi/platform.js';
import * as auth from './openapi/auth.js';
import * as rooms from './openapi/rooms.js';
import * as drive from './openapi/drive.js';
import * as calendar from './openapi/calendar.js';
import * as work from './openapi/work.js';
import * as office from './openapi/office.js';
import * as admin from './openapi/admin.js';

// 화면 왼쪽 목록 순서
const parts = [platform, auth, rooms, drive, calendar, work, office, admin];

function merge() {
  const paths = {};
  const schemas = { ...commonSchemas };
  const tags = [];
  for (const part of parts) {
    for (const [path, item] of Object.entries(part.paths)) {
      if (paths[path]) throw new Error(`[openapi] 주소가 두 번 적혔어요: ${path}`);
      paths[path] = item;
    }
    for (const [name, schema] of Object.entries(part.schemas)) {
      if (schemas[name]) throw new Error(`[openapi] 모양 이름이 겹쳐요: ${name}`);
      schemas[name] = schema;
    }
    tags.push(...part.tags);
  }
  // operationId: 적지 않았으면 메서드 + 주소로 (코드 생성기 · Scalar 주소용)
  for (const [path, item] of Object.entries(paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (method === 'parameters' || operation.operationId) continue;
      operation.operationId = `${method}_${path.replace(/^\/(api\/)?/, '').replace(/[{}]/g, '').replace(/[^a-zA-Z0-9]+/g, '_')}`;
    }
  }
  return { paths, schemas, tags };
}

const { paths, schemas, tags } = merge();

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'TeamTalk API',
    version: '0.2.0',
    description: [
      'TeamTalk 서버 API 문서입니다.',
      '',
      '**대부분의 요청에 필요한 것**',
      '- `X-Company`: 회사 코드 (어느 회사 요청인지). 없으면 400 `COMPANY_REQUIRED`, 없는 회사면 404 `COMPANY_NOT_FOUND`. 머리글을 못 붙이는 요청은 `?company=` 또는 `tt_company` 쿠키',
      '- `Authorization: Bearer <토큰>`: 로그인 토큰 (POST /api/auth/login 응답의 token)',
      '',
      'Platform 태그의 API 는 회사를 고르기 전에 쓰므로 둘 다 필요 없어요. 로그인 전에 쓰는 API(가입 · 로그인 · 찾기 등)는 X-Company 만 필요해요.',
      '',
      '오류는 모두 `{ message, code? }` 모양이고, 400~499 는 message 를 화면에 그대로 보여 줘도 돼요.',
      '',
      '메시지 보내기 · 읽음 · 반응 등 실시간 기능은 WebSocket(/ws)이라 이 문서에 없어요.',
    ].join('\n'),
  },
  servers: [{ url: '/', description: '지금 이 서버' }],
  tags,
  security: [{ company: [], bearerAuth: [] }],
  paths,
  components: {
    securitySchemes: {
      company: { type: 'apiKey', in: 'header', name: 'X-Company', description: '회사 코드 (예: acme)' },
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: '로그인 토큰' },
    },
    schemas,
    responses: commonResponses,
  },
};
