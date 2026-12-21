import { Link } from 'react-router-dom';
import { TYPE_LABEL, timeLabel } from './homeData.js';
import { cleanName } from '../../chat/roomTitle.js';

// 홈 오른쪽 "나를 언급한 메시지" (2026-12-21 홈 개편 2차 — 미리보기처럼 즐겨찾기 위)
//   채팅에서 @이름 으로 나를 부른 글 중 아직 확인 안 한 것 최근 3개. 누르면 그 방으로
//   확인 = 그 방을 열어 읽음 → 목록에서 바로 빠짐 (2026-12-21 사용자 요청: 확인하면 삭제)
//   서버는 안 읽은 것만 보내고, 화면은 방 안 읽은 수(counts)가 0 이 되면 기다리지 않고 바로 뺀다
const SHOW = 3;

export default function MentionMessages({ mentions, counts, error }) {
  const open = mentions.filter((m) => (counts[m.roomId] ?? 0) > 0);
  const list = open.slice(0, SHOW);

  return (
    <section className="hr-section" aria-labelledby="hr-mention-title">
      <h2 id="hr-mention-title" className="hr-title">
        나를 언급한 메시지 <span className="hr-title-sub">(미확인 {open.length}건)</span>
      </h2>
      {error ? (
        <p className="hr-empty">{error}</p>
      ) : list.length === 0 ? (
        <p className="hr-empty">확인할 멘션이 없습니다.</p>
      ) : (
        <ul className="hr-list">
          {list.map((m) => (
            <li key={m.id}>
              <Link to={`/rooms/${m.roomId}`} className="hr-row hr-unread hr-mention">
                <span className="hr-unread-top">
                  <span className="hr-type">{TYPE_LABEL[m.roomType] ?? '대화'}</span>
                  <span className="hr-name">
                    {m.user?.nickname ?? '나간 사람'}
                    {m.roomType !== 'direct' && <span className="hr-who"> · {cleanName(m.roomName ?? '')}</span>}
                  </span>
                  <time className="hr-time">{timeLabel(m.createdAt)}</time>
                </span>
                <span className="hr-unread-bottom">
                  <span className="hr-preview">{m.content}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
