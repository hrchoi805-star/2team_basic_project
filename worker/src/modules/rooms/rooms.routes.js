import { Hono } from 'hono';
import { requireAuth } from '../../middleware/requireAuth.js';
import { getIo } from '../../realtime/io.js';
import { listRooms, findRoom, listMembers, findMember, createRoom, joinRoom, leaveRoom, isMember, canSeeRoom, listViewerIds, deleteGroupRoom, invitableUsers, setFavorite } from './rooms.service.js';
import { canChatWith, getOrCreateDirectRoom, withPartner } from './direct.service.js';
import { syncDepartmentRoom } from './department.service.js';
import { syncOnboardingRoom } from './onboarding.service.js';
import { leaveBlockedReason } from './rooms.access.js';
import { publicProfile } from '../auth/auth.service.js';
import { listMessages, listMessagesAfter, saveMessage, listMyMentions } from '../messages/messages.service.js';
import { reportMessage } from '../messages/reports.service.js';
import { toId, toIntInRange } from '../../lib/validate.js';

const router = new Hono();
router.use(requireAuth); // 이 아래 API 는 모두 로그인 필요

// 주소의 :roomId 를 숫자로 바꾸고, 없는 방·볼 수 없는 방이면 404 (있는지도 알려 주지 않음)
async function loadRoom(c, next) {
  const roomId = toId(c.req.param('roomId'));
  const room = roomId ? await findRoom(roomId) : null;
  if (!room || !(await canSeeRoom(room.id, c.get('user').id))) return c.json({ message: '없는 채팅방이에요.' }, 404);
  c.set('room', room);
  await next();
}

const body = (c) => c.req.json().catch(() => ({}));

// 참여·나가기 소식: 단체방은 접속한 모두에게, 나머지는 그 방을 볼 수 있는 사람에게만
async function emitMembers(room, data) {
  const io = getIo();
  if (room.type === 'group') return io.emit('room:members', data);
  const viewers = (await listViewerIds(room.id)).map((id) => `user:${id}`);
  if (viewers.length) io.to(viewers).emit('room:members', data);
}

// GET /api/rooms → { rooms: [...] }
router.get('/', async (c) => {
  const user = c.get('user');
  await syncDepartmentRoom(user).catch((err) => console.error('[부서방]', err)); // 실패해도 목록은 보여 줌
  await syncOnboardingRoom(user).catch((err) => console.error('[신규 입사자 안내]', err)); // 부서 없는 사람 · 인사팀 · 관리자 (2026-12-18)
  return c.json({ rooms: await withPartner(await listRooms(user.id), user.id) });
});

// POST /api/rooms { name } → 201 { room }
router.post('/', async (c) => {
  const name = String((await body(c))?.name ?? '').trim();
  if (!name || name.length > 30) return c.json({ message: '방 이름은 1~30자예요.' }, 400);
  const room = await createRoom(name, c.get('user').id);
  getIo().emit('room:created', { ...room, memberCount: 1 });
  return c.json({ room }, 201);
});

// POST /api/rooms/direct { userId } → { room }  상대와의 1:1 방 (없으면 만든다)
router.post('/direct', async (c) => {
  const me = c.get('user');
  const partnerId = toId((await body(c))?.userId);
  if (partnerId === me.id) return c.json({ message: '나와는 1:1 대화를 할 수 없어요.' }, 400);
  if (!partnerId || !(await canChatWith(partnerId))) return c.json({ message: '없는 사용자예요.' }, 404);

  const { room, isNew, rejoined } = await getOrCreateDirectRoom(me.id, partnerId);
  if (isNew) {
    // 방 이름(상대 이름)이 서로 달라서 한 명씩 따로 보낸다
    for (const id of [me.id, partnerId]) {
      const [mine] = await withPartner([room], id);
      getIo().to(`user:${id}`).emit('room:created', { ...mine, memberCount: 2 });
    }
  }
  const [mine] = await withPartner([room], me.id);
  // 나갔던 1:1 방을 다시 열면 (프로필 카드의 "1:1 대화" 등) 내 다른 탭·사이드바 목록에도 방이 다시 생기게
  if (rejoined) getIo().to(`user:${me.id}`).emit('room:created', { ...mine, memberCount: 2 });
  return c.json({ room: mine }, isNew ? 201 : 200);
});

// PUT /api/rooms/:roomId/favorite { on } → { roomId, favorite, favoritedAt }  즐겨찾기 켜기 · 끄기 (2026-12-21 홈 개편)
//   켜기는 참여 중인 방만 (볼 수 없는 방은 loadRoom 이 404), AI 봇 방은 안 됨. 내 다른 탭 · 창에도 바로 보이게 room:favorite
// 나를 언급한 메시지 (홈, 2026-12-21): 최근 20개 + 안 읽은 개수. /:roomId 보다 먼저 (mentions 를 방 번호로 읽지 않게)
router.get('/mentions', async (c) => c.json(await listMyMentions(c.get('user').id, 20)));

router.put('/:roomId/favorite', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  const on = (await body(c))?.on === true;
  if (on && room.type === 'bot') return c.json({ message: 'AI 비서 대화는 즐겨찾기할 수 없어요.' }, 400);
  if (on && !(await isMember(room.id, me.id))) return c.json({ message: '참여 중인 대화방만 즐겨찾기할 수 있어요.' }, 403);
  const result = { roomId: room.id, ...(await setFavorite(room.id, me.id, on)) };
  getIo().to(`user:${me.id}`).emit('room:favorite', result);
  return c.json(result);
});

// GET /api/rooms/:roomId → { room, members, joined }
router.get('/:roomId', loadRoom, async (c) => {
  const me = c.get('user');
  const members = await listMembers(c.get('room').id);
  const [room] = await withPartner([c.get('room')], me.id);
  return c.json({ room, members, joined: members.some((m) => m.id === me.id) });
});

// POST /api/rooms/:roomId/join → { joined: true, isNew }
router.post('/:roomId/join', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  const isNew = await joinRoom(room.id, me.id);
  if (isNew) {
    const member = await findMember(room.id, me.id); // 들어온 순간의 책갈피도 같이 → 다른 사람 화면의 숫자가 정확해짐
    await emitMembers(room, { roomId: room.id, change: 'join', user: { ...publicProfile(me), ...member } });
    const notice = await saveMessage({ roomId: room.id, type: 'system', content: `${me.nickname}님이 들어왔어요.` });
    getIo().to(`room:${room.id}`).emit('message:new', notice);
  }
  return c.json({ joined: true, isNew });
});

// POST /api/rooms/:roomId/invite { userIds: [3, 5] } → { invited: [{ id, nickname, … }] }  단체 채팅에 사람 초대
// - 단체 채팅만, 그 방 참여자만 초대할 수 있다 (안 들어온 사람이 남을 끌어들이지 못하게)
// - 없는 사람·봇·이미 참여한 사람은 조용히 빼고 나머지만 넣는다 (그사이 스스로 들어온 경우 등)
// - 초대받은 사람은 "들어온" 것과 똑같이 참여자가 된다: 방 사람들 화면에 room:members(join),
//   초대받은 사람의 목록에서는 "참여할 수 있는" → 참여한 방으로 옮겨짐 (같은 이벤트를 모두가 받음)
// - 안내 글 "포너님이 가나님, 다라님을 초대했어요." 를 남기고, 초대받은 사람에게는 알림(notify:message)도 보낸다
//   (책갈피는 안내 글 바로 앞 → 들어가 보면 안내 글 하나가 안 읽음으로 보임)
const INVITE_MAX = 50; // 한 번에 초대할 수 있는 사람 수
router.post('/:roomId/invite', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  if (room.type !== 'group') return c.json({ message: '단체 채팅에만 초대할 수 있어요.' }, 400);
  if (!(await isMember(room.id, me.id))) return c.json({ message: '참여한 단체 채팅에서만 초대할 수 있어요.' }, 403);
  const raw = (await body(c))?.userIds;
  const ids = Array.isArray(raw) ? [...new Set(raw.map(toId).filter(Boolean))].filter((id) => id !== me.id) : [];
  if (!ids.length) return c.json({ message: '초대할 사람을 골라 주세요.' }, 400);
  if (ids.length > INVITE_MAX) return c.json({ message: `한 번에 ${INVITE_MAX}명까지 초대할 수 있어요.` }, 400);

  const invited = [];
  for (const person of await invitableUsers(room.id, ids)) {
    if (!(await joinRoom(room.id, person.id))) continue; // 그사이 스스로 들어왔으면 건너뜀
    const member = await findMember(room.id, person.id);
    await emitMembers(room, { roomId: room.id, change: 'join', user: { ...publicProfile(person), ...member } });
    invited.push(publicProfile(person));
  }
  if (invited.length) {
    const names = invited.map((p) => `${p.nickname}님`).join(', ');
    const notice = await saveMessage({ roomId: room.id, type: 'system', content: `${me.nickname}님이 ${names}을 초대했어요.` });
    const io = getIo();
    io.to(`room:${room.id}`).emit('message:new', notice);
    io.to(invited.map((p) => `user:${p.id}`)).emit('notify:message', { roomId: room.id, roomName: room.name, message: notice });
  }
  return c.json({ invited });
});

// POST /api/rooms/:roomId/leave → { left }
router.post('/:roomId/leave', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  const blocked = leaveBlockedReason(room, me); // 봇 방·내 부서방은 나갈 수 없음 (1:1 방은 나가도 대화가 남음)
  if (blocked) return c.json({ message: blocked }, 400);
  const left = await leaveRoom(room.id, me.id);
  if (left) {
    const io = getIo();
    io.in(`user:${me.id}`).socketsLeave(`room:${room.id}`); // 이 사람의 모든 탭이 더 이상 이 방 메시지를 받지 않게
    const data = { roomId: room.id, change: 'leave', user: publicProfile(me) };
    await emitMembers(room, data);
    // 1:1 방은 나간 사람이 더 이상 "볼 수 있는 사람"이 아니라 위에서 빠진다 → 내 다른 탭 목록에서도 빠지게 따로 보냄
    // (최종 관리자가 나간 다른 부서방은 여전히 볼 수 있어서 위에서 이미 받음 → 또 보내면 참여자 수가 두 번 줄어듦)
    if (!(await canSeeRoom(room.id, me.id))) io.to(`user:${me.id}`).emit('room:members', data);
    const notice = await saveMessage({ roomId: room.id, type: 'system', content: `${me.nickname}님이 나갔어요.` });
    io.to(`room:${room.id}`).emit('message:new', notice);
  }
  return c.json({ left });
});

// DELETE /api/rooms/:roomId → { deleted: true }  단체 채팅 삭제 (만든 사람만)
// 대화·참여 기록이 모두 지워지고 되돌릴 수 없다. 화면은 삭제 전에 한 번 묻는다.
// 단체 채팅은 모두가 목록에서 보는 방이라 접속한 모두에게 room:deleted → 목록에서 빼고, 그 방을 보고 있던 화면은 목록으로
router.delete('/:roomId', loadRoom, async (c) => {
  const me = c.get('user');
  const room = c.get('room');
  if (room.type !== 'group') return c.json({ message: '단체 채팅만 삭제할 수 있어요.' }, 400);
  if (room.createdBy !== me.id) return c.json({ message: '채팅방을 만든 사람만 삭제할 수 있어요.' }, 403);
  if (!(await deleteGroupRoom(room.id))) return c.json({ message: '없는 채팅방이에요.' }, 404); // 그사이 이미 지워짐
  getIo().emit('room:deleted', { roomId: room.id });
  return c.json({ deleted: true });
});

// GET /api/rooms/:roomId/messages?before=<id>&limit=50  (이전 대화)  |  ?after=<id>&limit=100  (다시 연결됐을 때 빈틈 채우기)
router.get('/:roomId/messages', loadRoom, async (c) => {
  const room = c.get('room');
  if (!(await isMember(room.id, c.get('user').id))) return c.json({ message: '참여한 방의 메시지만 볼 수 있어요.' }, 403);
  const limit = toIntInRange(c.req.query('limit'), { min: 1, max: 100, fallback: 50 });
  const after = toId(c.req.query('after'));
  if (after) return c.json(await listMessagesAfter(room.id, { after, limit }));
  return c.json(await listMessages(room.id, { before: toId(c.req.query('before')), limit }));
});

// POST /api/rooms/:roomId/messages/:messageId/report  { reason: abuse|harass|privacy|spam|other, detail? } → 201 { ok }
//   채팅 신고 (2026-12-18, reports.service.js): 그 방 참여자만. 내 글 · 봇 글 · 지운 글은 안 됨, 같은 메시지는 한 번만
router.post('/:roomId/messages/:messageId/report', loadRoom, async (c) => {
  const room = c.get('room');
  const me = c.get('user');
  if (!(await isMember(room.id, me.id))) return c.json({ message: '참여한 방의 메시지만 신고할 수 있어요.' }, 403);
  const messageId = toId(c.req.param('messageId'));
  if (!messageId) return c.json({ message: '없는 메시지예요.' }, 404);
  const { reason, detail } = await body(c);
  const result = await reportMessage({ roomId: room.id, messageId, reporterId: me.id, reason, detail });
  if (!result.ok) return c.json({ message: result.message }, result.status);
  return c.json({ ok: true }, 201);
});

export default router;
