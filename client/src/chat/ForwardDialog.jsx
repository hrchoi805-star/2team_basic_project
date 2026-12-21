import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { fetchRooms } from '../lib/roomsFetch.js';
import { emitAck } from '../lib/socket.js';
import Dialog from '../components/common/Dialog.jsx';
import Icon from '../components/common/Icon.jsx';
import { cleanName } from './roomTitle.js';

// 메시지 전달 창 (2026-12-16): 글 · 파일 · 폴더 · 업무 카드 · AI 답을 내가 참여한 다른 방(부서 · 단체 · 1:1)으로. 여러 방을 한 번에
// 방이 많아도 찾기 쉽게: 이름 찾기 + 종류 탭(전체 · 부서 · 단체 · 1:1) + 묶음별 목록(높이 고정, 스크롤) + 고른 방은 위에 칩으로 (찾기를 바꿔도 남음)
// 봇 방 · 지금 방은 뺀다 ("전체 공지" 방은 0034 에서 DB 삭제). 보내기는 방마다 소켓 message:forward (서버가 다시 확인)
const GROUPS = [
  { type: 'department', label: '부서', mark: 'building' },
  { type: 'group', label: '단체 채팅', tab: '단체', mark: '#' },
  { type: 'direct', label: '1:1 대화', tab: '1:1', mark: 'user' },
];
const nameOf = (r) => cleanName(r.name);

function previewOf(m) {
  if (m.type === 'text' || m.type === 'bot') return { icon: m.type === 'bot' ? 'cpu-bot' : null, text: m.content };
  if (m.type === 'file') return { icon: 'file', text: '파일 카드' };
  if (m.type === 'folder') return { icon: 'folder', text: '폴더 카드' };
  return { icon: 'clipboard', text: m.content || '업무 카드' };
}

function Mark({ mark }) {
  return <span className="fw-mark" aria-hidden="true">{mark === '#' ? '#' : <Icon name={mark} size={16} />}</span>;
}

export default function ForwardDialog({ message, currentRoomId, onClose, onDone }) {
  const { token } = useAuth();
  const [rooms, setRooms] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [tab, setTab] = useState('all');
  const [picked, setPicked] = useState(() => new Map()); // id → room (고른 순서)
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchRooms(token)
      .then((d) => !cancelled && setRooms(d.rooms))
      .catch((e) => !cancelled && setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const candidates = useMemo(
    () => (rooms ?? []).filter((r) => GROUPS.some((g) => g.type === r.type) && r.joined !== false && r.id !== currentRoomId),
    [rooms, currentRoomId],
  );
  const word = keyword.trim().toLowerCase();
  const matches = (r) => !word || `${nameOf(r)} ${r.partner?.department ?? ''}`.toLowerCase().includes(word);
  const sections = GROUPS.filter((g) => tab === 'all' || tab === g.type)
    .map((g) => ({ ...g, rooms: candidates.filter((r) => r.type === g.type && matches(r)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'ko')) }))
    .filter((g) => g.rooms.length > 0);

  const toggle = (r) =>
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(r.id)) next.delete(r.id);
      else next.set(r.id, r);
      return next;
    });

  const submit = async (e) => {
    e.preventDefault();
    if (!picked.size || sending) return;
    setSending(true);
    setError('');
    const results = await Promise.all([...picked.keys()].map((roomId) => emitAck('message:forward', { messageId: message.id, roomId })));
    setSending(false);
    const failed = results.find((r) => !r.ok);
    if (failed) return setError(failed.message ?? '전달하지 못했어요.');
    onDone?.([...picked.values()].map((r) => (r.type === 'group' ? `#${nameOf(r)}` : nameOf(r))));
    onClose();
  };

  const preview = previewOf(message);
  const markOf = (r) => GROUPS.find((g) => g.type === r.type).mark;

  return (
    <Dialog title="전달하기" className="fw-dialog" onClose={() => !sending && onClose()}>
      <form className="fw" onSubmit={submit}>
        <div className="fw-preview">
          {preview.icon && <Icon name={preview.icon} size={16} />}
          <span>{preview.text}</span>
        </div>

        <label className="fw-search">
          <Icon name="search" size={16} />
          <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="채팅방 · 이름으로 찾기" aria-label="전달할 채팅방 찾기" autoFocus />
        </label>

        <div className="fw-tabs" role="tablist" aria-label="채팅방 종류">
          {[{ type: 'all', tab: '전체' }, ...GROUPS].map((g) => (
            <button key={g.type} type="button" role="tab" aria-selected={tab === g.type} className={tab === g.type ? 'on' : ''} onClick={() => setTab(g.type)}>
              {g.tab ?? g.label}
            </button>
          ))}
        </div>

        {picked.size > 0 && (
          <div className="fw-chips" aria-label="고른 채팅방">
            {[...picked.values()].map((r) => (
              <button key={r.id} type="button" className="fw-chip" onClick={() => toggle(r)} aria-label={`${nameOf(r)} 빼기`}>
                {r.type === 'group' ? '#' : ''}
                {nameOf(r)}
                <Icon name="close" size={12} />
              </button>
            ))}
          </div>
        )}

        <div className="fw-list" role="group" aria-label="전달할 채팅방">
          {rooms === null && !loadError && <p className="fw-empty">불러오는 중…</p>}
          {loadError && <p className="form-error fw-empty">{loadError}</p>}
          {rooms !== null && sections.length === 0 && <p className="fw-empty">{candidates.length === 0 ? '전달할 수 있는 다른 채팅방이 없어요.' : '찾는 채팅방이 없어요.'}</p>}
          {sections.map((g) => (
            <section key={g.type}>
              {tab === 'all' && <h3 className="fw-head">{g.label}</h3>}
              {g.rooms.map((r) => {
                const on = picked.has(r.id);
                return (
                  <button key={r.id} type="button" className={`fw-row ${on ? 'on' : ''}`} onClick={() => toggle(r)} aria-pressed={on}>
                    <Mark mark={markOf(r)} />
                    <span className="fw-name">{nameOf(r)}</span>
                    {r.partner?.department && <small>{r.partner.department}</small>}
                    <span className="fw-check" aria-hidden="true">{on && <Icon name="check" size={14} />}</span>
                  </button>
                );
              })}
            </section>
          ))}
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="fw-buttons">
          <button type="button" className="fw-cancel" onClick={onClose} disabled={sending}>취소</button>
          <button type="submit" className="fw-send" disabled={!picked.size || sending}>
            {sending ? '전달하는 중…' : picked.size ? `${picked.size}곳에 전달` : '전달'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
