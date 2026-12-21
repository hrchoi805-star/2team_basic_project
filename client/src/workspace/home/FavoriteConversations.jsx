import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/common/Icon.jsx';
import Dialog from '../../components/common/Dialog.jsx';
import { roomTitle } from '../../chat/roomTitle.js';
import { TYPE_LABEL } from './homeData.js';

// 홈 오른쪽 "즐겨찾기 대화" (2026-12-21 홈 개편)
//   사람마다 서버에 저장 (room_favorites · PUT /api/rooms/:id/favorite) → 새로고침 · 다시 로그인해도 그대로
//   ★ 누르면 바로 빠짐, "+ 추가" 는 내가 참여 중인 대화방 고르는 창
//   AI 비서(봇) 방은 즐겨찾기 안 됨 (서버도 막음, 2026-12-21) — 고르는 창 · 목록 둘 다에서 뺌
//   왼쪽 아이콘 줄의 업무 즐겨찾기(railFavorites.js)와는 따로
const canFavorite = (r) => r.joined && r.type !== 'bot';
const byAdded = (a, b) => String(a.favoritedAt ?? '').localeCompare(String(b.favoritedAt ?? '')) || a.id - b.id;

export default function FavoriteConversations({ rooms, counts, onFavorite }) {
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const favs = rooms.filter((r) => canFavorite(r) && r.favorite).sort(byAdded);

  const toggle = async (room, on) => {
    setError('');
    try {
      await onFavorite(room.id, on);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <section className="hr-section" aria-labelledby="hr-fav-title">
      <div className="hr-head">
        <h2 id="hr-fav-title" className="hr-title">
          즐겨찾기 대화
        </h2>
        <button type="button" className="hr-add" onClick={() => setPicking(true)} aria-label="즐겨찾기 대화 추가">
          + 추가
        </button>
      </div>
      {favs.length === 0 ? (
        <p className="hr-empty">즐겨찾기한 대화가 없어요. "+ 추가"를 눌러 자주 쓰는 대화방을 넣어 보세요.</p>
      ) : (
        <ul className="hr-list">
          {favs.map((r) => (
            <li key={r.id} className="hr-row hr-fav">
              <button type="button" className="hr-fav-star" onClick={() => toggle(r, false)} aria-label={`${roomTitle(r)} 즐겨찾기 해제`} title="즐겨찾기 해제">
                <Icon name="star" size={18} />
              </button>
              <span className={`hr-type ${r.type === 'direct' ? '' : 'room'}`}>{TYPE_LABEL[r.type] ?? '대화'}</span>
              <Link to={`/rooms/${r.id}`} className="hr-name hr-fav-link">
                {roomTitle(r)}
              </Link>
              {counts[r.id] > 0 && (
                <span className="hr-count" aria-label={`안 읽은 메시지 ${counts[r.id]}개`}>
                  {counts[r.id] > 99 ? '99+' : counts[r.id]}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {picking && <FavoritePicker rooms={rooms} onPick={(r) => toggle(r, true)} onClose={() => setPicking(false)} />}
    </section>
  );
}

// 즐겨찾기에 넣을 대화방 고르기: 참여 중이고 아직 즐겨찾기 아닌 방. 누르면 바로 추가되고 목록에서 빠짐 (여러 개 연달아)
function FavoritePicker({ rooms, onPick, onClose }) {
  const [keyword, setKeyword] = useState('');
  const word = keyword.trim().toLowerCase();
  const candidates = rooms.filter((r) => canFavorite(r) && !r.favorite);
  const shown = candidates.filter((r) => roomTitle(r).toLowerCase().includes(word));
  return (
    <Dialog title="즐겨찾기 대화 추가" className="invite-dialog" onClose={onClose}>
      <div className="invite">
        <input className="invite-search" value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="대화방 이름으로 찾기" aria-label="대화방 찾기" autoFocus />
        <div className="invite-list" role="group" aria-label="추가할 대화방">
          {shown.length === 0 && <p className="muted invite-empty">{candidates.length === 0 ? '참여 중인 대화방을 모두 즐겨찾기했어요.' : '찾는 대화방이 없어요.'}</p>}
          {shown.map((r) => (
            <button key={r.id} type="button" className="invite-person hr-pick" onClick={() => onPick(r)}>
              <span className="hr-type">{TYPE_LABEL[r.type] ?? '대화'}</span>
              <span className="person-name">{roomTitle(r)}</span>
              <Icon name="plus" size={16} className="hr-pick-plus" />
            </button>
          ))}
        </div>
        <div className="hr-pick-foot">
          <button type="button" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </Dialog>
  );
}
