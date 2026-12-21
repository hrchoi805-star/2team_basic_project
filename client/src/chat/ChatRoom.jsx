import { useCallback, useEffect, useMemo, useState } from 'react';
import { syncPending } from '../bot/botIndex.js';
import { useAuth } from '../auth/useAuth.js';
import { api } from '../lib/api.js';
import MessageList from '../components/messages/MessageList.jsx';
import ForwardDialog from './ForwardDialog.jsx';
import MessageReportDialog from './MessageReportDialog.jsx';
import MessageInput from '../components/messages/MessageInput.jsx';
import ReadersDialog from '../components/messages/ReadersDialog.jsx';
import Dialog from '../components/common/Dialog.jsx';
import PersonRow from '../components/users/PersonRow.jsx';
import ShareFileDialog from './ShareFileDialog.jsx';
import InviteDialog from './InviteDialog.jsx';
import BotPanel from './BotPanel.jsx';
import { useBotAssistant } from './useBotAssistant.js';
import { roomTitle } from './roomTitle.js';
import { useRoomMessages } from './useRoomMessages.js';
import { DRAG_FILE, DRAG_FOLDER, dragKindOf } from '../lib/drag.js';
import CardComposer from '../workspace/CardComposer.jsx';
import NoticeEditor from '../notices/NoticeEditor.jsx';
import BookingDialog from '../meetings/BookingDialog.jsx';
import ReportDialog from '../reports/ReportDialog.jsx';
import { SLASH_COMMANDS, buildCard } from '../workspace/cards.js';
import { useDemo } from '../workspace/demoData.js';
import { prepareCard } from '../workspace/approvalApi.js';
import Icon from '../components/common/Icon.jsx';
import ContextMenu from '../components/common/ContextMenu.jsx';
import Skeleton from '../components/common/Skeleton.jsx';
import { useUnread } from '../notifications/useUnread.js';
import { botNameOf } from '../../../shared/botName.js';

// 채팅 팝업 안의 대화 화면. 방이 바뀌면 부모가 key 를 바꿔 화면 상태를 처음부터 새로 만든다.
// 데이터(불러오기·실시간·읽음·보내기)는 useRoomMessages 가 맡고, 여기서는 그리기와 창·안내만.
// 입력 중 안내 문구: 1명 "가나님이", 2명 "가나님, 다라님이", 3명 이상 "가나님 외 2명이"
function typingText(names) {
  if (names.length === 1) return `${names[0]}님이 입력 중`;
  if (names.length === 2) return `${names[0]}님, ${names[1]}님이 입력 중`;
  return `${names[0]}님 외 ${names.length - 1}명이 입력 중`;
}

// onBack: 방 목록으로, onMinimize: 팝업 내리기
// hideHeader: 방 머리줄 없이 대화 · 입력칸만 (오른쪽 패널 안의 AI 봇 방처럼 바깥이 제목을 그릴 때, 2026-12-16)
// embedded (초안): 메인(메신저) 화면 가운데에 그릴 때 — ← · — 버튼 대신 headerExtra(정보·드라이브 패널 버튼)와 headerRight(오른쪽)를 둔다
//   헤더: 왼쪽 "방 이름 · 참여자 N명"(남는 폭을 다 씀) · 오른쪽에 패널 버튼 + 동그란 버튼.
//   (2026-12-14 포너: 방 이름을 눌러 참여자 목록을 펼치던 기능은 뺌 — 오른쪽 "참여자" 패널로 충분. 인원 수만 글자로 보여 주고, 1:1 대화에선 인원 수도 안 보임)
//   (예전 피그마 시안은 패널 버튼을 가운데에 뒀는데, 3등분이라 긴 방 이름이 일찍 잘리고 휴대폰에서 버튼이 겹쳐서 2026-12-08 오른쪽으로 모음)
// headerLead: 헤더 맨 왼쪽에 둘 것 (휴대폰에서 왼쪽 메뉴를 여는 ☰ — 메인 화면이 넘겨 줌, PC 에서는 CSS 로 숨김)
// sidePanel: 헤더 "아래" 오른쪽에 붙일 패널 (메인 화면의 최근 공유 · 참여자 · 드라이브, 2026-12-14).
//   예전엔 패널이 대화 전체(헤더 포함) 옆 칸이라 패널을 열고 닫을 때마다 헤더가 좁아졌다 넓어지며 버튼이 움직였음
//   → 헤더는 패널 위까지 가로로 꽉 차게 고정, 패널은 헤더 아래 메시지 칸 옆에만
export default function ChatRoom({ id, onBack, onMinimize, embedded = false, headerExtra = null, headerRight = null, headerLead = null, sidePanel = null, hideHeader = false }) {
  const { user, token } = useAuth();
  const { notify } = useUnread(); // 전달 완료 같은 안내는 앱 알림 줄(오른쪽 위)로
  const {
    room,
    members,
    messages,
    hasMore,
    newAfterId,
    readAtEntry,
    loadingOlder,
    error,
    connected,
    botTyping,
    typingNames,
    notifyTyping,
    unreadCountOf,
    readersOf: readersFor,
    send: sendMessage,
    resend,
    discard,
    askBot,
    shareFile,
    shareFolder,
    sendCard,
    react,
    remove,
    edit,
    loadOlder: fetchOlder,
    leave,
    removeRoom,
    invite,
  } = useRoomMessages(id, { onGone: onBack });
  const [showMembers, setShowMembers] = useState(false);
  const [menuAt, setMenuAt] = useState(null); // 헤더 ⋯ 메뉴 자리 (위젯 · 메인 화면 둘 다, 메인은 2026-12-14 부터)
  const closeMenu = useCallback(() => setMenuAt(null), []);
  const [readersOf, setReadersOf] = useState(null); // 읽음 확인 창을 연 메시지
  // 수정·삭제·반응·나가기 실패 안내 → 앱 알림 줄(오른쪽 위, 다른 알림과 같은 모양)로 (2026-12-16, 예전엔 입력칸 위 줄)
  const setNotice = useCallback((msg) => msg && notify({ content: msg, kind: 'error', ms: 4500 }), [notify]);
  const readers = useMemo(() => (readersOf ? readersFor(readersOf) : null), [readersOf, readersFor]);

  // 봇 1:1 방 (12단계): 나가기·참여자 없음. AI 키가 없으면 "찾은 문서만" 안내
  const isBotRoom = room?.type === 'bot';
  const botName = botNameOf(user); // 내가 지어 준 AI 비서 이름 (2026-12-21, 설정 › 내 정보)
  const title = room ? (isBotRoom ? botName : roomTitle(room)) : '';
  // 나가기: 단체 채팅, 1:1 대화, 최종 관리자가 들어가 본 다른 부서방 (내 부서방·봇 방은 서버도 거절함 → 버튼을 아예 안 보여 줌)
  const canLeave = room?.type === 'group' || room?.type === 'direct' || (room?.type === 'department' && user.role === 'owner' && room.department !== user.department);
  const isDirect = room?.type === 'direct';
  // 삭제는 단체 채팅을 만든 사람만 (서버도 같은 규칙으로 거절함)
  const canDelete = room?.type === 'group' && room.createdBy === user.id;
  // 초대: 단체 채팅의 참여자만 (서버도 같은 규칙). 참여 전에 들여다보는 중이면 버튼 없음
  const canInvite = room?.type === 'group' && members.some((m) => m.id === user.id);
  const [inviting, setInviting] = useState(false);

  // 챗봇 확장: 다른 방에서 🤖 를 켜면 봇에게 나만 보는 질문 (답은 아래 BotPanel, 방 사람들에게는 안 보임)
  const assistant = useBotAssistant(id);
  const [botMode, setBotMode] = useState(false);
  const [showBotPanel, setShowBotPanel] = useState(() => assistant.entries.length > 0);
  const botActive = isBotRoom || botMode;

  const [botStatus, setBotStatus] = useState(null);
  useEffect(() => {
    if (!botActive) return;
    let cancelled = false;
    syncPending(token); // 봇이 아직 못 읽은 문서가 있으면 내 브라우저가 읽어 보냄 (내가 편집 권한 있는 것만)
    api('/bot/status', { token })
      .then((s) => !cancelled && setBotStatus(s))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [botActive, token]);

  // 보내기: 봇 방 → 봇 질문(메시지로 남음) / 🤖 켜짐 → 나만 보는 질문 / 아니면 일반 메시지
  const onSend = (content, files = [], mentions = []) => {
    if (isBotRoom) return askBot(content, files);
    if (botMode) {
      setShowBotPanel(true);
      return assistant.ask(content, files);
    }
    return sendMessage(content, mentions);
  };

  // 멘션 (2026-12-21): 단체 · 부서 · 안내 방에서 나와 봇을 뺀 참여자. 1:1 · 봇 방 · 봇에게 묻는 중에는 없음
  const mentionPeople = useMemo(
    () => (botActive || isDirect ? [] : members.filter((m) => m.id !== user.id && m.role !== 'bot')),
    [botActive, isDirect, members, user.id],
  );

  const [forwarding, setForwarding] = useState(null); // 전달할 메시지
  const [reporting, setReporting] = useState(null); // 신고할 메시지 (2026-12-18)
  // 메시지 메뉴(수정·삭제·반응)가 쓰는 것들. 결과는 서버가 message:updated 로도 보내지만, 내 화면은 ack 로 바로 반영
  const messageCtx = useMemo(() => {
    const byId = new Map(members.map((m) => [m.id, m.nickname]));
    const tell = (result) => setNotice(result.ok ? '' : result.message);
    return {
      myId: user.id,
      avatarSize: 36, // 메인 화면도 36 (48 은 너무 커서, 2026-12-16). 휴대폰은 CSS 로 30
      nameOf: (userId) => byId.get(userId) ?? '나간 사람',
      onReact: async (message, emoji) => tell(await react(message, emoji)),
      onDelete: async (message) => tell(await remove(message)),
      onEdit: edit, // 결과는 수정칸이 보여 줌
      onShowReaders: setReadersOf,
      onForward: setForwarding, // 메시지 전달 (2026-12-16)
      onReport: setReporting, // 메시지 신고 (2026-12-18)
      onResend: resend, // 전송에 실패한 내 글
      onDiscard: discard,
      connected, // 끊긴 동안은 재전송을 눌러도 소용없어서 잠금
      botName, // 봇 말풍선 이름 · 첫 인사 (2026-12-21)
    };
  }, [members, user.id, react, remove, edit, setNotice, resend, discard, connected, botName]);

  // 파일 공유 (11단계): 드라이브 파일을 카드 메시지로
  const [sharing, setSharing] = useState(null); // null 또는 { mode: 'pick' | 'upload', files }

  // "/" 명령: 휴가·회의실·주간보고·공지 카드 만들기 창 (회의실·공지는 따로 만든 창)
  const demo = useDemo();
  const [composer, setComposer] = useState(null);
  const submitCard = async (input) => {
    const prepared = await prepareCard(token, user, composer, input); // 휴가: 먼저 결재 상신 → 카드에 문서번호
    if (!prepared.ok) return prepared;
    const result = await sendCard(buildCard(composer, prepared.values, user));
    if (result.ok) demo?.apply(composer, prepared.values, user);
    return result;
  };
  const [dropHint, setDropHint] = useState(null); // 끌고 들어온 것: 'drive' | 'files'

  // 끌어다 놓기: 드라이브 파일 → 바로 카드로 공유, 컴퓨터 파일 → 올릴 폴더를 고르는 창 (그 파일이 담긴 채로)
  const dropProps = {
    onDragOver: (e) => {
      const kind = dragKindOf(e);
      if (!kind) return;
      e.preventDefault();
      e.stopPropagation(); // 뒤의 드라이브 화면이 "이 폴더에 올리기"로 받지 않게
      e.dataTransfer.dropEffect = 'copy';
      if (dropHint !== kind) setDropHint(kind);
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setDropHint(null);
    },
    onDrop: async (e) => {
      const kind = dragKindOf(e);
      if (!kind) return;
      e.preventDefault();
      e.stopPropagation();
      setDropHint(null);
      if (kind === 'files') {
        const files = [...e.dataTransfer.files];
        if (files.length) setSharing({ mode: 'upload', files });
        return;
      }
      let data = null;
      try {
        data = JSON.parse(e.dataTransfer.getData(kind === 'folder' ? DRAG_FOLDER : DRAG_FILE));
      } catch {
        // 모양이 다르면 무시
      }
      if (kind === 'folder') {
        if (!Number.isInteger(data?.folderId)) return;
        const result = await shareFolder(data.folderId);
        if (!result.ok) setNotice(result.message);
        return;
      }
      if (!Number.isInteger(data?.fileId)) return;
      const result = await shareFile(data.fileId);
      if (!result.ok) setNotice(result.message);
    },
  };

  // 1. 실패해도 방 화면은 그대로 두고 짧게 안내 → 버튼을 다시 누르면 됨
  const loadOlder = async () => {
    const result = await fetchOlder();
    if (!result.ok) setNotice(`이전 대화를 불러오지 못했어요. 다시 눌러 주세요. (${result.message})`);
  };

  // 2. 나가기는 한 번 묻고 진행 (— 버튼 바로 옆이라 잘못 누르기 쉬움)
  const [confirmLeave, setConfirmLeave] = useState(false);
  const onLeave = async () => {
    setConfirmLeave(false);
    const result = await leave();
    if (result.ok) onBack();
    else setNotice(`나가지 못했어요. (${result.message})`);
  };

  // 3. 삭제도 한 번 묻고 진행. 지우면 모두의 대화가 사라지고 되돌릴 수 없음
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const onDelete = async () => {
    setDeleting(true);
    const result = await removeRoom();
    setDeleting(false);
    setConfirmDelete(false);
    if (result.ok) onBack();
    else setNotice(`삭제하지 못했어요. (${result.message})`);
  };

  if (error) {
    return (
      <div className="no-room">
        <button type="button" className="widget-icon-button no-room-close" onClick={onMinimize} aria-label="채팅 창 내리기">—</button>
        <p className="form-error">{error}</p>
        <button type="button" className="link-button" onClick={onBack}>← 채팅방 목록</button>
      </div>
    );
  }
  // 처음 여는 방: 말풍선 모양 자리 (한 번 연 방 · 마우스를 올려 미리 받은 방은 바로 그려져서 이 화면이 안 나옴)
  if (!room) return <div className="no-room chat-loading"><Skeleton variant="chat" count={6} /></div>;

  return (
    <div className="chat-room">
      {!hideHeader && (
        <header className={`room-header ${embedded ? 'room-header-main' : ''}`}>
          {!embedded && (
            // 보라 글자 ← 대신 오른쪽 내리기(—)와 같은 회색 아이콘 버튼 (2026-12-21)
            <button type="button" className="widget-icon-button widget-back" onClick={onBack} aria-label="채팅방 목록으로" title="채팅방 목록">
              <Icon name="chevron-left" size={22} />
            </button>
          )}
          {embedded && headerLead}
          {embedded ? (
            <div className="room-title">
              <h1>{title}</h1>
              {/* 인원 수는 단체·부서 채팅에서만 (1:1 은 둘이라 뻔하고, 봇 방은 나 혼자) — 누를 수 있는 버튼이 아니라 그냥 글자 */}
              {!isBotRoom && !isDirect && <span className="room-title-count">참여자 {members.length}명</span>}
            </div>
          ) : (
            <>
              {/* 위젯 (B안 · 2026-12-08): 방 이름 아래 "3명 · 가나님 입력 중", 나가기 · 삭제는 ⋯ 메뉴로 */}
              {isBotRoom ? (
                <div className="widget-room-title">
                  <h1>{title}</h1>
                  <span className="widget-room-sub">나만 보는 방</span>
                </div>
              ) : (
                <button type="button" className="widget-room-title" onClick={() => setShowMembers((v) => !v)} aria-expanded={showMembers} title="참여자 보기">
                  <h1>{title}</h1>
                  <span className={`widget-room-sub ${typingNames.length ? 'typing' : ''}`}>
                    {members.length}명{typingNames.length > 0 && ` · ${typingText(typingNames)}`}
                  </span>
                </button>
              )}
              {!isBotRoom && (
                <button
                  type="button"
                  className="widget-icon-button"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setMenuAt({ x: r.right, y: r.bottom + 4, aboveY: r.top - 4, alignRight: true });
                  }}
                  aria-label="채팅방 메뉴"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(menuAt)}
                  title="더 보기"
                >
                  <Icon name="more" size={20} />
                </button>
              )}
            </>
          )}
          {headerExtra}
          {embedded && (
            <div className="room-header-right">
              {/* 초대 · 나가기 · 삭제는 ⋯ 메뉴 안으로 (2026-12-14 포너: 헤더는 패널 버튼 셋 + ⋯ 로 깔끔하게).
                  메뉴에 넣을 게 하나도 없는 방(봇 방)은 ⋯ 도 안 그림. 초대는 단체 채팅 참여자만, 삭제는 만든 사람만 */}
              {(canInvite || canLeave || canDelete) && (
                <button
                  type="button"
                  className={`tt-circle-btn ${menuAt ? 'active' : ''}`}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setMenuAt({ x: r.right, y: r.bottom + 4, aboveY: r.top - 4, alignRight: true });
                  }}
                  aria-label="채팅방 메뉴"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(menuAt)}
                  title="더 보기"
                >
                  <Icon name="more" className="tt-drawn" />
                </button>
              )}
              {headerRight}
            </div>
          )}
          {!embedded && (
            <button type="button" className="widget-icon-button" onClick={onMinimize} aria-label="채팅 창 내리기" title="창 내리기">
              <Icon name="minus" size={20} />
            </button>
          )}
        </header>
      )}
      {menuAt && (
        <ContextMenu anchor={menuAt} onClose={closeMenu} label="채팅방 메뉴">
          {/* 참여자 펼치기는 위젯에서만 (메인 화면은 헤더의 "참여자" 패널 버튼) */}
          {!embedded && (
            <button type="button" role="menuitem" onClick={() => { closeMenu(); setShowMembers((v) => !v); }}>
              {showMembers ? '참여자 닫기' : `참여자 보기 (${members.length}명)`}
            </button>
          )}
          {canInvite && (
            <button type="button" role="menuitem" onClick={() => { closeMenu(); setInviting(true); }}>
              <Icon name="user-plus" size={18} /> 단체 채팅 초대
            </button>
          )}
          {canLeave && (
            <button type="button" role="menuitem" className="danger" onClick={() => { closeMenu(); setConfirmLeave(true); }}>
              <Icon name="sign-out" size={18} /> 채팅방 나가기
            </button>
          )}
          {canDelete && (
            <button type="button" role="menuitem" className="danger" onClick={() => { closeMenu(); setConfirmDelete(true); }}>
              <Icon name="trash" size={18} /> 단체 채팅 삭제
            </button>
          )}
        </ContextMenu>
      )}

      {/* 헤더 아래 = [메시지 칸 | 오른쪽 패널]. 끌어다 놓기(공유)는 메시지 칸에서만 받음 —
          패널(드라이브)에서 끌기 시작한 파일을 다시 패널 위에 놓았을 때 공유되지 않게 (2026-12-14) */}
      <div className="chat-body">
      <div className="chat-col" {...dropProps}>
      {dropHint && (
        <div className="chat-drop-overlay" aria-hidden="true">
          <span>
            {dropHint === 'drive'
              ? '여기에 놓으면 이 방에 공유해요'
              : dropHint === 'folder'
                ? '여기에 놓으면 폴더 카드로 공유해요'
                : '여기에 놓으면 올릴 폴더를 고른 뒤 공유해요'}
          </span>
        </div>
      )}
      {/* 참여자 목록: 항상 그려 두고 높이만 0 ↔ 내용 높이로 바꿔서 열고 닫을 때 부드럽게 미끄러지게
          위젯(작은 채팅 창)에서만 씀 — 메인 화면은 오른쪽 "참여자" 패널이 있어서 펼치는 목록이 없음 (2026-12-14) */}
      {!embedded && (
        <div className={`members-drawer ${showMembers ? 'open' : ''}`} inert={!showMembers}>
          <div className="members-drawer-inner">
            <section className="members person-list" aria-label="참여자">
              {members.map((m) => (
                <PersonRow key={m.id} user={m} size={32} />
              ))}
            </section>
          </div>
        </div>
      )}

      {!connected && <p className="conn-warning">연결이 끊겼어요. 다시 연결하는 중…</p>}

      <MessageList
        messages={messages}
        newAfterId={newAfterId}
        hasMore={hasMore}
        loadingOlder={loadingOlder}
        onLoadOlder={loadOlder}
        unreadCountOf={unreadCountOf}
        readAtEntry={readAtEntry}
        ctx={messageCtx}
      />
      {forwarding && (
        <ForwardDialog
          message={forwarding}
          currentRoomId={id}
          onClose={() => setForwarding(null)}
          onDone={(names) => notify({ content: names.length > 2 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}곳에 전달했어요` : `${names.join(', ')}에 전달했어요` })} // 알림 줄로 (오른쪽 위)
        />
      )}
      {reporting && (
        <MessageReportDialog
          message={reporting}
          roomId={id}
          onClose={() => setReporting(null)}
          onDone={() => notify({ content: '신고했어요. 관리자가 확인할게요' })}
        />
      )}
      {!isBotRoom && showBotPanel && (
        <BotPanel
          entries={assistant.entries}
          onClear={assistant.clear}
          onClose={() => {
            setShowBotPanel(false);
            setBotMode(false);
          }}
        />
      )}
      {botActive && botStatus && !botStatus.ai && (
        <p className="bot-status-note">
          {botStatus.usage?.exhausted
            ? '오늘 AI 사용량을 다 써서 AI 기능을 쉬어요. 문서 찾기만 돼요. (내일 오전 9시 이후 다시 켜져요)'
            : 'AI 가 아직 설정되지 않아 찾은 문서만 보여 줘요. (Workers AI 바인딩 또는 ANTHROPIC_API_KEY)'}
        </p>
      )}
      {botTyping && <p className="bot-typing" role="status">봇이 답을 만드는 중 <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span></p>}
      {/* 위젯은 헤더 부제에 "입력 중"을 보여 주므로 아래 줄은 메인 화면에서만 */}
      {/* "○○ 님이 입력 중" (2026-12-21 포너): 높이 0 인 자리(.typing-slot) 위에 겹쳐 띄움.
          예전엔 목록과 입력칸 사이에 한 줄로 끼어들어서, 뜰 때마다 목록 높이가 줄고 대화 전체가 위로 밀려 올라갔음 */}
      {embedded && (
        <div className="typing-slot">
          {typingNames.length > 0 && (
            <p className="user-typing" role="status" aria-live="polite">
              {typingText(typingNames)}
              <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>
            </p>
          )}
        </div>
      )}
      <MessageInput
        onSend={onSend}
        onTyping={botActive ? undefined : notifyTyping} // 봇 방·나만 보는 질문은 남에게 "입력 중"을 안 보냄
        disabled={!connected}
        onAttach={() => setSharing({ mode: 'pick', files: [] })}
        placeholder={
          isBotRoom
            ? embedded ? `${botName}에게 질문하기 (올리기 버튼으로 파일을 붙여 "드라이브에 저장해줘")` : `${botName}에게 질문하기`
            : botMode
              ? `${botName}에게 묻기 — 답은 나만 보여요`
              : embedded ? '메시지 입력 ( /기안명)' : '메시지 입력 ( / 명령)' // 위젯은 칸이 좁아 짧게
        }
        commands={botActive ? [] : SLASH_COMMANDS}
        onCommand={setComposer}
        botMode={botMode}
        // 🤖 (나만 보는 봇 질문) 버튼은 뺌 — 2026-12-16 팀 논의: 일반 채팅방 입력칸에서는 봇을 부르지 않음 (봇 들어가는 곳은 따로 정함)
        allowFiles={botActive}
        people={mentionPeople} // @ 로 부를 수 있는 사람 (2026-12-21)
      />
      </div>
      {sidePanel}
      </div>
      {/* /공지 · /회의실 · /주간보고 는 실제로 저장하고 이 방에 카드, /휴가 는 결재 상신 + 카드 */}
      {composer === 'notice' && room && <NoticeEditor rooms={[{ id, name: roomTitle(room) }]} defaultRoomId={id} onClose={() => setComposer(null)} />}
      {composer === 'meeting' && <BookingDialog chatRoomId={id} onClose={() => setComposer(null)} />}
      {composer === 'report' && <ReportDialog chatRoomId={id} onClose={() => setComposer(null)} />}
      {composer === 'vacation' && <CardComposer kind={composer} onSubmit={submitCard} onClose={() => setComposer(null)} />}
      {sharing && <ShareFileDialog initialMode={sharing.mode} initialFiles={sharing.files} onShare={shareFile} onClose={() => setSharing(null)} />}
      {readers && <ReadersDialog readers={readers} onClose={() => setReadersOf(null)} />}
      {inviting && (
        <InviteDialog roomName={room.name} memberIds={members.map((m) => m.id)} onInvite={invite} onClose={() => setInviting(false)} />
      )}
      {confirmLeave && (
        <Dialog title="채팅방 나가기" onClose={() => setConfirmLeave(false)}>
          <p>
            <strong>{room.name}</strong>에서 나갈까요?
            <br />
            <span className="muted">
              {isDirect
                ? '내 목록에서 사라지지만 대화 내용은 지워지지 않아요. 다시 대화를 시작하거나 상대가 메시지를 보내면 다시 보여요.'
                : '나가면 이 방의 새 메시지를 받지 않아요. 목록에서 다시 들어올 수 있어요.'}
            </span>
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirmLeave(false)}>취소</button>
            <button type="button" className="danger-fill" onClick={onLeave}>나가기</button>
          </div>
        </Dialog>
      )}
      {confirmDelete && (
        <Dialog title="채팅방 삭제" onClose={() => !deleting && setConfirmDelete(false)}>
          <p>
            <strong>{room.name}</strong>을(를) 삭제할까요?
            <br />
            <span className="muted">참여한 모든 사람의 대화가 함께 지워지고, 되돌릴 수 없어요.</span>
          </p>
          <div className="dialog-buttons">
            <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting}>취소</button>
            <button type="button" className="danger-fill" onClick={onDelete} disabled={deleting}>
              {deleting ? '삭제 중…' : '삭제'}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
