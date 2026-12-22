// /api/rooms — modules/rooms/rooms.routes.js (메시지 보내기 · 고치기 · 반응은 실시간 /ws 로)
import { REPORT_REASONS, REPORT_DETAIL_MAX } from '../modules/messages/reports.service.js';
import { op, ref, obj, str, int, bool, arr, nullable, pathParam, query } from './common.js';

const tag = 'Rooms';
const roomId = pathParam('roomId', '채팅방 번호');
const room = obj({ room: ref('Room') }, ['room']);

export const tags = [
  {
    name: tag,
    description: '채팅방 · 지난 메시지. 메시지 보내기 · 고치기 · 지우기 · 반응 · 읽음은 실시간 연결(/ws)로 해요. 없는 방 · 볼 수 없는 방은 모두 404 (있는지도 알려 주지 않음).',
  },
];

export const paths = {
  '/api/rooms': {
    get: op({
      tag,
      summary: '채팅방 목록',
      description: '참여한 방 + 참여할 수 있는 방. 부서방 · 신규 입사자 안내 방은 여기서 맞춰 넣어요.',
      res: { 200: ['채팅방 목록', obj({ rooms: arr(ref('Room')) }, ['rooms'])] },
    }),
    post: op({
      tag,
      summary: '단체 채팅 만들기',
      body: obj({ name: str('방 이름 (1~30자)', { minLength: 1, maxLength: 30 }) }, ['name']),
      res: { 201: ['만든 방', room] },
      errors: [400],
    }),
  },
  '/api/rooms/direct': {
    post: op({
      tag,
      summary: '1:1 대화 열기',
      description: '상대와의 1:1 방 (없으면 만들어서 201, 있으면 200).',
      body: obj({ userId: int('상대 번호', { minimum: 1 }) }, ['userId']),
      res: { 200: ['있던 방', room], 201: ['새로 만든 방', room] },
      errors: [400, 404],
    }),
  },
  '/api/rooms/mentions': {
    get: op({
      tag,
      summary: '나를 언급한 메시지 (홈)',
      description: '최근 20개 + 안 읽은 개수.',
      res: {
        200: [
          '언급 목록',
          obj(
            {
              mentions: arr(
                obj({
                  id: int('메시지 번호'),
                  roomId: int(),
                  roomType: str(),
                  roomName: str(),
                  content: str(),
                  createdAt: str(),
                  user: nullable(obj({ id: int(), nickname: str() }, [], '보낸 사람')),
                }),
              ),
              unread: int('안 읽은 개수'),
            },
            ['mentions', 'unread'],
          ),
        ],
      },
    }),
  },
  '/api/rooms/{roomId}': {
    parameters: [roomId],
    get: op({
      tag,
      summary: '채팅방 하나',
      res: { 200: ['방 + 참여자', obj({ room: ref('Room'), members: arr(ref('PublicUser')), joined: bool('내가 참여했는지') }, ['room', 'members', 'joined'])] },
      errors: [404],
    }),
    delete: op({
      tag,
      summary: '단체 채팅 삭제',
      description: '만든 사람만. 대화 · 참여 기록이 모두 지워지고 되돌릴 수 없어요.',
      res: { 200: ['지움', obj({ deleted: bool('', { const: true }) }, ['deleted'])] },
      errors: [400, 404],
    }),
  },
  '/api/rooms/{roomId}/favorite': {
    parameters: [roomId],
    put: op({
      tag,
      summary: '즐겨찾기 켜기 · 끄기',
      description: '참여 중인 방만. AI 비서 방은 안 돼요.',
      body: obj({ on: bool('켜기') }, ['on']),
      res: { 200: ['결과', obj({ roomId: int(), favorite: bool(), favoritedAt: nullable(str()) }, ['roomId', 'favorite'])] },
      errors: [400, 404],
    }),
  },
  '/api/rooms/{roomId}/join': {
    parameters: [roomId],
    post: op({
      tag,
      summary: '채팅방 들어가기',
      res: { 200: ['참여', obj({ joined: bool('', { const: true }), isNew: bool('이번에 처음 들어왔는지') }, ['joined', 'isNew'])] },
      errors: [404],
    }),
  },
  '/api/rooms/{roomId}/invite': {
    parameters: [roomId],
    post: op({
      tag,
      summary: '단체 채팅에 초대',
      description: '단체 채팅만, 그 방 참여자만 초대할 수 있어요. 없는 사람 · 봇 · 이미 참여한 사람은 조용히 빼요.',
      body: obj({ userIds: arr(int('', { minimum: 1 }), '초대할 사람 번호 (한 번에 50명까지)', { minItems: 1, maxItems: 50 }) }, ['userIds']),
      res: { 200: ['초대한 사람', obj({ invited: arr(ref('PublicUser')) }, ['invited'])] },
      errors: [400, 404],
    }),
  },
  '/api/rooms/{roomId}/leave': {
    parameters: [roomId],
    post: op({
      tag,
      summary: '채팅방 나가기',
      description: '봇 방 · 내 부서방은 나갈 수 없어요 (400). 1:1 방은 나가도 대화가 남아요.',
      res: { 200: ['결과', obj({ left: bool() }, ['left'])] },
      errors: [400, 404],
    }),
  },
  '/api/rooms/{roomId}/messages': {
    parameters: [roomId],
    get: op({
      tag,
      summary: '지난 메시지',
      description: 'before: 그보다 앞의 메시지 (위로 스크롤) / after: 그보다 뒤 (다시 연결됐을 때 빈틈 채우기). 참여한 방만.',
      params: [
        query('before', '이 메시지 번호보다 앞', int()),
        query('after', '이 메시지 번호보다 뒤 (있으면 before 무시)', int()),
        query('limit', '가져올 개수 (1~100)', int('', { minimum: 1, maximum: 100, default: 50 })),
      ],
      res: { 200: ['메시지', obj({ messages: arr(ref('Message'), '오래된 것부터'), hasMore: bool('더 있는지') }, ['messages', 'hasMore'])] },
      errors: [404],
    }),
  },
  '/api/rooms/{roomId}/messages/{messageId}/report': {
    parameters: [roomId, pathParam('messageId', '메시지 번호')],
    post: op({
      tag,
      summary: '메시지 신고',
      description: '그 방 참여자만. 내 글 · 봇 글 · 지운 글은 안 되고, 같은 메시지는 한 번만. 기타를 고르면 사유가 필요해요.',
      body: obj(
        {
          reason: str(Object.entries(REPORT_REASONS).map(([k, v]) => `${k} = ${v}`).join(' / '), { enum: Object.keys(REPORT_REASONS) }),
          detail: str(`사유 (최대 ${REPORT_DETAIL_MAX}자)`, { maxLength: REPORT_DETAIL_MAX }),
        },
        ['reason'],
      ),
      res: { 201: ['신고함', obj({ ok: bool() }, ['ok'])] },
      errors: [400, 404, 409],
    }),
  },
};

export const schemas = {
  Room: obj(
    {
      id: int(),
      name: str('방 이름 (1:1 방은 상대 이름)'),
      type: str('방 종류: group 단체 · direct 1:1 · department 부서방 · bot AI 비서 · onboarding 신규 입사자 안내', { example: 'group' }),
      department: nullable(str('부서방이면 그 부서')),
      createdAt: str(),
      memberCount: int(),
      joined: bool('내가 참여했는지'),
      unreadCount: int('안 읽은 메시지 수'),
      lastText: nullable(str('마지막 메시지 (80자까지)')),
      lastAt: nullable(str()),
      lastBy: nullable(str('마지막 메시지 보낸 사람')),
      favoritedAt: nullable(str('즐겨찾기한 때')),
    },
    ['id', 'name', 'type'],
  ),
  Message: obj(
    {
      id: int(),
      roomId: int(),
      type: str('메시지 종류 (text · file · system …)'),
      content: str('내용 (지운 메시지는 빈 글자)'),
      metadata: nullable(obj({}, [], '파일 카드 등 덧붙임')),
      createdAt: str(),
      editedAt: nullable(str()),
      deletedAt: nullable(str()),
      reactions: arr(obj({ emoji: str('', { example: '👍' }), userIds: arr(int()) }), '반응 (먼저 누른 순서)'),
      user: nullable(obj({ id: int(), nickname: str(), department: nullable(str()), role: str(), avatarUrl: nullable(str()) }, [], '보낸 사람 (안내 글이면 null)')),
    },
    ['id', 'roomId', 'type', 'content', 'createdAt'],
  ),
};
