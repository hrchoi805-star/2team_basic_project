import { Link } from 'react-router-dom';
import { roomTitle, cleanName } from '../../chat/roomTitle.js';
import { TYPE_LABEL, lastAt, unreadList, timeLabel } from './homeData.js';

// 홈 왼쪽 "안 읽은 메신저 대화" (2026-12-21 홈 개편)
//   방 하나 = 한 줄 (같은 방 메시지는 묶어서 개수만). 오래된 순 (먼저 온 대화부터 — 2026-12-21 사용자 요청)
//   미리보기 · 시간은 GET /api/rooms 의 lastMessage, 새 글이 오면 useRooms 가 바로 바꿔 줌. 개수는 useUnread
//   업무 카드는 서버가 내용 앞에 종류 이모지를 붙여 저장 ("📢 공지입니다.") → 홈에서는 이모지 대신 종류 이름 ("공지 · 공지입니다.")
//   사람이 직접 쓴 글의 이모지는 그대로 (2026-12-21 사용자: 홈에는 앱이 붙인 이모지만 안 보이게)
const CARD_LABEL = { '🌴': '휴가', '🏢': '회의실', '📝': '주간보고', '📢': '공지', '✍️': '결재', '✍': '결재', '📨': '요청' };
function cardPreview(content = '') {
  const text = cleanName(content);
  const mark = content.slice(0, content.length - text.length).trim();
  const label = CARD_LABEL[mark] ?? CARD_LABEL[mark.replace('\uFE0F', '')];
  return label ? `${label} · ${text}` : text || '업무 카드';
}
function previewOf(m) {
  if (!m) return '';
  const body = m.type === 'file' ? '파일을 보냈어요' : m.type === 'folder' ? '폴더를 보냈어요' : m.type === 'text' || m.type === 'bot' ? m.content : cardPreview(m.content ?? '');
  return String(body ?? '').replace(/\s+/g, ' ').trim();
}

// 이름 옆 작은 글씨: 1:1 은 상대 부서, 나머지는 마지막에 보낸 사람
const whoOf = (r) => (r.type === 'direct' ? (r.partner?.department ?? '') : r.type === 'bot' ? '' : (r.lastMessage?.nickname ?? ''));

export default function UnreadConversations({ rooms, counts }) {
  const list = unreadList(rooms, counts);
  const total = list.reduce((n, r) => n + counts[r.id], 0);
  return (
    <section className="hr-section" aria-labelledby="hr-unread-title">
      <h2 id="hr-unread-title" className="hr-title">
        안 읽은 메신저 대화 <span className="hr-title-sub">(미확인 {total}건)</span>
      </h2>
      {list.length === 0 ? (
        <p className="hr-empty">안 읽은 메시지가 없습니다.</p>
      ) : (
        <ul className="hr-list">
          {list.map((r) => {
            const who = whoOf(r);
            return (
              <li key={r.id}>
                <Link to={`/rooms/${r.id}`} className="hr-row hr-unread">
                  <span className="hr-unread-top">
                    <span className="hr-type">{TYPE_LABEL[r.type] ?? '대화'}</span>
                    <span className="hr-name">
                      {roomTitle(r)}
                      {who && <span className="hr-who"> · {who}</span>}
                    </span>
                    <time className="hr-time">{timeLabel(lastAt(r))}</time>
                  </span>
                  <span className="hr-unread-bottom">
                    <span className="hr-preview">{previewOf(r.lastMessage)}</span>
                    <span className="hr-count" aria-label={`안 읽은 메시지 ${counts[r.id]}개`}>
                      {counts[r.id] > 99 ? '99+' : counts[r.id]}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
