// 회사 DB 에 넣을 마이그레이션 목록 (멀티 테넌시, 2026-12-18)
// 회사마다 Durable Object 안에 SQLite DB 가 따로 있고, 객체가 깨어날 때 아직 안 넣은 파일을 순서대로 넣는다 (tenant/cell.js)
// ⚠️ migrations/ 에 새 파일을 만들면 여기에도 한 줄 추가 (test/tenantMigrations.test.js 가 빠뜨렸는지 확인함)
//    wrangler d1 migrations apply 는 이제 필요 없음 — 배포하면 회사 DB 마다 알아서 들어감
import m0001 from '../../migrations/0001_schema.sql';
import m0002 from '../../migrations/0002_seed.sql';
import m0003 from '../../migrations/0003_r2_usage.sql';
import m0004 from '../../migrations/0004_google_files.sql';
import m0005 from '../../migrations/0005_user_contact.sql';
import m0006 from '../../migrations/0006_notices.sql';
import m0007 from '../../migrations/0007_approval.sql';
import m0008 from '../../migrations/0008_meetings.sql';
import m0009 from '../../migrations/0009_reports.sql';
import m0010 from '../../migrations/0010_documents.sql';
import m0011 from '../../migrations/0011_auth_recovery.sql';
import m0012 from '../../migrations/0012_owner_role.sql';
import m0013 from '../../migrations/0013_admin_audit.sql';
import m0014 from '../../migrations/0014_positions.sql';
import m0015 from '../../migrations/0015_login_session.sql';
import m0016 from '../../migrations/0016_signup_security.sql';
import m0017 from '../../migrations/0017_bot_hello_text.sql';
import m0018 from '../../migrations/0018_google_expiry.sql';
import m0019 from '../../migrations/0019_ops_records.sql';
import m0020 from '../../migrations/0020_login_logs.sql';
import m0021 from '../../migrations/0021_personal_security.sql';
import m0022 from '../../migrations/0022_email_verify.sql';
import m0023 from '../../migrations/0023_passkeys.sql';
import m0024 from '../../migrations/0024_chat_reports.sql';
import m0025 from '../../migrations/0025_banned_words.sql';
import m0026 from '../../migrations/0026_chat_flag_review.sql';
import m0027 from '../../migrations/0027_trusted_browsers.sql';
import m0028 from '../../migrations/0028_ops_report_reply.sql';
import m0029 from '../../migrations/0029_login_devices.sql';
import m0030 from '../../migrations/0030_signup_requests.sql';
import m0031 from '../../migrations/0031_bot_name.sql';
import m0032 from '../../migrations/0032_room_favorites.sql';
import m0033 from '../../migrations/0033_message_mentions.sql';
import m0034 from '../../migrations/0034_drop_notice_room.sql';

export const MIGRATIONS = [
  ['0001_schema.sql', m0001],
  ['0002_seed.sql', m0002],
  ['0003_r2_usage.sql', m0003],
  ['0004_google_files.sql', m0004],
  ['0005_user_contact.sql', m0005],
  ['0006_notices.sql', m0006],
  ['0007_approval.sql', m0007],
  ['0008_meetings.sql', m0008],
  ['0009_reports.sql', m0009],
  ['0010_documents.sql', m0010],
  ['0011_auth_recovery.sql', m0011],
  ['0012_owner_role.sql', m0012],
  ['0013_admin_audit.sql', m0013],
  ['0014_positions.sql', m0014],
  ['0015_login_session.sql', m0015],
  ['0016_signup_security.sql', m0016],
  ['0017_bot_hello_text.sql', m0017],
  ['0018_google_expiry.sql', m0018],
  ['0019_ops_records.sql', m0019],
  ['0020_login_logs.sql', m0020],
  ['0021_personal_security.sql', m0021],
  ['0022_email_verify.sql', m0022],
  ['0023_passkeys.sql', m0023],
  ['0024_chat_reports.sql', m0024],
  ['0025_banned_words.sql', m0025],
  ['0026_chat_flag_review.sql', m0026],
  ['0027_trusted_browsers.sql', m0027],
  ['0028_ops_report_reply.sql', m0028],
  ['0029_login_devices.sql', m0029],
  ['0030_signup_requests.sql', m0030], // 가입 승인 (2026-12-18 포너)
  ['0031_bot_name.sql', m0031], // AI 비서 이름 (2026-12-21)
  ['0032_room_favorites.sql', m0032], // 채팅방 즐겨찾기 · 홈 개편 (2026-12-21)
  ['0033_message_mentions.sql', m0033], // 메시지 멘션 · 홈 "나를 언급한 메시지" (2026-12-21)
  ['0034_drop_notice_room.sql', m0034], // "전체 공지" 채팅방 삭제 · 봇 방 즐겨찾기 빼기 (2026-12-21)
];
