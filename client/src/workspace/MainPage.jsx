import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import ChatRoom from '../chat/ChatRoom.jsx';
import { roomTitle } from '../chat/roomTitle.js';
import { useChatWidget } from '../chat/useChatWidget.js';
import Sidebar from './Sidebar.jsx';
import { MENUS } from './menus.js';
import { useApprovalAlerts } from './approvalApi.js';
import Home from './Home.jsx';
import DrivePanel from './DrivePanel.jsx';
import RoomInfo, { RecentShared } from './RoomInfo.jsx';
import { CalendarPage } from './FeaturePages.jsx';
import DocumentPage from '../documents/DocumentPage.jsx';
import ReportPage from '../reports/ReportPage.jsx';
import MeetingPage from '../meetings/MeetingPage.jsx';
import NoticePage from '../notices/NoticePage.jsx';
import ApprovalPage from './ApprovalPage.jsx';
import OrgPage from './OrgPage.jsx';
import { useRooms } from './useRooms.js';
import { useAuth } from '../auth/useAuth.js';
import { botNameOf } from '../../../shared/botName.js';
import { sideViewing } from '../notifications/sideViewing.js';
import { useUnread } from '../notifications/useUnread.js';
import Icon from '../components/common/Icon.jsx';
import './workspace.css';

// 메인 페이지 = 메신저 (초안, TeamTalk 시안 구조): 왼쪽 메뉴 · 가운데 (오늘 / 채널 대화 / 업무 메뉴) · 오른쪽 패널
//   /            오늘 (홈 대시보드)
//   /rooms/:id   채널 대화 + 오른쪽 정보·📁 드라이브 패널
//   /w/:menu     업무 메뉴 (시연)
// 폴더 관리·편집기는 /drive 페이지 (거기서는 채팅이 오른쪽 아래 💬)
// 휴대폰 화면인지 (workspace.css 의 @media (max-width: 860px) 와 같은 기준)
const isNarrow = () => window.matchMedia('(max-width: 860px)').matches;

const PAGES = { notice: NoticePage, approval: ApprovalPage, meeting: MeetingPage, calendar: CalendarPage, report: ReportPage, request: DocumentPage, org: OrgPage };

const PANEL_LABELS = { shared: '최근 공유', info: '참여자', drive: '드라이브', bot: 'AI 봇' }; // bot 은 화면에서 내 AI 비서 이름으로 바꿈 (labels)
// 대화 헤더 오른쪽 패널 버튼 순서 · 아이콘 (2026-12-14). 내부 이름 info = 참여자 (2026-12-09 "정보" → "참여자")
const PANEL_W_KEY = 'tt.panelWidth';
const PANEL_BUTTONS = [
  { key: 'shared', icon: 'clock' },
  { key: 'info', icon: 'users' },
  { key: 'drive', icon: 'folder' },
  { key: 'bot', icon: 'cpu-bot' }, // AI 봇 (나만 보는 대화, 2026-12-16) — 오른쪽 아래 🤖 물풍선과 같은 패널
];

export default function MainPage() {
  const { roomId: roomParam, menu } = useParams();
  const roomId = roomParam ? Number(roomParam) : null;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const labels = { ...PANEL_LABELS, bot: botNameOf(user) }; // 내가 지어 준 AI 비서 이름 (2026-12-21)
  const roomsApi = useRooms();
  const { setInlineRoomId } = useChatWidget();
  // 대화 오른쪽 패널: 'shared'(최근 공유) | 'info'(참여자) | 'drive' | null(닫힘).
  // 2026-12-14: 패널 안의 탭 줄을 없애고 대화 헤더 오른쪽 버튼 셋(최근 공유 · 참여자 · 드라이브)으로만 고름 — 같은 버튼을 다시 누르면 닫힘.
  // 처음엔 최근 공유 탭(공유된 파일·폴더·카드 타임라인) — 2026-12-08 드라이브 → 정보 → 최근 공유로 (공유된 자료가 정보 탭에서 이 탭으로 옮겨 옴).
  // 방을 옮겨도 마지막에 고른 탭이 유지되고, 메인 화면에 새로 들어오면 다시 정보 탭부터.
  // 단, 좁은 화면(휴대폰)에서는 패널이 아래에서 올라와 대화를 60% 가리는 시트라서 처음엔 닫아 두고
  // 다른 방으로 옮길 때도 닫는다 (필요하면 헤더의 패널 버튼으로 연다) — 2026-12-08
  const [panel, setPanel] = useState(() => (isNarrow() ? null : 'shared'));
  // 마지막으로 본 방 번호. effect 대신 그리는 중에 바로 맞춰서, 방을 옮길 때 시트가 한 번 번쩍 보이지 않게
  const [panelRoom, setPanelRoom] = useState(roomId);
  if (panelRoom !== roomId) {
    setPanelRoom(roomId);
    if (isNarrow()) setPanel(null);
  }
  const [panelEnter, setPanelEnter] = useState(false); // 패널을 버튼으로 막 열었을 때만 true (등장 효과용)
  const [navOpen, setNavOpen] = useState(false); // 휴대폰: 왼쪽 메뉴 열림
  const { notify } = useUnread(); // 안내 알림은 앱 알림 줄(오른쪽 위, 하나씩)로 (2026-12-16)

  // 가운데에 떠 있는 방 → 알림·안 읽은 수 계산에서 "보고 있는 방"
  useEffect(() => {
    setInlineRoomId(roomId);
    if (roomId) roomsApi.markJoined(roomId);
    return () => setInlineRoomId(null);
  }, [roomId, setInlineRoomId, roomsApi.markJoined]); // eslint-disable-line react-hooks/exhaustive-deps

  // /chat = 아이콘 줄 "채팅" 버튼: 내 팀 채팅방(부서방 → 없으면 참여한 채널 → 없으면 홈)으로.
  // 같은 메인 화면 안에서 넘어가야 사이드바가 다른 버튼처럼 왼쪽에서 밀려 나온다 (따로 화면을 거치면 새로 그려져서 안 움직임)
  const isTeamChat = pathname === '/chat';
  useEffect(() => {
    if (!isTeamChat || roomsApi.loading) return;
    // 부서가 아직 없는 신규 입사자는 '신규 입사자 안내' 방으로 (2026-12-18)
    // 최종 관리자는 모든 부서방이 목록에 있어서 "내 부서" 방을 골라야 한다 (2026-12-18)
    const team =
      roomsApi.rooms.find((r) => r.type === 'department' && user.department && r.department === user.department) ??
      // 최종 관리자가 아니면 보이는 부서방은 내 부서방 하나뿐 (화면의 내 부서 값이 잠깐 늦어도 그 방으로)
      (user.role !== 'owner' ? roomsApi.rooms.find((r) => r.type === 'department') : null) ??
      roomsApi.rooms.find((r) => r.type === 'onboarding') ??
      roomsApi.rooms.find((r) => r.type === 'group' && r.joined);
    navigate(team ? `/rooms/${team.id}` : '/', { replace: true });
  }, [isTeamChat, roomsApi.loading, roomsApi.rooms, navigate, user.department, user.role]);

  const toast = useCallback((text) => notify({ content: text, ms: 3200 }), [notify]);
  useApprovalAlerts(toast); // 결재 차례 · 내 기안 결과 알림 (어느 화면에 있든)

  // 업무 카드를 "알릴 채널" 목록. 봇 방과 1:1 방은 뺀다 (공지 등이 개인 대화로 잘못 가지 않게)
  const joinedChannels = roomsApi.rooms.filter((r) => r.joined && r.type !== 'bot' && r.type !== 'direct');
  const room = roomsApi.rooms.find((r) => r.id === roomId);
  const isBot = room?.type === 'bot';
  const Page = menu ? PAGES[menu] : null;
  const menuLabel = MENUS.find((m) => m.key === menu)?.label ?? { notice: '공지', calendar: '캘린더', org: '조직도' }[menu];

  // AI 봇 (2026-12-16): 채팅방 오른쪽 아래 🤖 → 오른쪽 패널에 내 봇 방(나만 보는 방)을 열어 대화. 봇 방이 없으면 이때 만든다
  const botRoom = roomsApi.rooms.find((r) => r.type === 'bot');
  // 오른쪽 패널 너비: 경계를 끌어서 바꿈 (280px ~ 화면의 절반쯤), 두 번 누르면 처음 너비. 이 브라우저에 저장
  const [panelW, setPanelW] = useState(() => {
    try {
      return Number(localStorage.getItem(PANEL_W_KEY)) || null;
    } catch {
      return null;
    }
  });
  const startResize = (e) => {
    const aside = e.currentTarget.parentElement;
    const startX = e.clientX;
    const startW = aside.getBoundingClientRect().width;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('dragging');
    document.body.style.userSelect = 'none';
    let w = startW;
    const move = (ev) => {
      w = Math.round(Math.min(Math.max(startW + (startX - ev.clientX), 280), Math.max(320, Math.min(760, window.innerWidth - 700))));
      setPanelW(w);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.classList.remove('dragging');
      document.body.style.userSelect = '';
      try {
        localStorage.setItem(PANEL_W_KEY, String(w));
      } catch {
        // 저장 못 해도 이번 화면에서는 그 너비로
      }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  };
  const resetResize = () => {
    setPanelW(null);
    try {
      localStorage.removeItem(PANEL_W_KEY);
    } catch {
      // 무시
    }
  };
  const botPanelId = roomId && panel === 'bot' ? botRoom?.id : null;
  useEffect(() => {
    if (!botPanelId) return;
    sideViewing.add(botPanelId); // 패널에서 보고 있는 동안 봇 답 알림 띠를 안 띄움
    return () => sideViewing.delete(botPanelId);
  }, [botPanelId]);
  // 패널 닫기: 미끄러져 나가는 효과가 끝난 뒤에 지운다 (onAnimationEnd). "움직임 줄이기" 설정이면 바로 (2026-12-16)
  const [panelClosing, setPanelClosing] = useState(false);
  const [leaving, setLeaving] = useState(null); // 다른 패널로 바꿀 때 아래로 내려가며 사라지는 이전 패널
  const closePanel = () => {
    if (!panel) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setPanel(null);
    setPanelClosing(true);
  };
  // 패널 열기 · 바꾸기: 새 패널은 미끄러져 들어와 위를 덮고(enter), 열려 있던 패널은 아래로 내려가며 사라짐(leaving) (2026-12-16)
  const switchTo = (key) => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; // 움직임 줄이기면 겹치지 않고 바로 바꿈
    if (panel && panel !== key && !panelClosing && !still) setLeaving(panel);
    setPanelClosing(false);
    setPanelEnter(true);
    setPanel(key);
  };
  const openBotPanel = async () => {
    try {
      if (!botRoom) await roomsApi.openBot();
      switchTo('bot');
    } catch (err) {
      toast(err.message);
    }
  };

  let center;
  if (roomId) {
    // 오른쪽 패널 켜고 끄기 버튼 셋 (2026-12-14 포너: 패널 안 탭 줄 대신 여기서 고름).
    // 누르면 그 내용으로 패널이 열리고, 이미 그 내용이 열려 있으면 닫힘. 열린 버튼은 색이 칠해짐 (aria-pressed).
    // 봇 방은 패널이 없어서 버튼도 없음. 초대 · 나가기 · 삭제는 바로 뒤 ⋯ 메뉴 안 (ChatRoom)
    // (시연용 "알림 센터" 🔔 버튼은 뺌 — 알림은 홈 화면, 채팅 알림은 왼쪽 채팅 목록에서 봄)
    const toggle = (key) => {
      if (key === 'bot' && panel !== 'bot') return openBotPanel(); // 봇 방이 없으면 만들고 열기
      if (panel === key) return closePanel();
      switchTo(key);
    };
    // 오른쪽 패널 — 대화 헤더 "아래"에 붙도록 ChatRoom 에 넘김 (2026-12-14: 열고 닫을 때 헤더 버튼이 안 움직이게).
    // ChatRoom 은 방마다 새로 그려져서(key=roomId) 패널도 새로 생기는데, 방을 옮길 때마다 미끄러지는 효과가 반복되지 않게
    // 버튼으로 열었을 때만 enter 클래스를 붙이고 효과가 끝나면 뗀다
    // 패널 하나 그리기 (k = 어떤 패널). 바꿀 때는 이전 패널(leaving)과 새 패널을 잠깐 같이 그린다 — 같은 key 라 이전 패널 내용은 다시 안 받음
    const renderPanel = (k) => {
      const isLeaving = k === leaving && k !== panel;
      const cls = isLeaving ? 'leaving' : `${panelEnter ? 'enter' : ''} ${panelClosing ? 'closing' : ''}`;
      return (
        <aside
          key={k}
          className={`tt-panel ${k === 'bot' ? 'tt-panel-bot' : ''} ${cls}`}
          aria-label={labels[k]}
          aria-hidden={isLeaving || undefined}
          inert={isLeaving || undefined}
          style={panelW ? { '--panel-w': `${panelW}px` } : undefined}
          onAnimationEnd={(e) => {
            if (e.target !== e.currentTarget) return; // 안쪽 요소의 효과는 무시
            if (isLeaving) return setLeaving(null);
            if (panelClosing) {
              setPanelClosing(false);
              setPanel(null);
            } else setPanelEnter(false);
          }}
        >
          {!isLeaving && <div className="tt-panel-resize" onPointerDown={startResize} onDoubleClick={resetResize} role="separator" aria-orientation="vertical" aria-label="패널 너비 조절 (끌기 · 두 번 누르면 처음 크기)" title="끌어서 너비 조절 · 두 번 누르면 처음 크기" />}
          {/* 탭 줄 대신 지금 보고 있는 패널 이름만 (2026-12-14) — 고르기는 대화 헤더의 버튼으로 */}
          <header>
            <h2 className="tt-panel-title">
              {labels[k]}
              {k === 'bot' && <small className="tt-panel-sub">나만 보는 대화</small>}
            </h2>
            <button type="button" className="tt-icon-btn" onClick={closePanel} aria-label="패널 닫기"><Icon name="close" size={20} /></button>
          </header>
          {k === 'bot' ? (
            botRoom ? <ChatRoom key={`bot-${botRoom.id}`} id={botRoom.id} hideHeader onBack={closePanel} onMinimize={closePanel} /> : <p className="muted tt-side-note">봇 방을 여는 중…</p>
          ) : k === 'drive' ? (
            <DrivePanel roomId={roomId} roomName={room ? roomTitle(room) : ''} />
          ) : k === 'shared' ? (
            <RecentShared roomId={roomId} />
          ) : (
            <RoomInfo roomId={roomId} />
          )}
        </aside>
      );
    };
    const side = !isBot && (panel || leaving) && <>{[leaving, panel].filter((k, i, all) => k && all.indexOf(k) === i).map(renderPanel)}</>;
    const extra = (
      <div className="tt-room-tools">
        {!isBot &&
          PANEL_BUTTONS.map(({ key, icon }) => (
            <button key={key} type="button" className={panel === key ? 'active' : ''} onClick={() => toggle(key)} aria-pressed={panel === key} title={labels[key]} aria-label={labels[key]}>
              <Icon name={icon} className="tt-drawn" />
            </button>
          ))}
      </div>
    );
    center = (
      // 오른쪽 패널(참여자 · 최근 공유 · 드라이브 · AI 봇)이 열려 있을 때 대화 쪽 아무 데나 누르면 닫힘 (2026-12-16)
      // 패널 안 · 머리줄 버튼 · 물풍선 · 너비 조절 손잡이 · 입력칸은 빼고. 드라이브에서 끌어다 놓기는 누르기가 아니라 그대로 됨
      <div
        className="tt-chat"
        onPointerDown={(e) => {
          if (!panel || e.button > 0) return; // 오른쪽 클릭(메시지 메뉴)은 그대로
          // 메시지 메뉴 · 전달 창 · 프로필 카드처럼 body 에 따로 그린 창(portal) 안을 누른 것도 React 에선 여기로 올라옴 → 실제로 대화 영역 안을 누른 것만
          if (!e.currentTarget.contains(e.target)) return;
          // 입력칸(.msg-input)도 뺌 — 오른쪽 AI 봇 대화를 보면서 가운데 방에 글을 쓸 수 있게 (2026-12-16)
          if (e.target.closest('.tt-panel, .room-header, .tt-bubbles, .tt-panel-resize, .msg-input')) return;
          closePanel();
        }}
      >
        {/* 휴대폰: 위쪽 "☰ 방 이름" 줄을 따로 두지 않고 대화 헤더 맨 왼쪽에 ☰ 를 넣어 한 줄로 (방 이름이 두 번 보이던 것) */}
        <ChatRoom
          key={roomId}
          id={roomId}
          embedded
          headerExtra={extra}
          sidePanel={side || null}
          headerLead={
            <button type="button" className="tt-head-menu" onClick={() => setNavOpen(true)} aria-label="메뉴 열기">
              <Icon name="list" size={22} />
            </button>
          }
          onBack={() => navigate('/')}
          onMinimize={() => navigate('/')}
        />
        {/* 물풍선: 패널이 닫혀 있을 때 대화 오른쪽 아래에 떠 있다 → 누르면 그 패널이 옆에 붙어 열림 (메시지를 가리지 않음)
            🤖 AI 봇 (2026-12-16: 봇은 여기서만 — "@봇" · 입력칸 🤖 는 뺌) / 📁 드라이브 */}
        {!isBot && !panel && (
          <div className="tt-bubbles">
            <button type="button" className="tt-bubble tt-bubble-bot" onClick={openBotPanel} title={`${labels.bot}에게 묻기 — 나만 보는 대화`} aria-label={`${labels.bot}에게 묻기`}>
              <Icon name="cpu-bot" size={28} />
            </button>
            <button type="button" className="tt-bubble" onClick={() => switchTo('drive')} title="드라이브 열기 — 파일·폴더를 끌어다 공유" aria-label="드라이브 열기">
              <Icon name="folder" size={26} className="tt-drawn" />
            </button>
          </div>
        )}
      </div>
    );
  } else if (isTeamChat) {
    center = <p className="tt-page muted">팀 채팅방을 여는 중…</p>;
  } else if (Page) {
    center = <Page rooms={joinedChannels} roomsApi={roomsApi} toast={toast} />;
  } else if (menu) {
    center = <p className="tt-page muted">없는 메뉴예요.</p>;
  } else {
    center = <Home rooms={roomsApi.rooms} onFavorite={roomsApi.setFavorite} />;
  }

  return (
    // 사이드바는 홈(오늘)에서만 숨김. /chat(내 팀 방 찾는 중)은 숨기지 않음 (2026-12-21 포너):
    //   숨겨 두면 방을 찾는 동안 "홈" 상태로 그려졌다가 방으로 넘어가면서, 새로고침 · 드라이브 → 채팅에서도 사이드바가 미끄러져 나왔음.
    //   홈 → 채팅 버튼은 홈에서 이미 숨겨져 있던 게 /chat 에서 펼쳐지므로 밀려 나오는 효과는 그대로
    <div className={`tt-app ${roomId ? 'in-room' : ''} ${!roomId && !menu && !isTeamChat ? 'side-hidden' : ''}`}>
      <button type="button" className="tt-nav-toggle" onClick={() => setNavOpen(true)} aria-label="메뉴 열기">
        <Icon name="list" size={20} /> {room ? roomTitle(room) : (menuLabel ?? '오늘')}
      </button>
      {navOpen && <div className="tt-scrim" onClick={() => setNavOpen(false)} />}
      <Sidebar roomsApi={roomsApi} open={navOpen} onClose={() => setNavOpen(false)} />
      <main className="tt-main">{center}</main>
    </div>
  );
}
