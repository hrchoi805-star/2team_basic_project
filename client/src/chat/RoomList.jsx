import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { socket } from '../lib/socket.js';
import { fetchRooms } from '../lib/roomsFetch.js';
import { useAuth } from '../auth/useAuth.js';
import { cleanName } from './roomTitle.js';
import Icon from '../components/common/Icon.jsx';
import Avatar from '../components/users/Avatar.jsx';
import { useUnread } from '../notifications/useUnread.js';
import { botNameOf } from '../../../shared/botName.js';

// 종류 칩 (전달 창 ForwardDialog 와 같은 이름). 순서는 메인 왼쪽 메뉴와 같게 부서 → 단체 → 1:1
const TABS = [
  { key: 'all', label: '전체' },
  { key: 'dept', label: '부서', title: '부서' },
  { key: 'group', label: '단체', title: '단체 채팅' },
  { key: 'direct', label: '1:1', title: '1:1 대화' },
];

// 시간 글자: 오늘이면 "오후 3:12", 어제면 "어제", 올해면 "12월 18일". 서버 시각은 한국 시각 'YYYY-MM-DD HH:MM:SS'
const dayOf = (date) => new Date(date.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
function timeLabel(at) {
  if (!at) return '';
  const date = new Date(`${at.replace(' ', 'T')}+09:00`);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const day = dayOf(date);
  if (day === dayOf(now)) return date.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul' });
  if (day === dayOf(new Date(now.getTime() - 86400e3))) return '어제';
  if (day.slice(0, 4) === dayOf(now).slice(0, 4)) return `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;
  return day.replaceAll('-', '. ');
}

// 미리보기 한 줄: 단체 · 부서방은 "보낸 사람: 내용", 1:1 은 상대 글이면 내용만. 내 글은 "나: "
function previewOf(room, m, myId) {
  if (!m) return null;
  const body =
    m.type === 'file' ? '파일을 보냈어요' : m.type === 'folder' ? '폴더를 보냈어요' : m.type === 'text' || m.type === 'bot' ? m.content : m.content || '업무 카드';
  const text = String(body ?? '').replace(/\s+/g, ' ').trim();
  const who = m.userId === myId ? '나' : room.type === 'direct' || room.type === 'bot' ? '' : m.nickname;
  return who ? `${who}: ${text}` : text;
}

const lastAt = (r) => r.lastMessage?.createdAt ?? '';
const byRecent = (a, b) => lastAt(b).localeCompare(lastAt(a)) || a.id - b.id; // 최근 대화가 위로, 대화 없는 방은 만든 순서

// 방 사진: 1:1 = 상대 프로필, 봇 = 봇, 부서 = 건물, 안내 방 = 사람+, 단체 = 방 이름 첫 글자 (방마다 정해진 색)
function RoomAvatar({ room }) {
  if (room.type === 'direct') return <Avatar user={room.partner ?? { nickname: cleanName(room.name) }} size={40} />;
  if (room.type === 'bot') return <Avatar user={{ role: 'bot' }} size={40} />;
  if (room.type === 'department' || room.type === 'onboarding') {
    return (
      <span className="cw-av cw-av-dept" aria-hidden="true">
        <Icon name={room.type === 'onboarding' ? 'user-plus' : 'building'} size={20} />
      </span>
    );
  }
  return (
    <span className={`cw-av cw-av-group c${room.id % 6}`} aria-hidden="true">
      {cleanName(room.name).trim()[0] ?? '#'}
    </span>
  );
}

// 채팅방 목록 (채팅 팝업 첫 화면 — 드라이브 등 메신저 밖 화면의 오른쪽 아래). 방을 누르면 onSelect(방 id)
// 2026-12-21: 메신저 목록처럼 — 방 사진 · 이름 · 마지막 메시지 · 시간 · 안 읽은 수.
//   종류는 위쪽 칩(전체 · 부서 · 단체 · 1:1)으로 고르고, 전체에서는 작은 묶음 제목으로 나눔.
//   새 단체 채팅은 헤더 ＋ (adding) → 칩 아래 이름 칸
export default function RoomList({ onSelect, adding = false, onAddingChange = () => {} }) {
  const { token, user } = useAuth();
  const { counts, syncFromRooms } = useUnread();
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState('all');
  const [more, setMore] = useState({ dept: false, group: false }); // 접어 둔 "다른 부서" · "참여할 수 있는 단체 채팅"

  // 처음 열 때 방 목록 받기
  useEffect(() => {
    fetchRooms(token)
      .then((data) => {
        setRooms(data.rooms);
        syncFromRooms(data.rooms); // 안 읽은 개수도 최신으로
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [token, syncFromRooms]);

  // 다른 사람이 방을 만들거나 들어오고 나가면 목록을 바로 고친다
  useEffect(() => {
    const onCreated = (room) => {
      setRooms((prev) =>
        prev.some((r) => r.id === room.id)
          ? prev
          : [...prev, { ...room, joined: room.type === 'direct' || room.createdBy === user.id }],
      );
    };
    const onMembers = ({ roomId, change, user: who }) => {
      setRooms((prev) =>
        (change === 'leave' && who.id === user.id
          ? prev.filter((r) => !(r.id === roomId && r.type === 'direct')) // 내가 나간 1:1 방은 목록에서 사라짐
          : prev
        ).map((r) =>
          r.id !== roomId
            ? r
            : {
                ...r,
                memberCount: r.memberCount + (change === 'join' ? 1 : -1),
                joined: who.id === user.id ? change === 'join' : r.joined,
              },
        ),
      );
    };
    // 단체 채팅이 삭제됨 → 목록에서 뺀다
    const onDeleted = ({ roomId }) => setRooms((prev) => prev.filter((r) => r.id !== roomId));
    // 새 글 → 그 방의 미리보기 · 시간을 바꾸고 위로 (남의 글은 notify:message, 지금 연결된 방의 글은 message:new)
    const setLast = (roomId, m) => {
      if (!m || m.type === 'system') return;
      const last = { type: m.type, content: String(m.content ?? '').slice(0, 80), createdAt: m.createdAt, userId: m.user?.id ?? null, nickname: m.user?.nickname };
      setRooms((prev) => prev.map((r) => (r.id === roomId && !(lastAt(r) > last.createdAt) ? { ...r, lastMessage: last } : r)));
    };
    const onNotify = ({ roomId, message }) => setLast(roomId, message);
    const onNew = (message) => setLast(message.roomId, message);
    socket.on('room:created', onCreated);
    socket.on('room:deleted', onDeleted);
    socket.on('room:members', onMembers);
    socket.on('notify:message', onNotify);
    socket.on('message:new', onNew);
    return () => {
      socket.off('room:created', onCreated);
      socket.off('room:deleted', onDeleted);
      socket.off('room:members', onMembers);
      socket.off('notify:message', onNotify);
      socket.off('message:new', onNew);
    };
  }, [user.id]);

  // 봇 1:1 방 (12단계): 아직 없으면 "AI 봇" 줄을 누를 때 만들고 들어감
  const botRoom = rooms.find((r) => r.type === 'bot');
  const [openingBot, setOpeningBot] = useState(false);
  const openBotRoom = async () => {
    if (botRoom) return onSelect(botRoom.id);
    setOpeningBot(true);
    setError('');
    try {
      const { room } = await api('/bot/room', { method: 'POST', token });
      setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [{ ...room, joined: true, memberCount: 1 }, ...prev]));
      onSelect(room.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setOpeningBot(false);
    }
  };

  const onCreate = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    setError('');
    try {
      const { room } = await api('/rooms', { method: 'POST', body: { name }, token });
      setNewName('');
      onAddingChange(false);
      onSelect(room.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  };

  // 묶음 나누기 — 부서: 신규 입사자 안내 + 내 부서방 (+ 최종 관리자가 참여한 다른 부서방), 안 들어간 다른 부서방(최종 관리자만)은 접어 둠
  //   단체: 참여한 방, 참여하지 않은 방은 접어 둠
  const isMine = (r) => user.role !== 'owner' || r.department === user.department;
  const deptRooms = rooms.filter((r) => r.type === 'department');
  const groups = rooms.filter((r) => r.type === 'group');
  const sections = {
    dept: {
      rooms: [...rooms.filter((r) => r.type === 'onboarding'), ...deptRooms.filter((r) => isMine(r) || r.joined)].sort(byRecent),
      others: deptRooms.filter((r) => !isMine(r) && !r.joined),
      moreLabel: '다른 부서',
      empty: '아직 부서가 정해지지 않았어요.',
    },
    group: {
      rooms: groups.filter((r) => r.joined).sort(byRecent),
      others: groups.filter((r) => !r.joined),
      moreLabel: '참여할 수 있는 단체 채팅',
      empty: '오른쪽 위 ＋ 로 단체 채팅을 만들어 보세요.',
    },
    direct: {
      rooms: rooms.filter((r) => r.type === 'direct').sort(byRecent),
      others: [],
      empty: '조직도에서 사람을 눌러 1:1 대화를 시작해요.',
    },
  };
  const unreadOf = (list) => list.reduce((sum, r) => sum + (counts[r.id] ?? 0), 0);

  const row = (room) => {
    const unread = room.joined ? counts[room.id] ?? 0 : 0;
    const preview = previewOf(room, room.lastMessage, user.id);
    const hint =
      room.type === 'bot'
        ? '드라이브 문서에서 찾아 답해요'
        : !room.joined
          ? room.type === 'group'
            ? `${room.memberCount}명 · 눌러서 참여`
            : '열면 참여해요'
          : '아직 대화가 없어요';
    const name = room.type === 'direct' ? room.partner?.nickname ?? cleanName(room.name) : room.type === 'bot' ? botNameOf(user) : cleanName(room.name);
    return (
      <li key={room.id}>
        <button type="button" className={`cw-row ${unread ? 'unread' : ''}`} onClick={() => (room.type === 'bot' ? openBotRoom() : onSelect(room.id))} disabled={room.type === 'bot' && openingBot}>
          <RoomAvatar room={room} />
          <span className="cw-body">
            <span className="cw-line">
              <span className="cw-name">
                {name}
                {room.joined && (room.type === 'group' || room.type === 'department') && <span className="cw-count">{room.memberCount}</span>}
                {room.type === 'direct' && room.partner?.department && <span className="cw-sub">{room.partner.department}</span>}
              </span>
              <time className="cw-time">{timeLabel(room.lastMessage?.createdAt)}</time>
            </span>
            <span className="cw-line">
              <span className={`cw-preview ${preview ? '' : 'empty'}`}>{preview || hint}</span>
              {unread > 0 && <span className="cw-badge">{unread > 99 ? '99+' : unread}</span>}
            </span>
          </span>
        </button>
      </li>
    );
  };

  const sectionList = (key, withTitle) => {
    const s = sections[key];
    if (withTitle && s.rooms.length === 0 && s.others.length === 0) return null;
    return (
      <section key={key} className="cw-section" aria-label={TABS.find((t) => t.key === key).title}>
        {withTitle && <h3 className="cw-label">{TABS.find((t) => t.key === key).title}</h3>}
        <ul className="cw-list">
          {s.rooms.map(row)}
          {!withTitle && s.rooms.length === 0 && s.others.length === 0 && <li className="cw-empty">{s.empty}</li>}
          {s.others.length > 0 && (
            <li>
              <button type="button" className="cw-more" onClick={() => setMore((m) => ({ ...m, [key]: !m[key] }))} aria-expanded={more[key]}>
                {s.moreLabel} {s.others.length}
                <Icon name="chevron-down" size={12} className={more[key] ? 'open' : ''} />
              </button>
            </li>
          )}
          {more[key] && s.others.map(row)}
        </ul>
      </section>
    );
  };

  return (
    <div className="sidebar widget-rooms">
      <div className="cw-tabs" role="tablist" aria-label="채팅방 종류">
        {TABS.map((t) => {
          const dot = t.key !== 'all' && unreadOf(sections[t.key].rooms) > 0;
          return (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`cw-tab ${tab === t.key ? 'on' : ''}`} onClick={() => setTab(t.key)}>
              {t.label}
              {dot && <span className="cw-tab-dot" aria-label="안 읽은 메시지 있음" />}
            </button>
          );
        })}
      </div>

      {adding && (
        <form className="cw-create" onSubmit={onCreate}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                onAddingChange(false);
              }
            }}
            placeholder="새 단체 채팅 이름"
            maxLength={30}
            autoFocus
            aria-label="새 단체 채팅 이름"
          />
          <button type="submit" disabled={creating || !newName.trim()}>만들기</button>
        </form>
      )}
      {error && <p className="form-error sidebar-error">{error}</p>}

      {loading ? (
        <p className="muted sidebar-empty">불러오는 중…</p>
      ) : tab === 'all' ? (
        <>
          <ul className="cw-list cw-pinned">
            {row(botRoom ?? { id: 'bot', type: 'bot', name: botNameOf(user), joined: true })}
          </ul>
          {['dept', 'group', 'direct'].map((key) => sectionList(key, true))}
        </>
      ) : (
        sectionList(tab, false)
      )}
    </div>
  );
}
