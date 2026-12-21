// 0034 (2026-12-21): "📢 전체 공지" 채팅방 삭제 + AI 봇 방 즐겨찾기 빼기
// 실제 migrations 를 메모리 SQLite 에 넣고 확인: 0033 까지 쓰던 회사 DB 에 0034 를 적용했을 때 / 새 회사 DB
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const dir = new URL('../migrations/', import.meta.url);
const files = readdirSync(dir).filter((n) => n.endsWith('.sql')).sort();
const run = (db, pick) => files.filter(pick).forEach((f) => db.exec(readFileSync(new URL(f, dir), 'utf8')));
const names = (db) => db.prepare('SELECT name FROM rooms ORDER BY id').all().map((r) => r.name);

test('새 회사 DB: 전체 공지 방은 없고 자유 채팅은 그대로', () => {
  const db = new DatabaseSync(':memory:');
  run(db, () => true);
  assert.deepEqual(names(db), ['💬 자유 채팅']);
});

test('쓰던 DB: 전체 공지 방과 그 메시지 · 참여자 · 즐겨찾기 · 멘션이 같이 지워지고 봇 방 즐겨찾기도 빠짐', () => {
  const db = new DatabaseSync(':memory:');
  run(db, (f) => f < '0034');
  db.exec(`
    INSERT INTO users (id, username, password_hash, nickname, department, role) VALUES (301, 'a', 'x', '가', '개발팀', 'user');
    INSERT INTO rooms (id, name, type, created_by) VALUES (50, '전체 공지', 'group', 301), (60, 'AI', 'bot', 301), (70, '프로젝트', 'group', 301);
    INSERT INTO room_members (room_id, user_id) VALUES (1, 301), (50, 301), (60, 301), (70, 301);
    INSERT INTO messages (id, room_id, user_id, type, content) VALUES (5001, 1, 301, 'text', '공지'), (5002, 50, 301, 'text', '공지2'), (7001, 70, 301, 'text', '남는 글');
    INSERT INTO message_mentions (message_id, user_id) VALUES (5001, 301), (7001, 301);
    INSERT INTO room_favorites (user_id, room_id) VALUES (301, 1), (301, 60), (301, 70);
  `);
  run(db, (f) => f.startsWith('0034'));
  assert.deepEqual(names(db), ['💬 자유 채팅', 'AI', '프로젝트']);
  assert.deepEqual(db.prepare('SELECT id FROM messages ORDER BY id').all().map((r) => r.id), [7001]);
  assert.deepEqual(db.prepare('SELECT message_id FROM message_mentions').all().map((r) => r.message_id), [7001]);
  assert.deepEqual(db.prepare('SELECT room_id FROM room_members ORDER BY room_id').all().map((r) => r.room_id), [60, 70]);
  assert.deepEqual(db.prepare('SELECT room_id FROM room_favorites').all().map((r) => r.room_id), [70]);
});
