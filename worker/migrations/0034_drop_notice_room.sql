-- 채팅방 정리 (2026-12-21)
-- 1) "📢 전체 공지" 단체 채팅방 삭제: 공지는 업무 › 공지(notices, 0006)로 옮겨서 이 방은 화면에서 숨기기만 하고 있었음
--    → DB 에서 아주 지움. 방을 지우면 메시지 · 참여자 · 즐겨찾기 · 멘션은 ON DELETE CASCADE 로 같이,
--      결재 · 운영 기록 · 신고 검토의 room_id 는 ON DELETE SET NULL (rooms.service deleteRoom 과 같은 방식)
--    이름은 0002_seed 그대로 + 이모지를 뺀 이름도 (화면 cleanName 과 같게)
DELETE FROM rooms WHERE type = 'group' AND TRIM(REPLACE(name, '📢', '')) = '전체 공지';

-- 2) AI 봇 방은 즐겨찾기 안 됨 (PUT /api/rooms/:id/favorite 에서 막음) → 이미 넣어 둔 것도 뺌
DELETE FROM room_favorites WHERE room_id IN (SELECT id FROM rooms WHERE type = 'bot');
