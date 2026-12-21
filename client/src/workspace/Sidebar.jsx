import { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth.js';
import { useUnread } from '../notifications/useUnread.js';
import Avatar from '../components/users/Avatar.jsx';
import Logo from '../components/common/Logo.jsx';
import Icon from '../components/common/Icon.jsx';
import GroupHead, { Collapse } from './GroupHead.jsx';
import DepartmentList from './DepartmentList.jsx';
import DirectList from './DirectList.jsx';
import { STATUSES, useDemo } from './demoData.js';
import { MENUS } from './menus.js';
import { hoverPrefetch } from '../lib/fetchCache.js';
import { prefetchPage } from './prefetchPages.js';
import { prefetchRoom } from '../chat/useRoomMessages.js';
import { useApprovalCounts } from './approvalApi.js';
import { cleanName } from '../chat/roomTitle.js';
import { useNotices } from '../notices/noticeStore.js';

// 메인 화면 왼쪽 사이드바 (240px): 이름 · [업무] 타일 · [채팅] 부서 · 단체 채팅(＋ 만들기) · 1:1 대화 · 내 프로필
// 2026-12-16 중간 발표 뒤 팀 논의: 업무와 채팅을 한눈에 구분 — 업무는 아이콘 타일(기능), 채팅은 방 목록(대화)
//   공지는 업무 타일로 옮기고, AI 봇은 메뉴에서 뺌 (입력칸 🤖 나만 보는 질문으로만 — "@봇" 으로 부르기도 뺌)
// (화면 이름 "단체 채팅" = 예전 "채널". 코드·API 에서는 방 종류 group)
// 오늘·캘린더·조직도·드라이브는 왼쪽 아이콘 줄에서. 전체 검색(시연)은 2026-12-04 점검 때 바로가기와 함께 뺐다
// "전체 공지" 채팅방은 업무 › 공지와 겹쳐서 DB 에서 지웠다 (0034, 2026-12-21. 그전엔 목록에서 숨기기만)
// 상태(근무중 …)는 화면만 (시연)
export default function Sidebar({ roomsApi, open, onClose }) {
  const { user, token } = useAuth();
  const { counts } = useUnread();
  const demo = useDemo();
  const navigate = useNavigate();
  const { rooms, loading, create } = roomsApi;
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const [showOthers, setShowOthers] = useState(false);
  const [showChannels, setShowChannels] = useState(true);

  const channels = rooms.filter((r) => r.type === 'group');
  const joined = channels.filter((r) => r.joined);
  const others = channels.filter((r) => !r.joined);

  const { unread: noticeCount } = useNotices(); // 내가 대상인데 안 읽은 공지 (실제)
  const approvalCounts = useApprovalCounts();
  const badge = { notice: noticeCount, approval: approvalCounts.todo }; // 안 읽은 공지 · 내 결재 대기 (실제, 서버)

  const onCreate = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setError('');
    try {
      const room = await create(name);
      setNewName('');
      setAdding(false);
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      setError(err.message);
    }
  };

  const link = ({ isActive }) => `tt-nav ${isActive ? 'active' : ''}`;
  const status = STATUSES.find((s) => s.id === demo.state.status) ?? STATUSES[0];

  return (
    <aside className={`tt-sidebar ${open ? 'open' : ''}`} onClick={(e) => e.target.closest('a,button.tt-nav') && onClose()}>
      <div className="tt-ws">
        <Logo size={30} icon={false} />
      </div>

      <nav className="tt-nav-scroll">
        {/* 업무: 기능 바로가기 타일 */}
        <section className="tt-zone tt-zone-work" aria-labelledby="tt-zone-work">
          <h2 className="tt-zone-head" id="tt-zone-work">
            <Icon name="file-text" size={16} />
            업무
          </h2>
          <div className="tt-work-grid">
            {MENUS.map((m) => (
              <NavLink key={m.key} to={`/w/${m.key}`} className={({ isActive }) => `tt-work-tile ${isActive ? 'active' : ''}`} {...hoverPrefetch(() => prefetchPage(token, m.key))}>
                <Icon name={m.icon} size={22} />
                <span>{m.label}</span>
                {badge[m.key] > 0 && (
                  <span className="tt-work-badge" aria-label={`새 항목 ${badge[m.key]}개`}>
                    {badge[m.key] > 99 ? '99+' : badge[m.key]}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        </section>

        {/* 채팅: 방 목록 */}
        <div className="tt-zone tt-zone-chat" role="group" aria-labelledby="tt-zone-chat">
          <h2 className="tt-zone-head" id="tt-zone-chat">
            <Icon name="chat" size={16} />
            채팅
          </h2>

          {/* 대화 칸 순서: 부서방 → 단체 채팅 → 1:1 대화 (회사에서 가장 자주 쓰는 내 부서를 맨 위로) */}
          <DepartmentList rooms={rooms} loading={loading} />

          <section>
            <GroupHead title="단체 채팅" count={`${joined.length}개`} open={showChannels} onToggle={() => setShowChannels((v) => !v)}>
              <button
                type="button"
                className="tt-icon-btn small"
                onClick={() => {
                  setAdding((v) => !v);
                  setShowChannels(true);
                }}
                title="단체 채팅 만들기"
                aria-label="단체 채팅 만들기"
                aria-expanded={adding}
              >
                ＋
              </button>
            </GroupHead>
            {adding && (
              <form className="tt-add" onSubmit={onCreate}>
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="새 단체 채팅 이름" maxLength={30} autoFocus aria-label="새 단체 채팅 이름" />
                <button type="submit" disabled={!newName.trim()}>만들기</button>
              </form>
            )}
            {error && <p className="form-error tt-side-error">{error}</p>}
            {loading && <p className="muted tt-side-note">불러오는 중…</p>}
            <Collapse open={showChannels}>
                {joined.map((r) => (
                  <NavLink key={r.id} to={`/rooms/${r.id}`} className={link} {...hoverPrefetch(() => prefetchRoom(token, r.id))}>
                    <span className="tt-room tt-room-group">
                      <span className="tt-room-mark" aria-hidden="true">#</span>
                      {cleanName(r.name)}
                    </span>
                    {counts[r.id] > 0 && <span className="badge-unread">{counts[r.id] > 99 ? '99+' : counts[r.id]}</span>}
                  </NavLink>
                ))}
                {others.length > 0 && (
                  <>
                    <button type="button" className="tt-nav tt-more" onClick={(e) => { e.stopPropagation(); setShowOthers((v) => !v); }} aria-expanded={showOthers}>
                      <span className="tt-more-label">
                        <span className={`tt-group-caret ${showOthers ? '' : 'closed'}`} aria-hidden="true">
                          <Icon name="chevron-down" size={12} />
                        </span>
                        참여할 수 있는 단체 채팅 {others.length}
                      </span>
                    </button>
                    {showOthers &&
                      others.map((r) => (
                        <NavLink key={r.id} to={`/rooms/${r.id}`} className={link}>
                          <span className="tt-room tt-room-group muted">
                            <span className="tt-room-mark" aria-hidden="true">#</span>
                            {cleanName(r.name)}
                          </span>
                          <span className="tt-nav-go">{r.memberCount}명</span>
                        </NavLink>
                      ))}
                  </>
                )}
            </Collapse>
          </section>

          <DirectList roomsApi={roomsApi} />
        </div>
      </nav>

      {/* 피그마 시안의 "Upgrade Plan" 자리: 내 프로필 · 상태 */}
      <div className="tt-me">
        <Link to="/settings/profile" title="내 정보 (설정)">
          <Avatar user={user} size={36} />
        </Link>
        <span className="tt-me-text">
          <strong>{user.nickname}</strong>
          <label className="tt-status" title="상태 (시연)">
            <span className="tt-dot" style={{ background: status.dot }} />
            <select value={status.id} onChange={(e) => demo.setState((s) => ({ ...s, status: e.target.value }))} aria-label="내 상태">
              {STATUSES.map((s) => (
                <option key={s.id}>{s.id}</option>
              ))}
            </select>
            {user.department && <small>· {user.department}</small>}
          </label>
        </span>
      </div>
    </aside>
  );
}
