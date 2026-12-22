// /api/drive — modules/drive/drive.routes.js · content.routes.js
import { op, ref, obj, str, int, bool, arr, nullable, pathParam, query, header, ok } from './common.js';

const tag = 'Drive';
const fileId = pathParam('id', '파일 번호');
const folderId = pathParam('id', '폴더 번호');
const googleRole = str('구글 권한', { enum: ['reader', 'commenter', 'writer'] });
const folder = obj({ id: int(), name: str(), parentId: nullable(int('위 폴더 (맨 위면 null)')) }, ['id', 'name'], '폴더');
const file = ref('DriveFile');
const level = str('권한 등급', { enum: ['view', 'edit', 'manage'] });
const bulk = obj({ done: int('처리한 수'), failed: int('실패한 수'), remaining: int('남은 수 (0보다 크면 한 번 더 부름)') }, ['done', 'failed', 'remaining']);
const trashKind = pathParam('kind', '종류', str('', { enum: ['folders', 'files'] }));

export const tags = [
  {
    name: tag,
    description: [
      '공유 드라이브. 권한(보기 · 편집 · 관리)은 폴더마다 정해져 있고, 권한이 없으면 403 · 볼 수 없으면 404.',
      '파일 내용은 POST /files/{id}/link 로 60초짜리 내려받기 주소를 받아서 받아요.',
    ].join('\n\n'),
  },
];

export const paths = {
  '/api/drive/download/{token}': {
    get: op({
      tag,
      summary: '서명 주소로 내려받기',
      description: 'POST /files/{id}/link 가 준 주소. 로그인 머리글 대신 60초짜리 표로 확인하고, 받는 순간 권한을 다시 확인해요. 응답 머리글 X-File-Version = 편집기 저장용 판.',
      auth: 'company',
      params: [pathParam('token', '내려받기 표', str())],
      res: { 200: ['파일 내용 (inline 이면 바로 보기, 아니면 내려받기)', { type: 'string', format: 'binary' }, 'application/octet-stream'] },
      errors: [400, 404, 410],
    }),
  },
  '/api/drive/tree': {
    get: op({
      tag,
      summary: '폴더 나무',
      description: '내가 볼 수 있는 폴더 전체.',
      res: { 200: ['폴더 나무', obj({ canCreateRoot: bool('맨 위에 폴더를 만들 수 있는지'), folders: arr(folder) }, ['folders'])] },
    }),
  },
  '/api/drive/search': {
    get: op({
      tag,
      summary: '파일 찾기',
      description: '내가 볼 수 있는 파일 중 이름 · 날짜 · 폴더 · 종류로.',
      params: [
        query('q', '이름 일부'),
        query('from', '올린 날 시작 (YYYY-MM-DD)'),
        query('to', '올린 날 끝 (YYYY-MM-DD)'),
        query('folderId', '이 폴더 안에서', int()),
        query('kind', '파일 종류'),
        query('limit', '가져올 개수', int('', { default: 20 })),
      ],
      res: { 200: ['찾은 파일', obj({ files: arr(file), total: int() }, ['files', 'total'])] },
      errors: [404],
    }),
  },
  '/api/drive/folders': {
    post: op({
      tag,
      summary: '폴더 만들기',
      body: obj({ parentId: nullable(int('위 폴더 (null = 맨 위)')), name: str('폴더 이름') }, ['name']),
      res: { 201: ['만든 폴더', obj({ folder }, ['folder'])] },
      errors: [400, 404, 409],
    }),
  },
  '/api/drive/folders/{id}': {
    parameters: [folderId],
    patch: op({
      tag,
      summary: '폴더 이름 바꾸기 · 옮기기',
      body: obj({ name: str('새 이름'), parentId: nullable(int('옮길 위 폴더 (null = 맨 위)')) }),
      res: { 200: ['바뀐 폴더', obj({ folder }, ['folder'])] },
      errors: [400, 404, 409],
    }),
    delete: op({ tag, summary: '폴더 휴지통으로', description: '안에 든 구글 문서도 구글 휴지통으로.', res: { 200: ['옮김', ok] }, errors: [404] }),
  },
  '/api/drive/folders/{id}/contents': {
    get: op({
      tag,
      summary: '폴더 안 보기',
      params: [pathParam('id', '폴더 번호 (root = 맨 위)', str('', { example: 'root' }))],
      res: {
        200: [
          '폴더 안의 폴더 · 파일',
          obj(
            {
              folder: nullable(obj({ id: int(), name: str(), parentId: nullable(int()), locked: bool() }, [], '지금 폴더 (맨 위면 null)')),
              path: arr(obj({ id: int(), name: str() }), '맨 위부터 지금 폴더까지'),
              folders: arr(folder),
              files: arr(file),
              myLevel: nullable(level),
              canCreateHere: bool('여기에 만들 · 올릴 수 있는지'),
            },
            ['folders', 'files'],
          ),
        ],
      },
      errors: [404],
    }),
  },
  '/api/drive/folders/{id}/permissions': {
    parameters: [folderId],
    get: op({ tag, summary: '폴더 권한 보기 (관리 권한)', res: { 200: ['권한', ref('DrivePermissions')] }, errors: [404] }),
    put: op({
      tag,
      summary: '폴더 권한 바꾸기 (관리 권한)',
      body: obj(
        {
          inherit: bool('위 폴더 권한 이어받기'),
          botEnabled: bool('AI 봇이 이 폴더 글을 읽어도 되는지'),
          grants: arr(
            obj(
              {
                type: str('대상', { enum: ['user', 'department', 'all'] }),
                userId: int('type=user 일 때'),
                department: str('type=department 일 때 부서 이름'),
                level,
              },
              ['type', 'level'],
            ),
            '이 폴더에 직접 주는 권한 (최대 200줄, 같은 대상은 높은 등급 하나만)',
            { maxItems: 200 },
          ),
        },
        ['grants'],
      ),
      res: { 200: ['바뀐 권한', ref('DrivePermissions')] },
      errors: [400, 404],
    }),
  },
  '/api/drive/folders/{id}/files': {
    post: op({
      tag,
      summary: '파일 올리기',
      description: '본문 = 파일 하나 그대로 (JSON 아님). 여러 개는 하나씩 차례로 보내요. 실행 파일은 거절해요.',
      params: [folderId, header('X-File-Name', '파일 이름 (encodeURIComponent)', str(), true)],
      rawBody: { types: ['application/octet-stream', '*/*'], description: '파일 내용 그대로' },
      res: { 201: ['올린 파일', obj({ files: arr(obj({ id: int(), name: str(), size: int(), version: str('봇 색인용 판') })) }, ['files'])] },
      errors: [400, 404, 413, 507],
    }),
  },
  '/api/drive/folders/{id}/google': {
    post: op({
      tag,
      summary: '구글 문서 새로 만들기',
      description: '만든 사람의 구글 드라이브에 빈 문서를 만들고 이 폴더에 넣어요. 구글 계정 연결이 필요해요.',
      params: [folderId],
      body: obj({ kind: str('', { enum: ['document', 'spreadsheet', 'presentation'] }), name: str('이름') }, ['kind', 'name']),
      res: { 201: ['만든 파일', obj({ file }, ['file'])] },
      errors: [400, 404, 409, 502],
    }),
  },
  '/api/drive/files/{id}': {
    parameters: [fileId],
    get: op({ tag, summary: '파일 카드 (채팅에 붙인 파일)', res: { 200: ['파일', obj({ file }, ['file'])] }, errors: [404] }),
    patch: op({
      tag,
      summary: '파일 이름 바꾸기 · 옮기기',
      body: obj({ name: str('새 이름'), folderId: int('옮길 폴더') }),
      res: { 200: ['바뀐 파일', obj({ file }, ['file'])] },
      errors: [400, 404, 409],
    }),
    delete: op({ tag, summary: '파일 휴지통으로', res: { 200: ['옮김', ok] }, errors: [404] }),
  },
  '/api/drive/files/{id}/link': {
    post: op({
      tag,
      summary: '내려받기 주소 받기',
      params: [fileId],
      body: obj({ inline: bool('화면 안에서 바로 보기 (미리보기 · 편집기)') }),
      bodyRequired: false,
      res: { 200: ['60초짜리 주소', obj({ url: str('/api/drive/download/{token}'), expiresIn: int('초') }, ['url', 'expiresIn'])] },
      errors: [404],
    }),
  },
  '/api/drive/files/{id}/content': {
    put: op({
      tag,
      summary: '파일 내용 바꾸기 (웹 편집기 저장, 시험판)',
      description: '본문 = 새 내용 그대로. X-Base-Version = 편집기를 열 때 받은 판 (내려받기 응답의 X-File-Version). 그사이 누가 먼저 저장했으면 409. 구글 문서는 400.',
      params: [fileId, header('X-Base-Version', '고친 판', str(), true)],
      rawBody: { types: ['application/octet-stream'], description: '새 내용 그대로' },
      res: { 200: ['저장됨', obj({ file: obj({ id: int(), size: int(), updatedAt: str(), version: str('새 판') }) }, ['file'])] },
      errors: [400, 404, 409, 413, 507],
    }),
  },
  '/api/drive/files/{id}/google': {
    post: op({
      tag,
      summary: '구글 편집 화면 주소',
      description: '구글 권한 그대로. 관리자는 편집자로 넣어 줘요.',
      params: [fileId],
      res: { 200: ['주소', obj({ url: str(), kind: str(), email: str(), role: str(), owner: obj({}), canManage: bool() }, ['url'])] },
      errors: [404, 409, 502],
    }),
  },
  '/api/drive/files/{id}/google/shares': {
    parameters: [fileId],
    get: op({ tag, summary: '구글 문서 공유 목록 (만든 사람만)', res: { 200: ['공유', obj({ people: arr(obj({})), link: obj({}), members: arr(obj({})) })] }, errors: [404, 502] }),
    post: op({
      tag,
      summary: '구글 문서 공유 더하기 (만든 사람만)',
      body: obj({ userId: int('TeamTalk 사람 번호'), role: googleRole, notify: bool('구글 알림 메일') }, ['userId', 'role']),
      res: { 201: ['더함', obj({ id: str('구글 권한 id'), nickname: str() })] },
      errors: [400, 404, 502],
    }),
  },
  '/api/drive/files/{id}/google/shares/{pid}': {
    parameters: [fileId, pathParam('pid', '구글 권한 id', str())],
    patch: op({ tag, summary: '구글 문서 공유 권한 바꾸기', description: '관리자는 편집자 아래로 못 내려요.', body: obj({ role: googleRole }, ['role']), res: { 200: ['바뀜', obj({})] }, errors: [400, 404, 502] }),
    delete: op({ tag, summary: '구글 문서 공유 빼기', res: { 200: ['뺌', obj({})] }, errors: [400, 404, 502] }),
  },
  '/api/drive/files/{id}/google/link': {
    put: op({
      tag,
      summary: '구글 문서 일반 액세스',
      description: 'null = 제한됨, 아니면 링크가 있는 모든 사용자에게 그 권한.',
      params: [fileId],
      body: obj({ role: nullable(googleRole) }, ['role']),
      res: { 200: ['바뀜', obj({})] },
      errors: [400, 404, 502],
    }),
  },
  '/api/drive/files/{id}/to-google': {
    post: op({
      tag,
      summary: '구글 문서 사본 만들기',
      description: '워드 · 엑셀 · PPT · CSV 를 같은 폴더에 구글 문서 사본으로 (원본은 그대로).',
      params: [fileId],
      res: { 201: ['만든 사본', obj({ file }, ['file'])] },
      errors: [400, 404, 409, 502],
    }),
  },
  '/api/drive/google-sync': {
    post: op({
      tag,
      summary: '구글 변경 지금 맞추기 (관리자)',
      description: '구글에서 지운 · 되살린 문서를 바로 맞춰요. 평소엔 2시간마다 자동.',
      res: { 200: ['결과', obj({ checked: int(), trashed: int(), restored: int(), skipped: int() })] },
    }),
  },
  '/api/drive/trash': {
    get: op({ tag, summary: '휴지통', res: { 200: ['휴지통', obj({ folders: arr(obj({ id: int(), name: str(), canPurge: bool() })), files: arr(obj({ id: int(), name: str(), canPurge: bool() })) })] } }),
    delete: op({
      tag,
      summary: '휴지통 비우기',
      description: '관리 권한이 있는 항목만 영구 삭제 (되돌릴 수 없음). 한 번에 15개 — remaining 이 남으면 다시 불러요.',
      res: { 200: ['결과', bulk] },
    }),
  },
  '/api/drive/trash/restore-all': {
    post: op({ tag, summary: '휴지통 모두 복원', description: '편집 권한이 있는 항목만. 한 번에 15개.', res: { 200: ['결과', bulk] } }),
  },
  '/api/drive/trash/{kind}/{id}/restore': {
    post: op({ tag, summary: '휴지통에서 하나 복원', params: [trashKind, pathParam('id', '폴더 · 파일 번호')], res: { 200: ['복원', ok] }, errors: [404, 409] }),
  },
  '/api/drive/trash/{kind}/{id}': {
    delete: op({ tag, summary: '하나 영구 삭제 (관리 권한)', description: '되돌릴 수 없어요.', params: [trashKind, pathParam('id', '폴더 · 파일 번호')], res: { 200: ['지움', ok] }, errors: [404] }),
  },
};

const grant = obj(
  {
    id: int(),
    type: str('', { enum: ['user', 'department', 'all'] }),
    level: str('', { enum: ['view', 'edit', 'manage'] }),
    user: nullable(obj({ id: int(), nickname: str(), department: nullable(str()) })),
    department: nullable(str()),
  },
  ['type', 'level'],
);

export const schemas = {
  DriveFile: obj(
    {
      id: int(),
      folderId: int(),
      folderName: str('폴더 이름 (찾기 · 파일 카드)'),
      name: str('파일 이름'),
      mimeType: nullable(str()),
      size: int('바이트'),
      createdAt: str(),
      updatedAt: str(),
      uploadedBy: nullable(obj({ id: int(), nickname: str() })),
      version: str('판 (봇 색인 · 편집기 저장용)'),
      myLevel: str('폴더보다 권한이 낮은 파일만: 이 파일의 내 등급', { enum: ['view', 'edit', 'manage'] }),
    },
    ['id', 'name', 'size'],
  ),
  DrivePermissions: obj(
    {
      folder: obj({ id: int(), name: str(), inherit: bool(), botEnabled: bool(), botFromParent: bool('위 폴더에서 이미 봇 허용'), isRoot: bool() }),
      grants: arr(grant, '이 폴더에 직접 준 권한'),
      inherited: arr(obj({ folderId: int(), folderName: str(), grants: arr(grant) }), '위 폴더에서 이어받는 권한'),
      myLevel: str('', { enum: ['view', 'edit', 'manage'] }),
    },
    ['folder', 'grants'],
  ),
};
