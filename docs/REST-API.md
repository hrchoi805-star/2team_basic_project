# REST API

- 주소 앞부분: `/api` (화면에서는 `api('/auth/login', …)`처럼 `/api` 뒤만 쓴다)
- 로그인이 필요한 API는 헤더 `Authorization: Bearer <토큰>`
- 오류 응답은 모두 `{ "message": "사람이 읽는 설명" }`
- **한 계정 PC 1대 · 모바일 1대** (2026-12-18, 0029 — 예전 0015 "한 곳에서만"을 바꿈): 로그인 하나 = `login_logs` 한 줄, 토큰의 `sid` 줄이 열려 있으면 유효. 휴대폰 · 태블릿 = 모바일, 나머지 = PC (User-Agent). 같은 종류로 새로 로그인하면 예전 것은 `401 { code: 'SESSION_REPLACED' }` ("다른 기기에서 같은 계정으로 로그인해서 로그아웃되었어요."). 그 밖에 `SESSION_REVOKED`(기기 관리의 원격 로그아웃 · 다른 기기에서 비밀번호 변경) · `SESSION_FORCED`(관리자 강제 · 임시 비밀번호) · `SESSION_ENDED`(로그아웃 등). 비밀번호를 바꾸면 지금 로그인만 남고 다른 기기는 끝남
- **세션이 끝난 이유** (2026-12-17, 0020): 위 401 의 `code` 는 `SESSION_REPLACED` 말고도 `SESSION_FORCED` (관리자가 로그아웃시킴) · `SESSION_ENDED` (본인이 로그아웃 — 다른 탭 등). 로그인할 때마다 `login_logs` 에 시각 · IP · 브라우저를 남기고, 끝나면 이유를 채운다. 실패는 `ops_login_failures`. 둘 다 90일 보관

| 메서드 | 주소 | 로그인 | 보내는 값 | 받는 값 | 오류 |
|---|---|---|---|---|---|
| GET | `/api/health` | — | — | `{ ok, db, rooms, time }` | 503 `{ ok: false, db: false, message }` (오류 내용은 서버 로그에만) |
| POST | `/api/auth/signup` | — | `{ username, password, nickname, workEmail, officePhone, googleEmail?, mobilePhone?, agreements, consentVersions }` (회사 메일·사내 전화번호 필수) | **`202 { pending: true, nickname }`** — 가입 승인 (2026-12-18): 계정은 아직 안 생기고 요청만 쌓임. 최종 관리자가 관리자 › 사용자 › 가입 요청에서 승인해야 로그인 가능. 새 회사의 첫 사람(최종 관리자, 회사 만들기)만 `201 { token, user }` | 400 입력 규칙 · 필수 동의, 409 아이디 중복(계정 · 대기 요청) · 남이 쓰는 회사 메일·구글 메일 · 약관 버전 바뀜, 429 대기 요청 100개 넘음(`SIGNUP_QUEUE_FULL`) |
| POST | `/api/auth/login` | — | `{ username, password, remember?, trustToken? }` | `{ token, user }` 또는 `{ twoFactor: { ticket, methods, emailTo } }` — 본인 확인 수단(인증된 회사 메일 · OTP · 이 주소 패스키)을 등록한 사람은 기억된 브라우저(`trustToken`)가 아니면 2차 인증 표(5분)만 줌 (2026-12-18). `remember: true`(로그인 유지, 2026-12-17)면 토큰 30일 + `rem: 1`, 아니면 7일 (2차 인증을 거쳐도 그대로). 새 세션 → 다른 곳의 예전 토큰은 무효 + 그 사람 소켓에 `account:session-replaced` | 401 아이디·비밀번호 틀림 |
| | | | | 가입 승인 대기 (2026-12-18): 아이디 · 비밀번호가 승인 전 요청과 맞으면 `403 { code: 'SIGNUP_PENDING' }` "가입 승인을 기다리는 중이에요" (틀린 횟수에 안 셈) |
| POST | `/api/auth/2fa/email` | — (표) | `{ ticket }` | `{ sentTo, demo, demoCode? }` 인증된 회사 메일로 6자리 (10분 · 5번 틀리면 끝 · 다시 보내기 1분 뒤). 시연 모드면 `demoCode` | 401 `TICKET_EXPIRED` / 409 인증된 메일 없음 / 429 |
| POST | `/api/auth/2fa/passkey` | — (표) | `{ ticket }` | 브라우저에 넘길 패스키 확인 옵션 (도전 값 5분) | 400 허락 안 된 주소 / 401 / 409 이 주소 패스키 없음 |
| POST | `/api/auth/2fa/verify` | — (표) | `{ ticket, method: 'email' \| 'otp' \| 'passkey', code?, response? }` | `{ token, user, trustToken }` 통과하면 로그인 + 이 기기가 **인증된 기기** (기억표 항상, 2026-12-18). 기간 없음 · 종류(PC · 모바일)마다 하나 — 같은 종류 새 기기가 인증하면 예전 것은 풀림. 비밀번호 변경 · 임시 비밀번호면 모두 풀림 | 400 틀림 · 등록 안 한 수단 / 401 `TICKET_EXPIRED` / 429 |
| POST | `/api/auth/trust/touch` | 필요 | 헤더 `X-Trust-Token` | `{ valid }` 화면을 쓰는 동안 12시간에 한 번쯤 "아직 쓰는 중" (마지막 사용 · 이 로그인과 같은 기기로 묶기). `false`면 이미 풀림 → 화면이 기억표를 지움 | — |
| GET | `/api/auth/trusted-browsers` | 필요 | (헤더 `X-Trust-Token` 있으면 `current` 표시) | `{ browsers: [{ id, kind, device, ip, createdAt, lastUsedAt, expiresAt, current }], perKind }` 인증된 기기 (설정 › 보안 › 기기 관리). 2차 인증을 통과하면 항상 기억, 종류마다 하나 · 기간 없음 (2026-12-18) | — |
| DELETE | `/api/auth/trusted-browsers/:id` · `/api/auth/trusted-browsers` | 필요 | — | `{ ok }` 하나 해제 · `{ removed }` 전부 해제. 비밀번호를 바꾸거나 임시 비밀번호를 받아도 전부 해제됨 | 404 이미 해제됨 |
| GET | `/api/auth/sessions` | 필요 | — | `{ sessions: [{ id, kind, device, ip, createdAt, lastSeenAt, keep, current, online, trustId }] }` (kind: pc · mobile — 한 계정 PC 1대 · 모바일 1대, 같은 종류로 새로 로그인하면 예전 것은 401 `SESSION_REPLACED`) 기기 관리의 로그인 목록 (설정 › 보안, 2026-12-18 중복 로그인 허용). `trustId`: 이 로그인이 쓴 기억된 브라우저 번호 (같은 기기로 묶음). 끝났거나 기간(7일 · 로그인 유지 30일)이 지난 로그인은 빠짐 | — |
| DELETE | `/api/auth/sessions/:id` · `/api/auth/sessions` | 필요 | — | `{ ok }` 그 기기 로그아웃 · `{ ended }` 이 브라우저만 남기고 모두. 끊긴 화면은 바로 `account:session-ended { reason: 'revoked' }`, 그 토큰은 401 `SESSION_REVOKED` | 400 이 브라우저 (로그아웃 버튼으로) / 404 이미 끝남 |
| POST | `/api/auth/logout` | 토큰만 | `{ reason?: 'logout' \| 'idle' \| 'closed' }` | `{ ok: true }` 서버에서도 세션을 끝냄 (같은 세션의 다른 탭에 `account:session-ended`). 이미 끝난 · 틀린 토큰이어도 ok (2026-12-17) | — |
| GET | `/api/auth/me` | ✅ | — | `{ user }` | 401 토큰 없음·만료 · `SESSION_REPLACED` (화면은 401 일 때만 로그아웃, 500·네트워크 오류면 3초 뒤 다시 시도) |
| POST | `/api/auth/find-id` | — | `{ nickname, workEmail }` | `{ username: "te**1" }` 아이디 일부를 가려서 (앞 2글자 + 끝 1글자) | 400 빈 칸, 404 맞는 계정 없음, 429 같은 곳에서 15분에 10번 넘게 (비밀번호 찾기와 같이 셈) |
| POST | `/api/auth/password-reset` | — | `{ username, workEmail }` | `{ ok: true }` 관리자에게 요청 남김 (한 사람당 처리 안 한 요청 하나) + 관리자에게 소켓 `admin:resets`. 그 사람이 발급 전에 원래 비밀번호로 **로그인에 성공하면 요청은 자동 취소** (`resolved_by` = 본인 번호) | 400 빈 칸, 404 맞는 계정 없음, 429 |
| GET | `/api/users` | ✅ | — | `{ users: [{ id, nickname, department, role, position, title, avatarUrl, officePhone, workEmail }] }` (권한 줄 사람 고르기 · 조직도 표용. 공개 정보 + 업무 연락처(내선 · 회사 메일), 아래 `/:userId` 와 같은 기준) | — |
| GET | `/api/users/:userId` | ✅ | — | `{ user: { id, nickname, department, role, avatarUrl, officePhone, workEmail } }` 프로필 카드용. 공개 정보 + **사내 전화번호(내선)·회사 메일** (로그인 아이디는 안 보냄) (구글 메일·핸드폰은 안 보냄). 없으면 `null` | 404 없는 사용자·봇 |
| PATCH | `/api/users/me` | ✅ | `{ nickname?, workEmail?, googleEmail?, officePhone?, mobilePhone? }` 보낸 칸만 바뀜. **부서는 본인이 못 바꿈** (2026-12-09 — 관리자가 `PUT /api/admin/users/:userId/department`). `department` 를 지금 부서와 같게 보내면 무시, 다르면 403. 회사 메일·사내 전화번호는 비울 수 없고, 구글 메일·핸드폰은 빈 글자 = 지움. 연락처는 본인 `user` 에만 (사람 목록·`user:updated` 에는 없음). 구글 메일은 구글 문서 공유에 쓰여서 공유 창에서 문서 만든 사람에게 보임 | `{ user }` + 소켓 `user:updated` | 400 입력 규칙·바꿀 내용 없음, 403 부서 바꾸기, 409 남이 쓰는 회사 메일·구글 메일 |
| POST | `/api/users/me/password/verify` | ✅ | `{ currentPassword }` | `{ ok: true }` — 비밀번호 바꾸기 1단계: 맞아야 화면이 새 비밀번호 칸을 연다 | 400 지금 비밀번호 틀림, 429 한 사람당 15분에 5번 넘게 틀림 (아래 PUT 과 같이 셈, 맞히면 초기화) |
| PUT | `/api/users/me/password` | ✅ | `{ currentPassword, newPassword }` (2단계에서도 지금 비밀번호를 다시 확인) | `{ user }` (`mustChangePassword: false`) | 400 지금 비밀번호 틀림 · 6자 미만 · 지금과 같음, 429 |
| PUT | `/api/users/me/avatar` | ✅ | 본문 = 이미지 파일 그대로, `Content-Type: image/jpeg \| image/png \| image/webp` (2MB 이하) | `{ user }` + 소켓 `user:updated` | 400 사진이 아님, 413 너무 큼 |
| DELETE | `/api/users/me/avatar` | ✅ | — | `{ user }` (`avatarUrl: null`) + 소켓 `user:updated` | — |
| PUT | `/api/users/me/bot-name` | ✅ | `{ botName }` (20자까지, 비우면 기본 이름 `TAVO AI`) | `{ user }` (`botName`) — 나에게만 보임, `GET /api/auth/me` 에도 `botName` (2026-12-21) | 400 20자 넘음 |
| GET | `/api/departments` | — | — | `{ departments: [{ id, name }] }` | — |
| GET | `/api/rooms` | ✅ | — | `{ rooms: [{ id, name, type, department, createdAt, memberCount, joined, unreadCount, lastMessage, favorite, favoritedAt }] }` (`favorite` = 내 즐겨찾기 · 참여 중인 방만 true) — 내가 볼 수 있는 방만: 단체방(`group`) 전부 + 내 봇 방(`bot`, 맨 위) + 내 1:1 방(`direct`) + 지금 내 부서방(`department`). 부를 때마다 부서방을 지금 부서에 맞춘다 (방이 없으면 만들고 자동 참여, 예전 부서방에서는 빠짐) | — |
| POST | `/api/rooms` | ✅ | `{ name }` (1~30자) | `201 { room }` + 소켓 `room:created` | 400 이름 규칙 |
| POST | `/api/rooms/direct` | ✅ | `{ userId }` 상대 | `{ room }` 둘의 1:1 방 (없으면 만들고 201 + 두 사람에게 소켓 `room:created`. 내가 나갔던 방이면 다시 들어가고 나에게만 `room:created`). `room.name`은 **보는 사람 기준 상대 이름**, `room.partner` = `{ id, nickname, department, role, avatarUrl }` (방 목록·방 정보도 같음) | 400 나 자신, 404 없는 사용자·봇 |
| GET | `/api/rooms/mentions` | ✅ | — | `{ mentions: [{ id, roomId, roomType, roomName, content, createdAt, user: { id, nickname } }], unread }` 나를 언급한 메시지 중 **아직 확인 안 한 것만** 최근 20개 (홈, 2026-12-21). 확인 = 그 방을 읽음(책갈피가 그 글 이상) → 목록에서 빠짐 (기록은 남음). 지금 참여 중 · 볼 수 있는 방만, 지운 글 제외. `unread` = 확인 안 한 전체 개수. 저장은 `message:send` 의 `mentions` (`message_mentions`, 방 참여자만 · 봇 · 나 제외) | — |
| PUT | `/api/rooms/:roomId/favorite` | ✅ | `{ on: true \| false }` | `{ roomId, favorite, favoritedAt }` + 내게만 소켓 `room:favorite`. 사람마다 따로 저장 (`room_favorites`, 홈 "즐겨찾기 대화" 2026-12-21). 끄기는 언제나, 이미 같은 상태면 그대로. **AI 비서(봇) 방은 켤 수 없음** (2026-12-21) | 400 봇 방을 켜기, 403 참여하지 않은 방을 켜기, 404 |
| GET | `/api/rooms/:roomId` | ✅ | — | `{ room, members: [{ id, nickname, department, role, avatarUrl, joinedAt, lastReadMessageId }], joined }` | 404 없는 방·볼 수 없는 방 (아래 `:roomId` API 모두 같음) |
| POST | `/api/rooms/:roomId/join` | ✅ | — | `{ joined: true, isNew }` + 처음이면 소켓 `room:members` | 404 |
| POST | `/api/rooms/:roomId/invite` | ✅ | `{ userIds: [3, 5] }` (한 번에 50명까지) | `{ invited: [{ id, nickname, department, role, avatarUrl }] }` 실제로 들어간 사람만 (없는 사람·봇·이미 참여한 사람은 빠짐) + 소켓 `room:members`(join, 한 명씩) · 안내 글 `message:new` · 초대받은 사람에게 `notify:message` | 400 단체 채팅이 아님·고른 사람 없음·50명 초과, 403 참여하지 않은 방, 404 |
| POST | `/api/rooms/:roomId/leave` | ✅ | — | `{ left }` + 소켓 `room:members`. **1:1 방은 나가도 대화가 지워지지 않음**: 내 목록에서만 빠지고, `POST /api/rooms/direct` 로 다시 열거나 상대가 메시지를 보내면 (상대에게 `room:created` 와 함께) 돌아옴 | 400 봇 방·부서방 (나갈 수 없음), 404 |
| DELETE | `/api/rooms/:roomId` | ✅ | — | `{ deleted: true }` + 접속한 모두에게 소켓 `room:deleted`. 단체 채팅을 **만든 사람만**. 메시지·참여 기록·반응이 함께 지워짐 (되돌릴 수 없음) | 400 단체 채팅이 아님, 403 만든 사람이 아님, 404 |
| POST | `/api/bot/room` | ✅ | — | `{ room }` 내 봇 1:1 방 (없으면 만들고 봇 인사말) — 12단계 | — |
| GET | `/api/bot/status` | ✅ | — | `{ ai, provider, model, files, usage }` — `ai`: 지금 AI 답을 쓸 수 있는지 (설정됨 + 오늘 사용량 남음), `provider`: `gemma`·`claude`·`null`, `files`: 봇이 읽어 둔 파일 수, `usage`: Gemma 일 때 오늘 사용량 `{ used, limit, exhausted }` (뉴런, UTC 0시 초기화) | — |
| GET | `/api/bot/pending` | ✅ | — | `{ files: [{ id, name, size, version }] }` 봇이 아직 못 읽은 파일 중 **내가 편집 권한** 있는 것 (최대 5개) → 화면이 글을 뽑아 아래로 | — |
| PUT | `/api/bot/index/:fileId` | ✅ | `{ version, text \| null, status? }` 브라우저가 뽑은 글 (30만 자까지) | `{ status: 'ok'\|'empty'\|'unsupported'\|'error'\|'skipped', chunks }` | 403 편집 권한 없음, 404, 409 그사이 파일이 바뀜 |
| GET | `/api/rooms/:roomId/messages?before=&after=&limit=` | ✅ 참여자만 | `before`: 이 id보다 이전 (이전 대화 불러오기) / `after`: 이 id보다 뒤 (다시 연결됐을 때 빈틈 채우기) / 둘 다 없으면 최근. `limit` 1~100 (기본 50). 정수가 아닌 값은 무시 | `{ messages, hasMore }` (오래된 것 → 최근 순) | 403 참여 안 함, 404 |
| POST | `/api/rooms/:roomId/messages/:messageId/report` | ✅ 참여자만 | `{ reason, detail? }` 채팅 신고 (2026-12-18). reason: `abuse` 욕설 · 비하 / `harass` 괴롭힘 / `privacy` 개인정보 노출 / `spam` 스팸 · 광고 / `other` 기타(detail 필수). detail 최대 200자. 다른 사람이 쓴 글 · 파일 · 폴더 · 업무 카드만 (봇 · 안내 · 지운 글 안 됨). 신고한 때의 글(최대 500자)을 함께 저장, 신고자는 관리자에게만 보임 | 201 `{ ok }` | 400 사유 · 내 글 · 지운 글 / 403 참여 안 함 / 404 / 409 이미 신고함 / 429 하루 20번 넘음 |
| POST | `/api/ops-reports` | `{ page, title, body }` | 201 `{ id }` 설정 › 문제 신고 (2026-12-18). 화면(홈 · 드라이브 · 채팅 · 결재 · 공문 · 공지 · 캘린더 · 회의실 · 주간보고 · 설정 · 기타, 그 밖은 기타) · 제목(1~60자) · 내용(1000자까지). 하루 10건 | 400 / 429 |
| GET | `/api/ops-reports/mine` | - | `{ reports: [{ id, at, page, title, body, state, reply, handledAt, unread }], unread }` 내가 보낸 신고 최근 30개 | |
| GET | `/api/ops-reports/unread` | - | `{ unread }` 처리 완료 답변 중 안 본 수 (설정 목록의 '새 답변') | |
| POST | `/api/ops-reports/mine/read` | - | `{ ok }` 안 본 답변을 읽음으로 (설정 › 문제 신고를 열 때) | |

## user 모양

```json
{ "id": 1, "username": "test1", "nickname": "김테스트", "department": "개발팀", "role": "user",
  "avatarUrl": "/uploads/avatars/1-3f9a0c2b7d1e.jpg", "createdAt": "2026-11-27 12:56:34", "mustChangePassword": false }
```
- `mustChangePassword: true` = 관리자가 만든 임시 비밀번호로 들어온 사람. 새 비밀번호를 정하기 전에는 `GET /api/auth/me`·`PUT /api/users/me/password` ·`POST /api/users/me/password/verify` 말고 모든 API 가 `403 { code: 'MUST_CHANGE_PASSWORD' }` (화면은 `/password` 로만 보냄)

## 관리자 API (`/api/admin`, 관리자 이상 `role IN ('admin', 'owner')` — 아니면 403) — 비밀번호 찾기 (DB `0011_auth_recovery.sql`) · 권한 3단계 (DB `0012_owner_role.sql`)

권한 단계 (2026-12-11): `owner` 최종 관리자 (관리자가 하는 일 전부 + 관리자 지정 · 해제) · `admin` 관리자(운영자) · `user` 일반 (+ `bot`). 팀장 · 사원은 권한이 아니라 직책(`position`). 서버는 `worker/src/lib/roles.js` 의 `isAdmin` · `ADMIN_ROLES_SQL` 로만 판단
메일을 보낼 수단이 없어서 **관리자가 임시 비밀번호를 만들어 직접 전해 주는** 방식. 흐름: 사용자 `POST /api/auth/password-reset` → 관리자 화면 `/admin/accounts` 에서 확인 → 임시 비밀번호 발급(응답에서 한 번만 보임) → 사용자가 임시 비밀번호로 로그인 → `/password` 에서 새 비밀번호 (발급 전에 원래 비밀번호로 로그인하면 요청은 자동 취소)

| 메서드 | 주소 | 보내는 것 | 받는 것 | 실패 |
|---|---|---|---|---|
| GET | `/api/admin/password-resets` | — | `{ requests: [{ id, userId, createdAt, username, nickname, department, avatarUrl, role }] }` 처리 안 한 요청, 오래된 것부터 | 403 |
| GET | `/api/admin/password-resets/count` | — | `{ count }` (아이콘 줄 🔒 빨간 숫자) | 403 |
| GET | `/api/admin/signup-requests` | — | `{ requests: [{ id, username, nickname, workEmail, googleEmail, officePhone, mobilePhone, ip, device, createdAt }], canDecide }` 승인 대기 가입 요청 (먼저 온 것부터, 2026-12-18). `canDecide` = 최종 관리자 | 403 |
| GET | `/api/admin/signup-requests/count` | — | `{ count }` (사용자 탭 · 아이콘 줄 빨간 숫자 — 화면은 최종 관리자에게만 표시). 바뀌면 실시간 `admin:signups { count }` | 403 |
| POST | `/api/admin/signup-requests/:id/approve` | — | `{ user }` 계정 생김 (부서 없음 → 신규 입사자 안내 방, 약관 동의 기록은 요청 시각으로). 작업 기록 `signup_approve` | 403 최종 관리자 아님, 404 이미 처리됨(`SIGNUP_REQUEST_GONE`), 409 그 사이 같은 아이디 · 메일 계정이 생김 |
| POST | `/api/admin/signup-requests/:id/reject` | — | `{ ok }` 요청만 지움 (계정 안 생김, 같은 아이디로 다시 요청 가능). 작업 기록 `signup_reject` | 403 최종 관리자 아님, 404 이미 처리됨 |
| GET | `/api/admin/users` | — | `{ users: [{ id, username, nickname, department, role, position, avatarUrl, mustChangePassword }] }` (관리자에게는 아이디도 보임) | 403 |
| POST | `/api/admin/users/:userId/temp-password` | — | `{ tempPassword }` 10글자 (헷갈리는 0·O·1·l·I 뺌). 그 사람 `mustChangePassword = true`, 요청은 처리됨 + 관리자들에게 `admin:resets`, 본인에게 `account:must-change-password` | 400 나 자신 (내 비밀번호는 `/password` 에서), 403, 404 없는 사람·봇 |
| PUT | `/api/admin/users/:userId/department` | — | `{ department }` (부서 이름, `null`·빈 글자 = 부서 없음) → `{ user }` 공개 정보. 관리자 페이지 '조직' 탭 (12/11 부터, 조직도는 보기 전용). 모두에게 `user:updated` → 그 사람 부서방도 방 목록을 다시 받을 때 새 부서로 | 400 없는 부서·빈 값, 403, 404 없는 사람·봇 |
| PUT | `/api/admin/users/:userId/position` | — | `{ title: '대리' \| null }` → `{ user }` 직책 목록(positions)에 있는 이름만. 그 직책의 팀원 · 팀장급으로 `position`(사원 · 팀장)도 맞춤 → 결재선 자동 채움 · 전결 · 주간보고 확인은 예전처럼 `position`. 모두에게 `user:updated` | 400 목록에 없음 / 404 |
| PUT | `/api/admin/users/:userId/role` | — | `{ role: 'user' \| 'admin' \| 'owner' }` → `{ user }` **최종 관리자만**. 모두에게 `user:updated` | 403 최종 관리자 아님 / 400 / 404 / 409 마지막 최종 관리자는 못 내림 |
| GET | `/api/admin/sessions` | — | `{ users: [{ id, username, nickname, department, role, title, avatarUrl, state, lastLoginAt, lastIp, lastDevice, endedAt, endReason }], onlineKnown }` 관리자 페이지 '사용자' 탭 (2026-12-17). state: `online` 접속 중 / `signed_in` 로그인은 남아 있음 / `out` / `unknown` 90일 안에 기록 없음. `onlineKnown: false` = 실시간 서버가 답을 못 함 | 403 |
| GET | `/api/admin/users/:userId/sessions` | — | `{ user, onlineKnown, logs: [{ id, at, result, ip, device, endedAt, endReason }], trusted: [...] }` 최근 성공 · 실패 30개 + 기억된 브라우저 (2026-12-18) | 403 / 404 |
| DELETE | `/api/admin/users/:userId/trusted-browsers/:id` · `/api/admin/users/:userId/trusted-browsers` | — | `{ ok }` · `{ removed }` 기억된 브라우저 해제 (다음 로그인 때 다시 2차 인증) + 관리자 작업 기록 `trust_revoke` (2026-12-18) | 403 관리자 계정은 최종 관리자만 / 404 |
| POST | `/api/admin/users/:userId/logout` | — | `{ ok }` 강제 로그아웃 (열린 화면을 바로 닫고 토큰 무효. 다시 로그인은 가능) + 관리자 작업 기록 | 400 나 자신 / 403 관리자 계정은 최종 관리자만 / 404 / 409 그사이 다시 로그인함 |
| POST | `/api/admin/ops/chat-flags/:id/review` | `{ result: 'ok' \| 'warn' \| 'critical', note }` | `{ ok }` 대시보드 '채팅에서 확인할 것'의 '확인하기' 창 (2026-12-18, 0026). 정상(문제 없음 · 잘못 걸림) · 주의 · 경고 중 하나 + 사유(1~200자)를 적으면 처리 끝: state 가 확인 중(`new`)에서 그 값으로, 사유 · 처리한 사람 · 때 기록 + 관리자 작업 기록(`chat_flag`, 결과 · 사유 포함). 대시보드(`GET /api/admin/ops` 의 `chatFlags`)에는 확인 중인 것만 최근 6개, `chatFlagsOpen` = 확인 중 전체 수 | 400 결과 · 사유 없음 / 403 / 409 없거나 이미 확인함 |
| POST | `/api/admin/ops/reports/:id/handle` | `{ state: 'doing' \| 'done', reply }` | `{ ok }` 대시보드 '오류 신고'의 '처리하기' 창 (2026-12-18, 0028). 처리 중 / 처리 완료 + 답변(1~500자, 보낸 사람이 설정 › 문제 신고에서 봄). 처리 완료면 보낸 사람에게 `ops-report:done` 알림 + '새 답변' 표시, 대시보드 목록(`GET /api/admin/ops` 의 `reports` = 처리 완료 전인 것만)에서 빠짐. 관리자 작업 기록 `ops_report` | 400 상태 · 답변 없음 / 403 / 409 없거나 이미 처리 완료 |
| GET | `/api/admin/banned-words` | — | `{ words: [{ word, source: 'default' \| 'custom', on }] }` 금칙어 목록 (2026-12-18). 채팅 글을 보내거나 고칠 때 검사해서, 걸려도 보내기는 막지 않고 `ops_chat_flags`(kind `profanity`, 사유에 걸린 낱말만 · 본문은 저장 안 함)에 기록. 낱말 사이 숫자 · 기호는 무시, 띄어쓰기는 넘지 않음 | 403 |
| POST | `/api/admin/banned-words` | `{ word }` (띄어쓰기 없이 1~20자) | 201 `{ word }` 더하기. 기본 목록에서 뺐던 낱말이면 다시 켜기. 관리자 작업 기록(`banned_word`). 1분 안에 반영 | 400 / 403 / 409 이미 있음 |
| DELETE | `/api/admin/banned-words/:word` | — | `{ word }` 빼기 (기본 목록 낱말은 꺼 두기) + 관리자 작업 기록 | 403 / 404 / 409 이미 뺌 |
| GET | `/api/admin/google-expiry` | — | `{ days, connected }` 구글 연결 유지기간(`null` = 무제한, 처음 상태) · 지금 연결된 사람 수 (DB `0018_google_expiry.sql`) | 403 |
| GET | `/api/admin/google-expiry/preview?days=` | — | `{ connected, expiring, docs }` 이 기간으로 저장하면 바로 끊기는 사람 수 · 그 사람들이 만든 구글 문서 수 | 400 / 403 |
| PUT | `/api/admin/google-expiry` | `{ days }` 1~3650 정수 또는 `null` | `{ days, expired }` 저장하고 이미 지난 연결은 바로 끊음. 이후는 예약 실행(2시간마다). 끊긴 사람에게 `google:lost` | 400 / 403 |
| GET | `/api/admin/departments` | — | `{ departments: [{ id, name, sortOrder, people }] }` 부서 + 인원 (관리자 페이지 '조직' 탭) | 403 |
| POST | `/api/admin/departments` | `{ name }` (1~30자) | 201 `{ department }` 맨 뒤에. 모두에게 `departments:changed` | 400 / 409 이미 있음 |
| PUT | `/api/admin/departments/order` | `{ ids: [부서 id …] }` | `{ ok }` 보이는 순서. `departments:changed` | 400 |
| PUT | `/api/admin/departments/:id` | `{ name }` | `{ department }` 이름 바꾸기 — 사람 · 부서방 · 드라이브 권한 · 공지 … 는 DB CASCADE, 부서방 이름도 바꿈. 그 부서 사람마다 `user:updated` + `departments:changed` | 400 / 404 / 409 이미 있는 이름 |
| DELETE | `/api/admin/departments/:id` | — | `{ ok }` **사람이 없는 부서만** (그 부서 공지 · 결재 규칙 · 드라이브 부서 권한 · 일정 공유도 CASCADE 로 지워짐). `departments:changed` | 404 / 409 사람이 있음 |
| GET | `/api/admin/positions` | — | `{ positions: [{ id, name, level, sortOrder, people }] }` 직책 목록 (DB `0014_positions.sql`). level: `'사원'` 팀원 / `'팀장'` 팀장급 | 403 |
| POST | `/api/admin/positions` | `{ name, level }` | **최종 관리자만** 201 `{ position }` 맨 뒤에. 모두에게 `positions:changed` | 403 / 400 / 409 이미 있음 |
| PUT | `/api/admin/positions/order` | `{ ids }` | **최종 관리자만** `{ ok }` | 403 / 400 |
| PUT | `/api/admin/positions/:id` | `{ name?, level? }` | **최종 관리자만** `{ position }` 이름은 사람의 `title` 까지 CASCADE, 구분을 바꾸면 그 직책인 사람의 `position` 도. 그 사람들에게 `user:updated` | 403 / 400 / 404 / 409 |
| DELETE | `/api/admin/positions/:id` | — | **최종 관리자만** `{ ok }` 그 직책인 사람이 없을 때만 | 403 / 404 / 409 사람이 있음 |
| GET | `/api/admin/logs/:kind?offset&limit&q` | — | `{ logs: [{ id, at, who, action, target, detail }], more }` 최근부터. kind: `admin` 관리자 작업(`admin_audit`, 0013) · `drive` 드라이브 활동(`file_activity`) · `work` 결재 처리 이력 + 공문 자동 기록 · `login` 로그인 성공(`login_logs`, 0020) + 실패(`ops_login_failures`). 관리자 작업(권한 · 직책 · 부서 · 임시 비밀번호 · 부서 관리 · 데이터 정리 · 강제 로그아웃)은 모두 `admin_audit` 에 남음 | 404 없는 종류 |
| GET | `/api/admin/data` | — | **최종 관리자만** `{ db: { bytes }, storage: { bytes, files, trashed, maxBytes, writesToday, maxWritesPerDay }, tables: [{ name, label, area, rows }] }` (DB 크기는 D1 응답의 `size_after`) | 403 |
| GET | `/api/admin/data/tables/:name?offset&limit&q` | — | **최종 관리자만**, 읽기 전용 `{ table, label, columns: [{ name, type, hidden }], rows, total }` 최근 줄부터. 비밀 칸(해시 · 토큰 · 비밀 주소)은 `•••`, 본인만 보는 연락처(핸드폰 · 구글 메일)는 `(본인만)`, 서명 이미지는 `(이미지)` | 403 / 404 없는 표 |
| GET | `/api/admin/data/cleanups` | — | **최종 관리자만** `{ cleanups: [{ key, label, desc, count }] }` 정해 둔 정리 작업 (`admin.data.js` CLEANUPS) | 403 |
| POST | `/api/admin/data/cleanups/:key` | — | **최종 관리자만** `{ label, deleted }` 실행 + 관리자 작업 기록 | 403 / 404 |

## 입력 규칙
- `username`: 영어 소문자·숫자·`_` 4~20자, 중복 불가
- `password`: 6~100자 (DB에는 PBKDF2 해시로 저장)
- `workEmail`·`googleEmail`: 사람마다 달라야 함 — 대소문자 무시, 남의 회사 메일을 내 구글 메일로 넣는 것도 안 됨 (내 두 칸끼리는 같아도 됨). DB 에도 `lower()` 고유 인덱스 (0011)
- `nickname`: 1~20자 · `department`: 선택, 50자 이하 (회원가입·프로필 수정 공통, `modules/users/users.rules.js`)

## 공유 드라이브 API (9·10단계, 서명 주소 내려받기 말고는 모두 로그인 필요)

| 메서드 | 주소 | 보내는 값 | 받는 값 | 오류 |
|---|---|---|---|---|
| GET | `/api/drive/tree` | — | `{ canCreateRoot, folders: [{ id, parentId, name, locked, level }] }` (내가 볼 수 있는 것만, 위 폴더를 못 보면 parentId=null 로 맨 위에) | — |
| GET | `/api/drive/folders/:id/contents` | `:id` = 폴더 id 또는 `root` | `{ folder, path, folders, files, myLevel, canCreateHere }` (보기) | 404 못 봄 |
| GET | `/api/drive/folders/:id/permissions` | — | `{ folder: { inherit, botEnabled, … }, grants, inherited, myLevel }` (관리) | 403, 404 |
| PUT | `/api/drive/folders/:id/permissions` | `{ inherit, botEnabled, grants: [{ type: 'user'\|'department'\|'all', userId?, department?, level: 'view'\|'edit'\|'manage' }] }` 통째로 바꿈 | 위와 같음 | 400 내 관리 권한이 없어짐·없는 사람/부서, 403 |
| POST | `/api/drive/folders` | `{ parentId: null\|id, name }` (1~100자, `/ \` 금지, 같은 위치 같은 이름 금지) | `201 { folder }` | 400 이름 규칙, 404 위 폴더 없음, 409 이름 겹침 |
| PATCH | `/api/drive/folders/:id` | `{ name?, parentId? }` (`parentId: null` = 맨 위로) | `{ folder }` | 400 자기 안으로 옮기기, 404, 409 이름 겹침 |
| DELETE | `/api/drive/folders/:id` | — | `{ ok }` → 휴지통 (아래 폴더·파일도 같이 숨겨짐) | 404 |
| POST | `/api/drive/folders/:id/files` | 본문 = **파일 하나 그대로**, 머리글 `X-File-Name`(encodeURIComponent 한 이름)·`Content-Type`. 여러 개는 화면이 하나씩 차례로 (하나 50MB) | `201 { files: [{ id, name, size, version }] }` (`version` = 봇 글 보낼 때 쓰는 판) | 400 실행 파일, 404 폴더 없음, 411 크기 모름, 413 너무 큼 |
| GET | `/api/drive/search?q=&from=&to=&folderId=&kind=&limit=` | 모두 선택. `q` 이름에 든 글자(100자), `from`·`to` 바뀐 날 `YYYY-MM-DD`(한국 시간, 둘 다 포함), `folderId` 이 폴더와 하위 폴더, `kind` `doc`·`sheet`·`slides`·`pdf`·`image`·`video`·`audio`·`archive`·`code`·`text`, `limit` 1~50 (기본 20) | `{ files: [file + folderName], total }` 최근에 바뀐 순, **내가 볼 수 있는 폴더의 파일만** (챗봇 확장 — 봇 "파일 찾아줘"도 이걸 씀). 내용 검색은 아님 | 400 값 모양, 404 못 보는 폴더 |
| GET | `/api/drive/files/:id` | — | `{ file: { id, name, size, updatedAt, folderId, folderName } }` (보기) — 채팅 파일 카드 (11단계). **보는 사람 권한**으로 확인 | 404 (못 보거나 지워짐 → 화면은 🔒) |
| POST | `/api/drive/files/:id/link` | `{ inline? }` | `{ url: '/api/drive/download/<표>', expiresIn: 60 }` (보기) | 404 |
| PUT | `/api/drive/files/:id/content` 🧪 | 본문 = 새 내용 그대로, 머리글 `X-Base-Version` | `{ file: { id, size, updatedAt, version } }` (편집) — 편집기 시험판 A. `X-Base-Version` 은 내려받기 응답 머리글 `X-File-Version` | 400·403·404·409(누가 먼저 저장)·413 |
| GET | `/api/drive/download/:token` | — (로그인 헤더 없이) | 파일 (`attachment`, `nosniff`, `no-store`, `CSP sandbox`). `inline` 이면 그림·PDF·글만 원래 형식, 나머지는 `application/octet-stream`. 🧪 머리글 `X-File-Version`(내용 판 — 편집기가 저장할 때 씀). 받는 순간 권한을 다시 확인, 다 보낸 뒤 기록 (`inline` 은 화면 안에서 보기라 기록 안 함) | 410 만료·잘못된 표, 404 권한 없어짐·파일 없음 |
| PATCH | `/api/drive/files/:id` | `{ name?, folderId? }` | `{ file }` | 400 이름 규칙·실행 파일 확장자로 바꾸기, 404 |
| DELETE | `/api/drive/files/:id` | — | `{ ok }` → 휴지통 | 404 |
| GET | `/api/drive/trash` | — | `{ folders, files }` (직접 지운 것만, `from` = 원래 위치) | — |
| POST | `/api/drive/trash/folders\|files/:id/restore` | — | `{ ok }` | 409 위 폴더가 휴지통에 있음·이름 겹침 |
| DELETE | `/api/drive/trash/folders\|files/:id` | — | `{ ok }` 영구 삭제 (폴더면 아래 전부, 디스크 파일까지) | 404 휴지통에 없음 |
| POST | `/api/drive/trash/restore-all` | — | `{ done, failed, remaining }` 모두 복원 (편집 권한 있는 것만, 한 번에 15개 — `remaining > 0` 이면 다시 부름) | — |
| DELETE | `/api/drive/trash` | — | `{ done, failed, remaining }` 휴지통 비우기 (관리 권한 있는 것만 영구 삭제, 한 번에 15개) | — |

- file 모양: `{ id, folderId, name, mimeType, size, createdAt, updatedAt, uploadedBy: { id, nickname } }`
- 바뀔 때마다 소켓 `drive:changed` (내용 없음 — 못 보는 폴더 정보가 새지 않게) → 화면이 다시 불러와서 각자 볼 수 있는 것만 받음
- 모든 동작은 `file_activity` 표에 기록 (누가, 무엇을, 언제)
- 파일은 **R2** `teamtalk-files` 버킷의 `<무작위 32자>` 키로 저장하고 원래 이름은 DB에만 둔다 (Workers CPU 10ms 때문에 multipart 를 풀지 않고 본문을 R2 로 바로 흘려 넣음)
- 실행 파일(exe·msi·bat·cmd·ps1·vbs·js·hta·lnk·reg·jar·apk·dmg·sh 등)은 **올리기와 이름 바꾸기 둘 다** 막는다. 끝의 점·공백은 지운다(`a.exe.` 우회 방지), 이름은 NFC로 맞춘다
- 폴더 트리를 바꾸는 작업(만들기·옮기기·휴지통·복원·영구 삭제)은 DB 이름 잠금(`GET_LOCK`)으로 한 번에 하나씩 → 이름 중복·순환 방지
- 영구 삭제는 파일 → 가장 깊은 폴더부터 한 단계씩 지운다 (MySQL CASCADE 15단계 제한 때문)
- **권한 (10단계)**: 등급 view 보기 < edit 편집 < manage 관리, 대상 사람·부서·전체. 이 폴더부터 위로 올라가며 나에게 해당하는 줄 중 가장 높은 등급 (상속을 끊은 폴더 🔒 에서 멈춤). 관리자(role=admin)는 어디서나 관리
  - 보기: 목록·내려받기 / 편집: + 올리기·폴더 만들기·이름 바꾸기·옮기기(옮길 곳도 편집)·휴지통·복원 / 관리: + 권한 바꾸기·영구 삭제
  - 볼 수 없는 폴더·파일은 **404** (있는지도 알려 주지 않음), 등급이 모자라면 **403**
  - 맨 위 폴더 만들기·맨 위로 옮기기는 관리자만. 폴더를 만든 사람은 그 폴더의 관리자가 된다
  - 휴지통은 그 자리에 편집 권한이 있는 것만 보이고, `canPurge` = 관리 권한
  - 권한 계산·확인은 모두 `server/src/modules/drive/permissions.js` (`rankIn`, `assertCan`)

## 프로필 사진 규칙
- `avatarUrl`: 없으면 `null` → 화면은 이름 첫 글자 + id별 색으로 그림
- 서버는 파일 앞부분(매직 넘버)으로 JPG·PNG·WEBP인지 확인한다. 파일 이름·`Content-Type`은 믿지 않는다
- 파일 이름은 서버가 정한다 (`<사용자 id>-<무작위>.jpg`). 바꿀 때마다 주소가 달라져 브라우저 캐시 문제가 없고, 예전 파일은 지운다
- 저장 위치 R2 `avatars/…`, 주소 `/uploads/avatars/…` (Worker 가 R2 에서 꺼내 줌, 개발 중엔 Vite 프록시가 넘김). `X-Content-Type-Options: nosniff`로 내려준다

## message 모양

```json
{
  "id": 3, "roomId": 2, "type": "text", "content": "안녕하세요 👋", "metadata": null,
  "createdAt": "2026-11-27 13:19:58",
  "editedAt": null, "deletedAt": null,
  "reactions": [{ "emoji": "👍", "userIds": [2, 3] }],
  "user": { "id": 1, "nickname": "김테스트", "department": "개발팀", "role": "user", "avatarUrl": null }
}
```

- `type`: `text` 일반 글, `system` 입장·퇴장 안내 (`user`가 `null`), `file` 파일 카드(11단계, `metadata: { fileId }`), `bot` 봇 답(12단계). 확장: `vacation` 등 + `metadata`
- `bot`: `user` 는 봇 계정(`role: 'bot'`), `metadata: { sources: [파일 id…], mode, replyTo }` — `mode`: `ai` AI 답 / `search` AI 키 없이 찾은 문서만 / `none` 못 찾음 / `notice` 안내 / `hello` 인사. 출처 카드는 보는 사람 권한으로 다시 확인 (못 보면 🔒)
- `editedAt`: 수정했으면 시각 (화면에 "(수정됨)")
- `deletedAt`: 지웠으면 시각. 이때 `content`는 `""`, `metadata`·`reactions`는 비어 있음 (행은 남겨서 읽음 책갈피·순서가 안 꼬임)
- `reactions`: 반응별로 누른 사람 id, 먼저 누른 순서. 쓸 수 있는 반응은 👍 ❤️ 😂 😮 😢 🙏 (서버 `REACTION_EMOJIS`와 화면 `reactions.js`가 같아야 함)
- 메시지 보내기·수정·삭제·반응은 REST가 아니라 소켓 ([소켓 이벤트](소켓-이벤트.md))

## 채팅방 규칙
- 공개 그룹 방(`type = 'group'`): 목록에 모든 그룹 방이 보이고, 방에 들어가면 자동으로 참여돼요.
- 봇 1:1 방(`type = 'bot'`, 12단계): 사람마다 하나, 주인만 보임 (남의 봇 방은 404). 나갈 수 없어요.
- 방을 만든 사람은 자동으로 참여해요 (방 만들기 + 참여를 트랜잭션으로 묶음).
- 처음 참여하거나 나가면 `system` 메시지("○○님이 들어왔어요.")가 저장되고 방에 전달돼요.

## 읽음·안 읽은 개수 규칙
- 방 참여자마다 **책갈피** `room_members.last_read_message_id` = 어디까지 읽었는지 (메시지 id)
- **안 읽은 개수** (방 목록 배지) = 내 책갈피보다 뒤에 온, 남이 보낸 일반 메시지 수 (`system`·지운 글 제외, 보낸 사람이 탈퇴한 글은 포함)
- **메시지 옆 숫자** (카톡식) = 보낸 사람을 뺀 참여자 중 책갈피가 그 메시지보다 앞인 사람 수 → 화면에서 `members`로 계산
- 처음 참여하면 책갈피 = 그 방의 마지막 메시지 → 들어오기 전 메시지는 "안 읽음"으로 세지 않음
- 메시지를 보내면 보낸 사람의 책갈피도 그 메시지로 이동
- **읽은 사람 창** = 보낸 사람을 뺀 참여자 중 책갈피가 그 메시지 이상인 사람. 메시지가 온 뒤 들어온 사람(`joinedAt`이 더 늦음)은 뺀다 (서버 요청 없이 화면의 `members`로 계산)

## AI 봇 규칙 (12단계)
- 질문: 봇 1:1 방의 모든 글, 다른 방에서 `@봇 …` 으로 시작하는 글 (`message:send` 그대로). 답은 봇이 `type: 'bot'` 메시지로 방에 보냄. 다른 방(단체 · 부서 · 1:1)의 `@봇` 은 🤖 와 같은 **업무 도우미**, 답 · 확인 카드는 **부른 사람에게만** (`bot:reply`, 2026-12-14 — 방에 공개하면 개인 결재 · 일정이 보여서. 공유는 [방에 공유])
- 읽는 문서: **봇 허용 폴더**(폴더 권한 창의 스위치, 하위 폴더도 포함·🔒 상속 끊은 폴더는 따로) 중
  - 봇 1:1 방 → **묻는 사람이 볼 수 있는** 폴더
  - 단체방 → **모든 직원이 볼 수 있는**(전체 보기 권한) 폴더만 (단체방은 누구나 들어와 지난 대화를 볼 수 있어서)
- 글 뽑기: **브라우저**가 함 (txt·md·csv·json·pdf·docx·xlsx·pptx, `client/src/bot/extractText.js`) — 파일을 올리거나 편집기로 저장할 때, 드라이브·봇 방을 열 때 `GET /api/bot/pending` 의 파일을 읽어 `PUT /api/bot/index/:id`. 서버(Worker)는 CPU 10ms 라서 PDF·엑셀 해석을 못 함
  - 남이 가짜 글을 보내 봇 답을 바꾸지 못하게 **그 폴더 편집 권한** + 지금 판(`version`)일 때만 받음
- 찾기: 800자 조각으로 `file_chunks` 에 저장 → 3글자 이상 낱말은 FTS5 trigram 색인, 2글자 낱말(연차·휴가)은 글자 포함(LIKE)으로 찾고 낱말 빈도로 점수. 드라이브가 바뀔 때마다 봇 허용을 끄거나 휴지통에 넣은 파일의 조각을 지움
- 답: 찾은 조각 최대 6개 + 질문을 Claude 에게 (Worker 비밀 값 `ANTHROPIC_API_KEY`, 설정 `BOT_MODEL`, `BOT_EFFORT` — 로컬은 `worker/.dev.vars`). 문서에 없는 내용은 "찾지 못했어요". 출처는 Claude 인용(citations)으로 실제 쓴 문서만
- 키가 없으면 AI 없이 찾은 문서 앞부분만 보여 줌
- 사람마다 10분에 20번, 한 번에 하나씩 (업무 도우미·문서 질문 합쳐서). 외부 전송: Claude 면 질문과 찾은 조각만 Anthropic 으로, Gemma 면 Cloudflare Workers AI 로

## 챗봇 확장: 업무 도우미 (DB 변경 없음)
- **AI 두 가지**: Gemma(Workers AI `@cf/google/gemma-4-26b-a4b-it`, 바인딩 `AI`) / Claude(`ANTHROPIC_API_KEY`). `BOT_PROVIDER`(`gemma`·`claude`)로 고르고, 안 고르면 AI 바인딩이 있으면 Gemma, 없고 키가 있으면 Claude (`worker/src/env.js`, 바꿀 때는 `.dev.vars`·`wrangler secret put`). 둘 다 없으면 AI 없이 문서 찾기만
  - 문서 답 출처: Claude 는 인용(citations), Gemma 는 문서 번호를 답 끝 줄 "출처: 1, 3" 으로 받아 출처 카드
  - 로컬 `wrangler dev` 에서도 AI 호출은 실제 Cloudflare 로 가서 사용량이 깎임 (`wrangler login` 필요)
  - 로그인 없이 켜려면 `npm run dev:local` (`--local` + `BOT_PROVIDER=none`): AI 만 꺼지고 봇은 찾은 문서만. `BOT_PROVIDER` 에 `none` 을 넣으면 배포에서도 AI 를 끌 수 있음
- **하루 상한 (Gemma)**: 무료 1만 뉴런/일. `AI_DAILY_NEURONS`(기본 9500)만큼 쓰면 그날(UTC 0시 = 한국 오전 9시까지)은 AI 기능을 끄고 문서 찾기만. Cloudflare 가 4006(무료 한도 다 씀)으로 거절해도 같은 처리. 기록은 실시간 Durable Object 의 내장 저장소 (`modules/bot/budget.js`, 토큰 수 → 뉴런 환산)
- **어디서**: 봇 1:1 방 (질문·답이 메시지로 남음) / 1:1·단체·부서방에서 입력칸의 🤖 를 켜고 보내면 **나만 보는 질문** (소켓 `bot:ask` → `bot:reply`, DB 에 안 남고 이 탭 sessionStorage 에만). 나만 보는 답은 [📢 방에 공유]로 봇 메시지로 남길 수 있음 (`bot:share`, 서명된 내용 그대로)
- **도구**: `worker/src/modules/bot/tools/` 에 기능마다 `registerTool({ name, description, params, write, final, confirm, run })`. 새 기능은 도구 하나 등록 + `tools/index.js` 에 import 한 줄. 지금 45개 (드라이브 찾기·폴더·파일·휴지통·영구 삭제·권한·구글 문서/공유, 캘린더·휴가·구글 캘린더, 방·메시지·카드·반응·대화 요약, 사람·부서·프로필, 문서 질문)
- **권한**: 도구는 새 로직 없이 **기존 REST API·소켓 처리 코드를 요청한 사람으로** 부름 (`modules/bot/internal.js` 의 `apiAs` = 서버 안에서 `/api` 호출, `socketAs` = `chat.handlers.js` 그대로). 그래서 로그인 확인·권한·활동 기록·실시간 알림·입력 규칙이 화면과 똑같음
- **확인**: 데이터가 바뀌는 도구(`write`)는 AI 가 불러도 바로 실행하지 않고 확인 카드 → [실행]을 눌러야 실행 (`bot:confirm`). 카드의 표는 서명(누가·어느 방·도구·값, 10분, 한 번만)이고, 실행할 때 권한을 다시 확인
- **파일 저장**: 봇에게 ➕ 로 파일을 붙이고 "드라이브에 저장해줘" → 봇에게는 이름·크기만 감 → 확인 → **파일을 가진 브라우저가 기존 `POST /api/drive/folders/:id/files` 로** 올림 (파일 하나 50MB, 실행 파일은 올리기 규칙대로 거절). 새로 고침하면 붙인 파일은 사라짐
- **파일 찾기**: `GET /api/drive/search` (이름·바뀐 날·폴더·종류). 파일 **내용** 검색은 지금처럼 봇 허용 폴더 문서만 (넓히기는 2단계)
- **휴가**: 휴가 신청·결재 저장소가 아직 없어서 "휴가 올려줘" 는 **캘린더 종일 일정**(🌴 이름 종류, 초록, 기본 공개 = 내 팀)으로 등록. 반차는 오전 09~13시·오후 14~18시. 종류·날짜가 빠지면 되물음. 결재는 전자결재에서 따로
- **대화 요약**: 기존 메시지 API 로 읽음 (참여한 방만). 범위 `unread` 안 읽은 것(기본, 없으면 최근 100개)·`today`·`date`·`recent`(최대 300개). 1만2천 자씩 나눠 요약 후 합침 (최대 4조각, 넘으면 최근 것만 — 답에 범위 표시)
- 대화 기억: 봇 방은 DB 의 최근 메시지, 나만 보는 질문은 실시간 객체 메모리 30분 (재시작되면 잊음)

## 구글 캘린더 연동 API (`/api/google`, 콜백 말고는 모두 로그인 필요)
사람마다 **자기 구글 캘린더**를 연결해요. 연결 방법 두 가지:

| 방법 | 조건 | 할 수 있는 것 |
|---|---|---|
| ① **주소로 연결** (ical) | 언제나 (설정 필요 없음) | 내 구글 일정 **보기**. TeamTalk 일정은 "Google 캘린더에 추가" 링크(구글 화면에서 본인이 저장) |
| ② **구글 계정으로 연결** (oauth) | 서버 `.env` 에 `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET` 이 있을 때만. 없으면 화면에 "현재 이용 불가" | 보기 + 회의실 예약·휴가를 **바로 추가** |

둘 다 연결돼 있으면 ② 를 써요.

| 요청 | 하는 일 | 응답 |
|---|---|---|
| `GET /api/google/status` | 연결 상태 | `{ configured, connected, mode: 'oauth'·'ical'·null, canAdd, email, connectedAt, account: { email, calendar, drive, ownedDocs } \| null }` — `account` 는 구글 계정 연결 (캘린더·드라이브 권한을 각각 받았는지) |
| `PUT /api/google/ical` | ① 주소로 연결 `{ url }` (한 번 받아 읽어 보고 저장) | `{ ok: true }` |
| `GET /api/google/auth-url?back=` | ② 구글 허락 화면 주소 (설정 없으면 503). `back`: 끝나고 돌아갈 화면 — `/w/calendar` 또는 `/drive/3?file=9` 모양만 (없으면 캘린더) | `{ url }` |
| `GET /api/google/callback?code&state` | ② 구글이 돌려보내는 곳 (로그인 표 없음, `state` 로 사람·돌아갈 화면 확인) | `<back>?google=connected·denied·scope·expired·error` 로 이동 |
| `DELETE /api/google` | 연결 끊기 (두 방법 모두, ② 는 구글 쪽 허락도 취소) | `{ ok: true }` |
| `GET /api/google/lost` | 본인이 끊지 않았는데 끊긴 연결 알림 | `{ lost: { email, reason: 'expired'·'revoked', lostAt } \| null }` — `expired` 관리자가 정한 유지기간이 지남, `revoked` 구글 쪽에서 끊김 |
| `DELETE /api/google/lost` | 그 알림 닫기 (다시 연결해도 지워짐) | `{ ok: true }` |
| `GET /api/google/events?from=YYYY-MM-DD&to=YYYY-MM-DD` | 내 일정 (최대 62일) | ② `{ mode: 'oauth', events: [{ id, date, time('HH:MM'·'종일'), end, title, location, link, allDay, fromTeamTalk, (여러 날 종일만) spanKey, spanStart, spanEnd(포함) }] }` — 여러 날 종일 일정은 날짜마다 한 줄씩, 같은 spanKey 로 달력에서 한 막대로 이어 그림 / ① `{ mode: 'ical', feed: '/api/google/ical-feed' }` → 화면이 feed 를 받아 같은 모양으로 해석 |
| `GET /api/google/ical-feed` | ① 만: `.ics` 파일 그대로 (`text/calendar`, 5MB 까지) | 브라우저가 `ical.js` 로 해석 (`client/src/google/icalFeed.js`) |
| `GET /api/google/holidays` | 대한민국 공휴일 `.ics` 그대로 (구글 공개 공휴일 캘린더, 구글 연결 없어도 됨, 브라우저가 하루 저장) | 브라우저가 설명이 "공휴일"인 것만 골라 씀 (`client/src/calendar/holidays.js`) |
| `POST /api/google/events` | ② 만: 일정 추가 `{ title, date, allDay, endDate }` 또는 `{ title, date, start, end }` (+ `location`, `description`) | `201 { event }` |

- 오류는 `{ message, code }`. `google_reconnect`(409) 다시 연결 / `google_not_connected`(409) / `google_not_configured`(503, ② 설정 없음) / `feed_not_found`·`feed_invalid`(400, 주소 문제) / `google_unreachable`(502)
- ① 주소: `https://calendar.google.com/calendar/ical/…/private-…/basic.ics` 모양만 받아요 (서버가 그 주소로 요청을 보내므로 다른 주소는 거절 — SSRF 막기). 넘겨주기 안 따라감, 5MB 까지. 서버는 받아 넘겨주기만 하고(CPU 10ms), 반복 일정·빠진 날·바뀐 회차는 **브라우저**가 `ical.js` 로 펼쳐요 (5분 동안 다시 받지 않음)
- ① 주소는 아는 사람 누구나 그 캘린더를 볼 수 있는 값이라 `calendar_feeds` 표에 **잠가서** 저장하고 화면으로 돌려주지 않아요
- ② 허락 범위: `openid email` + `calendar.events` (일정 보기·추가만) + `drive.file` (TeamTalk 이 만든 구글 문서만 — 사용자의 다른 구글 파일은 못 봄). 허락 화면에서 하나만 체크해도 연결되고, 기능마다 받은 범위를 확인해요. refresh token 은 `google_accounts` 표에 잠가서(AES-256-GCM, 열쇠는 `GOOGLE_TOKEN_KEY` 또는 `JWT_SECRET` 에서 만듦), access token 은 Worker 메모리에만
- ② `state` 는 로그인 표와 다른 열쇠로 서명 (10분). 주소창에 남아도 로그인 표로 쓸 수 없음
- ② 구글 앱이 "테스트" 상태면 콘솔에 등록한 **테스트 사용자**만 연결할 수 있고 **7일 뒤 만료**돼요

## 캘린더 API (`/api/calendar`, 모두 로그인 필요)
| 요청 | 하는 일 | 응답 |
|---|---|---|
| `GET /api/calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD` | 그 기간에 걸친 일정 (최대 62일): 내 일정 + 나에게 공개된 남의 일정 | `{ events: [{ id, title, date, endDate, allDay, start, end, color, memo, visibility, owner: { id, nickname, department }, mine, updatedAt, (내 일정만) shareUsers: [{ id, nickname, department }], shareTeams: [부서 이름] }] }` |
| `POST /api/calendar/events` | 일정 추가 | `201 { event }` |
| `PATCH /api/calendar/events/:id` | 일정 수정 (전체를 다시 보냄) | `{ event }` |
| `DELETE /api/calendar/events/:id` | 일정 삭제 | `{ ok: true }` |

- 일정 보내는 값: `{ title(1~100자), date, allDay, endDate(포함·최대 1년, 비우면 date) + 종일이 아니면 start·end('HH:MM', 같은 날이면 end > start, 여러 날이면 시작 날 start ~ 끝 날 end), color, memo(500자), visibility, shareUsers?, shareTeams? }`
- 공개 범위 `visibility`: `private`(나만, 기본) / `people`(고른 직원, `shareUsers: [id]` 1~50명, 나 자신·봇 제외) / `teams`(고른 팀에 **지금** 속한 사람, `shareTeams: [부서 이름]` 1~20개) / `all`(전체). 표: `calendar_event_users`·`calendar_event_departments`
- 남의 일정은 `mine: false` 로 오고 화면에서 보기만 돼요. 누구에게 공개했는지(`shareUsers`·`shareTeams`)는 만든 사람에게만 보내요
- 색: `red orange yellow green teal sky blue purple pink brown gray` 중 하나 (기본 blue). 목록은 서버 `modules/calendar/calendar.rules.js` 와 화면 `calendar/calendarOptions.js` 에 같이 있음 (바꿀 때 둘 다)
- 고치기·지우기는 공개 범위와 상관없이 **만든 사람만** (남의 일정은 404). 한 사람당 일정 5000개까지
- 실시간: 바뀌면 볼 수 있는 사람들에게 소켓 `calendar:changed` → 새로고침 없이 반영 ([소켓 이벤트](소켓-이벤트.md)). 구글 주소 연결 일정은 서버가 5분마다 다시 받음
- 화면: 캘린더에서 날짜 칸을 누르면 그날 창(그날 일정 · 추가), 내 일정을 누르면 수정 창(삭제는 한 번 더 확인). 남의 공유 일정은 "이름 · 제목"으로 연하게. 홈 "오늘 일정"에도 보임. 새 일정 창에서 "내 Google 캘린더에도 추가" (구글 계정 연결이면 바로, 주소 연결이면 저장 뒤 추가 링크)
- **AI 봇에서 쓰기**: 실제 처리는 `modules/calendar/calendar.service.js` 의 `listEvents / getEvent / createEvent / updateEvent / deleteEvent(userId, …)`. REST 와 같은 함수라 봇 도구(tool)로 그대로 연결하면 돼요. `userId` 는 **질문한 사람**으로 넘겨서 봇도 그 사람이 볼 수 있는 일정만 보고 그 사람 일정만 고치게 하고, 수정·삭제는 봇이 바로 하지 말고 "확인 카드 → 사람이 누르면 실행"으로

## 공지 API (`/api/notices`, 모두 로그인 필요) — 시연 데이터 → 실제 저장 (DB `0006_notices.sql` — 공지·읽음·첨부·★ 중요 표시, id 는 AUTOINCREMENT 라 지운 번호를 다시 쓰지 않음)

| 메서드 | 주소 | 보내는 값 | 받는 값 | 오류 |
|---|---|---|---|---|
| GET | `/api/notices?q=&offset=&limit=` | — | `{ notices: [notice], total, unread, canWrite: { all, departments } }` 고정 먼저 최신순, **내가 볼 수 있는 것만**. `q`: 제목·내용·쓴 사람 이름 검색(띄어 쓴 단어 모두 포함), `limit` 1~100(기본 100), `total` 조건에 맞는 전체 수, `unread` 내가 대상인데 안 읽은 전체 수(검색과 무관) | — |
| GET | `/api/notices/events?from=&to=` | — | `{ events: [{ id, title, scope, department, must, read, eventDate, eventStart, eventEnd }] }` 캘린더용: 그 기간에 **일시가 있는** 공지 중 내가 대상이거나 내가 쓴 것 (관리자도 남의 부서 공지는 빼고), 62일까지 | 400 범위 |
| GET | `/api/notices/:id` | — | `{ notice }` — 쓴 사람·관리자면 `readers: { read: [{ id, nickname, department, readAt }], unread: [{ id, nickname, department }] }` 도 | 404 없거나 못 봄 |
| POST | `/api/notices` | `{ scope: 'all'\|'department', department?, title, body, must, pinned, fileIds, eventDate?, eventStart?, eventEnd? }` 일시(선택): `YYYY-MM-DD`, 시작 없으면 종일, 끝은 시작보다 뒤 | 201 `{ notice }` | 400 값 / 403 권한 |
| PATCH | `/api/notices/:id` | 위와 같음 (전체를 다시 보냄) | `{ notice }` | 403 쓴 사람·관리자 아님 |
| DELETE | `/api/notices/:id` | — | `{ ok }` (읽음·첨부 기록도 같이 지움, 드라이브 파일은 그대로) | 403 |
| POST | `/api/notices/:id/read` | — | `{ ok }` 공지를 열면 화면이 부름 | 404 |
| POST | `/api/notices/:id/remind` | — | `{ sent }` 안 읽은 사람(쓴 사람 빼고)에게 `notice:remind` | 403 / 429 같은 공지 10분에 한 번 |
| PUT | `/api/notices/:id/star` | `{ on: true\|false }` | `{ starred }` 내 ★ 중요 표시 (사람마다 따로, 나만 보임 — 공지 화면에서 읽은 뒤에도 크게). 공지마다 `starred` 로 내려감 | 404 |

- `notice` = `{ id, scope, department, title, body, must, pinned, author: { id, nickname, department } | null, createdAt, updatedAt, remindedAt, forMe, read, readCount, total, fileIds, canEdit }`
  - `forMe` 내가 대상인지, `read` 내가 읽었는지 (사이드바·홈의 안 읽은 수 = `forMe && !read`)
  - `readCount / total` 은 **대상(전체 직원 또는 그 부서) 기준** (봇 계정 빼고, 대상 밖 관리자가 열어 본 것은 안 셈)
- **권한**: 전체 공지는 관리자만 / 부서 공지는 그 부서 사람(**최종 관리자만** 아무 부서 — 2026-12-17) / 고치기·지우기·다시 알리기는 쓴 사람·관리자 / 보기는 전체 공지 = 모두, 부서 공지 = 그 부서 + 쓴 사람 + 관리자 (못 보면 404)
- **첨부**: 드라이브 파일 id 5개까지. 붙일 때 쓰는 사람이 볼 수 있는 파일만 (400). 내보낼 때는 id 만 → 화면의 파일 카드가 **보는 사람 권한**으로 다시 확인 (못 보면 🔒). 파일을 영구 삭제하면 첨부에서도 빠짐
- 한도: 제목 80자, 내용 2000자
- 채팅 `/공지`: 공지로 저장한 뒤 그 방에 업무 카드 (`fields` 의 `공지번호` → 카드의 "공지 열기 →")
- 봇 도구 (`bot/tools/notices.js`): `list_notices`, `read_notice`(읽음 표시), `create_notice`·`remind_notice`(확인 카드)

## 전자결재 API (`/api/approvals`, 모두 로그인 필요) — 시연 데이터 → 실제 저장 (DB `0007_approval.sql` — 문서·결재선·처리 이력·서명·전결 규칙 + `users.position`)

받은 뒤 `cd worker && npm run db:migrate` 한 번 (안 하면 `users.position` 이 없어 로그인부터 오류). 시험 문서·직책은 `npm run seed:approvals` (서버 켠 채로, 로컬 DB 만).

| 메서드 | 주소 | 보내는 값 | 받는 값 | 오류 |
|---|---|---|---|---|
| GET | `/api/approvals?box=&q=&form=&from=&to=&drafter=&approver=&statuses=&offset=&limit=` | — | `{ docs: [doc], total }` 결재함 + 걸러내기 · 페이지 (`q` 제목 · 기안자 · 문서번호, `form` 양식, `from` · `to` 상신일, `drafter` 기안자 id, `approver` 결재선에 든 사람 id 또는 `turn`(지금 내 차례), `statuses` 상태 여러 개(쉼표), `limit` 기본 200 · 최대 200). 관리자는 진행 중 · 완료 · 반려 함에서 모든 문서(임시 빼고). `box`: `todo`(내 차례, 기본) · `mine`(내 기안, 임시 빼고) · `draft`(임시·회수) · `progress` · `done`(승인) · `rejected` — 뒤 셋은 내가 볼 수 있는 문서 중. 목록에는 서명 이미지 대신 `signature: true` | — |
| GET | `/api/approvals/facets?box=` | — | `{ drafters: [{ id, name, n }], approvers: [{ id, name, n }], statuses: [{ status, n }], myTurn }` 목록 머리줄 걸러내기에 고를 것 (그 결재함 안에서, 많은 순) | — |
| GET | `/api/approvals/counts` | — | `{ counts: { todo, mine, draft, progress, done, rejected } }` | — |
| GET | `/api/approvals/rules` | — | `{ rules: [{ id, label, forms, maxAmount, department, position }] }` 전결 규칙 (`forms` 에 `"*"` = 모든 양식, `maxAmount`·`department` 가 `null` 이면 상관없음). 처음엔 "팀장 전결" 하나 | — |
| GET | `/api/approvals/me/signature` | — | `{ image }` 내 서명 PNG data URL 또는 `null` | — |
| PUT | `/api/approvals/me/signature` | `{ image }` `data:image/png;base64,…` (30만 자까지) | `{ image }` | 400 PNG 아님·너무 큼 |
| DELETE | `/api/approvals/me/signature` | — | `{ image: null }` | — |
| GET | `/api/approvals/:docNo` | — | `{ doc }` (처리 이력의 서명 이미지까지) | 404 없거나 못 봄 |
| POST | `/api/approvals` | `{ form, title, values, line: [사람 id], submit?, roomId? }` `submit: true` 면 바로 상신, 아니면 임시 저장 | 201 `{ doc }` | 400 양식·제목·결재선 |
| PATCH | `/api/approvals/:docNo` | `{ title, values, line, roomId? }` (결재선은 통째로 다시) | `{ doc }` | 400 진행 중·끝난 문서 / 404 기안자 아님 / 409 |
| DELETE | `/api/approvals/:docNo` | — | `{ ok }` | 400 임시 문서만 / 404 |
| POST | `/api/approvals/:docNo/submit` | `{ roomId? }` | `{ doc }` 상신 (임시) · 재상신 (반려·회수) → 1차부터 다시 | 400 이미 상신·결재자 없음 / 404 / 409 |
| POST | `/api/approvals/:docNo/withdraw` | `{ comment? }` (300자) | `{ doc }` 회수 → 임시·회수 함, 고쳐서 재상신하면 1차부터. 기안자: 진행 중이면 언제든 (1차가 처리하기 전이면 사유 없이, 결재가 시작됐으면 사유 필수). 관리자: 남의 진행 중 문서도 강제 회수 (사유 필수, 이력에 `[관리자 강제 회수]`, 기안자 · 결재자에게 알림) | 400 진행 중 아님 · 사유 없음 / 404 / 409 |
| POST | `/api/approvals/:docNo/approve` | `{ comment?, useSignature? }` | `{ doc }` 승인, 마지막 결재자면 최종 승인 | 400 서명 없음 / 403 내 차례 아님 / 409 |
| POST | `/api/approvals/:docNo/delegate` | `{ comment, useSignature? }` 사유 필수 | `{ doc }` 전결 → 바로 승인, 뒤 결재자는 `skipped` | 400 사유 없음·마지막 결재자 / 403 차례 아님·규칙 없음 / 409 |
| POST | `/api/approvals/:docNo/reject` | `{ comment }` 의견 필수 | `{ doc }` 반려 | 400 의견 없음 / 403 / 409 |

- `doc` = `{ id: 문서번호(A-YYYYMMDD-001), form, title, drafter, drafterId, date, status, final, step, line: [기안자, 1차, 2차 …](이름), lineUsers: [{ id, name, dept, title }], skipped: [이름], values, roomId, updatedAt, history: [{ step, who, title, action, at, comment, signature?, rule? }], can: { edit, submit, remove, withdraw, approve, delegate, reject } }`
  - `status`: `임시` → (상신) `진행` → `승인`(`final`: `최종 승인` | `전결`) / `반려` / `회수` → (재상신) `진행` …
  - `step` 지금 차례 (1부터, 다 끝나면 결재선 수 + 1). `can` 은 서버가 판단한 **내가 지금 할 수 있는 것** → 화면은 버튼을 이것으로만 보여 줌
  - `form` 은 양식 키 12개 (`vacation` · `purchase` · `expense` …, 화면 `approval.js` 의 `FORMS` 와 같음). `values` 는 양식 입력값 그대로 (JSON 2만 자까지)
- **권한**
  - 보기: 기안자 + 결재선 사람 (임시·회수 문서는 기안자만). 그 밖의 사람에게는 404
  - 고치기·지우기·상신·회수: 기안자만
  - 승인·반려·전결: 지금 차례인 사람만
  - 전결: 내 직책·부서에 맞는 규칙이 있고 마지막 결재자가 아닐 때
- **결재선**: 1~5명. 나 · 같은 사람 두 번 · 없는 사람은 안 됨. 넣은 당시의 이름·부서·직책으로 저장
- **직책** `users.position`: `사원` | `팀장`, 비어 있으면 사원. 결재선 "내 팀장" 자동 채움과 전결에 씀. 고르는 화면은 아직 없음 (시험 계정은 seed 스크립트)
- **동시에 눌러도 한 번만**: "아직 그 상태·그 차례일 때만" 바꾸고, 그사이 바뀌었으면 409 → 화면이 다시 불러옴
- 휴가 신청이 끝까지 승인되면 기안자 캘린더에 종일 일정 (내 팀 공개, 초록)
- 한도: 제목 100자, 의견 300자
- 바뀌면 관련된 사람에게 소켓 `approval:changed` ([소켓 이벤트](소켓-이벤트.md))

## 회의실 예약 API (`/api/meetings`, 모두 로그인 필요) — 시연 데이터 → 실제 저장 (DB `0008_meetings.sql` — 회의실·예약·참석자, id 는 AUTOINCREMENT)

받은 뒤 `cd worker && npm run db:migrate` 한 번 (회의실 4개가 처음 값으로 들어감).

| 메서드 | 주소 | 보내는 값 | 받는 값 | 오류 |
|---|---|---|---|---|
| GET | `/api/meetings/rooms` | — | `{ rooms: [room], canManage }` (`canManage`: 관리자) | — |
| POST | `/api/meetings/rooms` | `{ name, location, capacity, equipment, open }` | 201 `{ room }` | 400 / 403 관리자 아님 / 409 같은 이름 |
| PATCH | `/api/meetings/rooms/:id` | 위와 같음 (전체를 다시) | `{ room }` | 400 / 403 / 404 / 409 |
| DELETE | `/api/meetings/rooms/:id` | — | `{ ok }` | 403 / 404 / 409 앞으로(오늘 포함) 예약이 있음 → "잠시 닫기"(`open: false`)를 쓰게 |
| GET | `/api/meetings?date=YYYY-MM-DD` | — | `{ bookings: [booking] }` 그날 모든 회의실 예약 (시간표, 누구나 봄) | 400 날짜 |
| GET | `/api/meetings/mine?from=&to=` | — | `{ bookings }` 내가 예약했거나 초대받은 것 (62일까지, 캘린더·홈) | 400 |
| GET | `/api/meetings/free?date=` | — | `{ rooms: [{ room, free: [[start, end]] }] }` 열린 회의실마다 빈 시간 (오늘이면 지금 이후) | 400 |
| GET | `/api/meetings/:id` | — | `{ booking }` | 404 |
| POST | `/api/meetings` | `{ roomId, date, start, end, title, memo?, attendees?: [사람 id], repeatWeeks?: 1~12, skipTaken? }` | 201 `{ bookings, skipped: [날짜] }` 매주 반복이면 여러 개 | 400 규칙 / 409 `code: 'taken'` 겹침 (반복 중 일부만 겹치면 `skipTaken: true` 로 그 주만 빼고) · 닫은 회의실 |
| PATCH | `/api/meetings/:id` | `{ roomId, date, start, end, title, memo, attendees }` (반복은 그대로, 이 예약 하나만) | `{ booking }` | 400 끝난 예약 / 403 예약한 사람·관리자 아님 / 409 겹침 |
| DELETE | `/api/meetings/:id?series=1` | — | `{ cancelled }` 취소. `series=1`: 이 예약부터 뒤의 반복까지 | 400 끝난 예약 / 403 |
| DELETE | `/api/meetings/:id/attend` | — | `{ ok }` 초대받은 사람이 참석 빠지기 | 400 초대받지 않음 |

- `room` = `{ id, name, location, capacity, equipment, open, sortOrder }` (`open: false` = 잠시 닫음: 새 예약만 막고 있던 예약은 그대로)
- `booking` = `{ id, room: { id, name, location }, date, start, end, title, memo, owner: { id, nickname, department }, attendees: [{ id, nickname, department }], seriesId, mine, invited, canEdit, past, createdAt, updatedAt }`
  - `seriesId`: 매주 반복으로 만든 예약끼리 같은 값 (첫 예약 id), 아니면 `null`
- **규칙**: 08:00~20:00, 30분 단위(`HH:00`·`HH:30`), 지난 시간 안 됨, 오늘부터 180일 뒤까지 (반복의 마지막 주도). 같은 회의실·날짜에 시간이 겹치면 안 됨 (끝 = 다음 시작은 괜찮음). 이름 40자, 메모 300자, 참석자 30명 (봇·예약한 사람 빼고)
- **동시에 눌러도 하나만**: 겹치는지 확인과 넣기를 한 쿼리로 (`INSERT … WHERE NOT EXISTS`)
- **권한**: 시간표는 누구나 봄. 고치기·취소는 예약한 사람과 관리자, 참석 빠지기는 초대받은 사람. 회의실 관리는 관리자만. 봇 계정은 예약 못 함
- 바뀌면 모두에게 소켓 `meeting:changed`, 참석자에게 `meeting:invite` · `meeting:update` · `meeting:cancel`, 예약한 사람에게 `meeting:leave` ([소켓 이벤트](소켓-이벤트.md))
- 채팅 카드: `kind: 'meeting'`, fields 의 `예약번호` 로 회의실 화면(`/w/meeting?id=`)에 링크
- 봇 도구 (`bot/tools/meetings.js`, 보기만): `find_free_rooms`(시간을 주면 빈 회의실, 안 주면 회의실마다 빈 시간), `list_my_meetings`

## 주간보고 API (`/api/reports`, 모두 로그인 필요) — 시연 데이터 → 실제 저장 (DB `0009_reports.sql` — 보고 · 다시 알리기 기록)

받은 뒤 `cd worker && npm run db:migrate` 한 번. 주(`week`)는 그 주 **월요일** `YYYY-MM-DD` (다른 날을 보내면 그 주 월요일로, 비우면 이번 주).

| 메서드 | 주소 | 보내는 값 | 받는 값 | 오류 |
|---|---|---|---|---|
| GET | `/api/reports?week=` | — | `{ week, thisWeek, missed, deadline, closed, mine, lastNext, teams, team, totals }` 그 주 내 보고 + **모든 부서** 제출 현황 (순위, `team` 은 내 부서, `missed`: 지난 4주 중 내가 안 낸 주 — 사후 작성 바로가기). 부를 때 마감 지난 임시 저장을 먼저 자동 제출 | 400 날짜 |
| GET | `/api/reports/activity?week=` | — | `{ week, meetings, events, approvals, notices, lastNext }` 그 주(지금까지) 내 끝난 회의 · 일정 · 결재 처리 · 쓴 공지 + 지난주 "다음 주 할 일" | 400 |
| POST | `/api/reports/draft?week=` | `{ done, next }` 지금 적어 둔 글 | `{ done, next }` 봇이 쓴 초안 (저장 안 함) | 400 기록 없음 / 429 10분에 5번 · 하루 AI 한도 / 503 AI 꺼짐 |
| PUT | `/api/reports/week/:week` | `{ done, next, issue, submit }` | `{ report }` 임시 저장 · 제출. 제출한 보고를 고치면 제출 그대로, 내용이 바뀌면 확인이 풀림 (의견은 남음) | 400 빈 내용 · 제출에 한 일/다음 주 없음 · 다음 주 · 12주 넘게 지난 주 / 403 봇 |
| GET | `/api/reports/user/:id` | — | `{ reports }` 그 사람 최근 보고 12개 (볼 수 있는 것만) | — |
| POST | `/api/reports/remind` | `{ week, department }` | `{ sent }` 그 부서에서 아직 안 낸 사람에게 알림 | 403 그 부서 팀장·관리자 아님 / 429 10분 안 |
| GET | `/api/reports/:id` | — | `{ report }` | 404 없거나 못 봄 |
| POST | `/api/reports/:id/unsubmit` | — | `{ report }` 제출 취소 → 임시 저장 | 400 확인된 보고 · 제출 안 함 / 403 |
| POST | `/api/reports/:id/check` | `{ feedback }` (300자) | `{ report }` 확인 + 의견 (다시 하면 의견 고치기) | 403 같은 부서 팀장·관리자 아님 · 내 보고 |

- `report` = `{ id, week, department, done, next, issue, status: 'draft'|'submitted', submittedAt, late, posthoc, auto, author: { id, nickname, department, position }, checked: { by, at } | null, feedback, mine, canEdit, canCheck, updatedAt }`
- `teams[]` = `{ rank, department, mine, members: [{ id, nickname, position, me, status: 'none'|'draft'|'submitted', reportId, submittedAt, late, checked }], submitted, total, rate, completedAt, canCheck, canRemind, remindedAt, toCheck }` — 제출률 높은 순, 같으면 먼저 다 낸 팀 (`completedAt`). 남의 임시 저장은 `none`, `reportId` 는 내용을 볼 수 있을 때만
- `totals` = `{ submitted, total }` 전체 제출 수
- **보이는 범위**: 임시 저장은 나만. 제출한 보고 **내용**은 같은 부서(쓸 때의 부서) 사람과 관리자. 누가 냈는지(현황)는 모든 부서를 모두 봄
- **마감**: 그 주 금요일 18:00. 그 뒤 제출은 `late`, 그 주(일요일)가 지나서 낸 것은 `posthoc`(사후 작성). 쓰기·고치기·사후 작성은 이번 주부터 12주 전까지
- **자동 제출**: 마감 전에 임시 저장해 둔 보고(내용 있는 것)는 마감이 지나면 자동으로 제출 (`auto`, 제출 시각 = 마감 시각이라 `late` 아님). 예약 실행(2시간마다)과 `GET /api/reports` 때. 마감 뒤에 쓰기 시작한 임시 저장(사후 작성 중)은 그대로. 자동 제출된 사람에게 `report:auto`
- **팀장**: `users.position = '팀장'` (0007 결재와 같은 칸) — 같은 부서 보고 확인 · 다시 알리기. 관리자는 모든 부서
- 한도: 한 일 · 다음 주 할 일 1500자, 이슈 600자, 의견 300자
- 바뀌면 그 부서 사람 + 관리자에게 소켓 `report:changed`, 확인하면 쓴 사람에게 `report:checked`, 다시 알리기는 `report:remind` ([소켓 이벤트](소켓-이벤트.md))
- 채팅 카드: `kind: 'report'`, fields 의 `보고번호` 로 주간보고 화면(`/w/report?id=`)에 링크
- 봇 도구 (`bot/tools/reports.js`, 보기만): `weekly_report_status`(내 보고 · 부서 현황), `read_weekly_report`

## 공문 API (`/api/documents`, 모두 로그인 필요) — 시연 데이터 → 실제 저장 (DB `0010_documents.sql` — 공문 · 첨부 · 검토 의견/기록)

받은 뒤 `cd worker && npm run db:migrate` 한 번.

| 메서드 | 주소 | 보내는 값 | 받는 값 | 오류 |
|---|---|---|---|---|
| GET | `/api/documents?dir=&status=&q=&mine=&org=&statuses=&from=&to=&offset=&limit=` | — | `{ docs, total, counts: { in: {상태: 수}, out: {…} }, myOpen, mineCount, openCount }` (`mineCount` · `openCount`: 지금 고른 다른 조건 안에서 내 담당 · 처리 중 수 — 화면 버튼 옆 숫자) `dir` in·out, `status` 상태 하나 · `open`(처리 안 끝남) · `done`(끝남), `mine` assigned(나 · 내 부서 담당) · created, `q` 제목 · 기관 · 문서번호 · 상대 번호 · 본문, `org` 상대 기관(같은 이름), `statuses` 상태 여러 개(쉼표), `from` · `to` 공문 일자 범위 | — |
| GET | `/api/documents/orgs?dir=` | — | `{ orgs: [{ org, n }] }` 상대 기관 목록 (많이 주고받은 순, 머리줄 걸러내기) | — |
| GET | `/api/documents/due?from=&to=` | — | `{ docs }` 캘린더: 그 기간에 회신 기한인 내 공문 (담당 · 내 부서 담당 · 내가 등록, 처리 안 끝난 것, 62일까지) | 400 |
| POST | `/api/documents/parse` | `{ text }` 첨부에서 뽑은 글 (브라우저가 `extractText`) | `{ fields: { title, org, orgRef, docDate, dueDate, summary }, ai, note? }` 공문 서식 규칙으로 + AI 가 켜져 있으면 다듬기 (저장 안 함, AI 는 10분에 10번) | 400 글이 거의 없음 |
| GET | `/api/documents/:id` | — | `{ doc }` (+ `notes`, `replies`, `original`) | 404 |
| POST | `/api/documents` | `{ dir: 'in'\|'out', title, org, orgRef, docDate, body, department, assigneeId, dueDate(수신), replyTo(발신), cc, signer, fileIds }` | 201 `{ doc }` 문서번호는 서버가 `수신-2026-001` · `발신-2026-001` (해마다 1번부터) | 400 규칙 · 첨부 권한 / 403 봇 |
| PATCH | `/api/documents/:id` | 위와 같음 (`dir` 은 못 바꿈) | `{ doc }` | 400 발송한 공문 (먼저 발송 취소) · 철회한 공문 (먼저 철회 취소) / 403 |
| PUT | `/api/documents/:id/status` | `{ status, reason? }` 수신 `접수 · 검토중 · 처리완료`, 발신 `작성중 · 발송완료` | `{ doc }` 회신(발신)을 발송완료하면 원문(수신)도 처리완료. 발송완료 → 작성중 = 발송 취소 (`reason` 필수, 기록에 남음, 회신이면 원문을 검토중으로). 철회한 공문에 단계를 고르면 철회 취소 | 400 상태 · 사유 없음 / 403 / 409 그사이 바뀜 |
| POST | `/api/documents/:id/withdraw` | `{ reason }` (300자, 필수) | `{ doc }` 상태 `철회` (단계 밖 끝 상태). 수신: 보낸 곳이 철회를 알려 옴 (어느 단계든, 회신 기한 알림 멈춤) / 발신: 발송한 공문을 거둬들임 (발송완료일 때만, 회신이면 원문을 검토중으로). 처리 중 수 · 할 일 · 캘린더 기한에서 빠짐, `statuses=철회` 로 찾기 | 400 이미 철회 · 보내기 전 발신 · 사유 없음 / 403 / 409 |
| DELETE | `/api/documents/:id` | — | `{ ok }` (회신 공문은 남고 연결만 풀림) | 403 등록한 사람 · 관리자 아님 |
| POST | `/api/documents/:id/notes` | `{ body }` (1000자) | `{ doc }` 검토 의견 | 400 |
| DELETE | `/api/documents/notes/:noteId` | — | `{ doc }` | 403 쓴 사람 · 관리자 아님 |

- `doc` = `{ id, dir, docNo, title, org, orgRef, docDate, body, status, department, assignee: { id, nickname, department } | null, dueDate, dueIn(오늘부터 남은 날, 처리 끝났으면 null), replyTo, cc, signer, createdBy, sentAt, doneAt, createdAt, updatedAt, fileIds, replyCount, noteCount, canEdit, canDelete, mineAssigned }`
- `notes[]` = `{ id, kind: 'comment'|'event', body, createdAt, user, canDelete }` — event 는 등록 · 상태 · 담당 · 기한 바뀜 자동 기록
- **권한**: 보기는 직원 누구나 (회사 공문 대장). 고치기 · 상태: 등록한 사람 · 담당자 · 담당 부서 사람 · 관리자. 지우기: 등록한 사람 · 관리자
- **담당**: 담당자를 고르면 그 사람 부서가 담당 부서. 담당자 없이 부서만 정하면 그 부서 사람 모두가 "내 담당"
- **회신 기한 알림**: 예약 실행(2시간마다)이 기한 하루 전 · 당일인 처리 중 수신 공문의 담당에게 `document:due` (하루 한 번)
- 바뀌면 모두에게 소켓 `document:changed`, 담당 배정 `document:assigned`, 상태 `document:status`, 의견 `document:note` ([소켓 이벤트](소켓-이벤트.md))
- 채팅 카드: `kind: 'request'`, fields 의 `공문번호`(공문 id) 로 공문 화면(`/w/request?id=`)에 링크 (결재 카드의 `문서번호` 와 다른 이름)
- 발신 공문 서식 PDF 는 화면에서 만듦 (`client/src/documents/docPdf.js`, 결재 PDF 와 같은 캔버스 방식)
- 봇 도구 (`bot/tools/officialDocs.js`, 보기만): `list_official_docs`, `read_official_doc`

## 구글 문서 파일 (`/api/drive`, 로그인 필요)
드라이브 "새 파일"에서 구글 문서·시트·슬라이드를 만들고 편집기 탭에 구글 편집 화면을 띄워요. 구글 계정 연결(위 ②)이 필요하고, 서버에 `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET` 이 없으면 503.

| 요청 | 하는 일 | 응답 |
|---|---|---|
| `POST /api/drive/folders/:id/google` | 만들기 `{ kind: 'document'·'spreadsheet'·'presentation', name }` (그 폴더 편집 권한 + 내 구글 드라이브 권한) | `201 { file: { id, name('….gdoc'·'.gsheet'·'.gslides'), size: 0, folderId } }` |
| `POST /api/drive/files/:id/to-google` | 워드·엑셀·PPT·CSV → 구글 문서·시트·슬라이드 **사본**을 같은 폴더에 (원본은 그대로, 20MB까지). 같은 이름이 있으면 "이름 (2)" | `201 { file }` |
| `POST /api/drive/files/:id/google` | 열기: 구글 권한 그대로 확인하고 편집 주소를 줌. 관리자는 편집자가 아니면 편집자로 넣어 줌. 공유받지 않았으면 403 `google_not_shared` | `{ url, kind, email, role: 'owner'·'writer'·'commenter'·'reader', owner, canManage }` |
| `GET /api/drive/files/:id/google/shares` | 공유 창 (만든 사람만): 구글 공유 목록 그대로 + 고를 수 있는 TeamTalk 사람 | `{ people: [{ id, type, role, email, name, teamtalkName, isAdmin, isOwner }], link: { id, role } \| null, members: [{ userId, nickname, department, isAdmin, email, emailFrom: 'google'·'profile'·null, shared }] }` |
| `POST /api/drive/files/:id/google/shares` | 사용자 추가: TeamTalk 사람을 **이름으로** `{ userId, role: 'reader'·'commenter'·'writer', notify }`. 이메일은 서버가 정함 (그 사람이 연결한 구글 계정 > 프로필의 구글 메일, 없으면 400. 회사 메일은 쓰지 않음) | `201 { id, nickname }` |
| `PATCH·DELETE /api/drive/files/:id/google/shares/:pid` | 권한 바꾸기 `{ role }`·삭제 (소유자 불가, 관리자는 편집자 아래로 불가) | `{ ok: true }` |
| `PUT /api/drive/files/:id/google/link` | 일반 액세스 `{ role: null(제한됨)·'reader'·'commenter'·'writer' }` (링크가 있는 모든 사용자) | `{ role }` |

- 파일은 **만든 사람의 구글 드라이브 → `TeamTalk` 폴더**에 있어요 (없으면 처음 만들 때 생김). TeamTalk `files` 표에는 이름·폴더만 (`stored_name = 'google:<구글 id>'`, R2 없음), 구글 쪽 정보는 `google_files` (DB 0004)
- **공유는 구글 권한 그대로**예요. TeamTalk 공유 창은 구글 공유 창과 같은 내용(사용자 추가·권한·일반 액세스)을 구글 API 로 바꾸고, 구글 화면에서 바꾼 것도 그대로 보여요. 구글 편집 화면 안의 공유 버튼은 TeamTalk 안(iframe)에서 눌리지 않아서 이 창으로 대신해요
- 열 때·내려받을 때 내 구글 이메일은 **TeamTalk 에 연결한 구글 계정과 프로필의 구글 메일 둘 다** 봐요 (공유가 둘 중 하나로 들어가 있으면 열림, 구글을 연결하지 않아도 프로필 구글 메일로 공유받았으면 열림)
- 문서는 **만든 사람이 그때 연결한 구글 계정**(`google_files.owner_email`)에 있어요. 만든 사람이 다른 구글 계정으로 바꿔 연결하면 그 문서는 다룰 수 없다고 알리고(409 `google_owner_account_changed`), 구글 → TeamTalk 맞추기에서도 건너뛰어요 (지운 것으로 보지 않음)
- 구글 연결을 끊으면 내가 만든 구글 문서를 팀원이 못 열어요 → 연결 창에서 문서 수를 보여 주고 한 번 더 확인 (`GET /api/google/status` 의 `account.ownedDocs`)
- **관리자(role=admin)는 언제나 편집자**: 관리자가 열면 편집자로 넣어 주고, 공유 창에서 낮추거나 뺄 수 없어요
- TeamTalk 폴더 권한은 "목록에 보이는지"만 정해요. 목록에 보여도 구글에서 공유받지 않았으면 열기·내려받기가 403 (만든 사람에게 공유 요청)
- 이름 바꾸기는 구글 쪽 이름도 바꾸고, 끝(`.gdoc` 등)은 그대로 둬요. 보통 파일을 `.gdoc` 등으로 올리거나 이름을 바꿀 수는 없어요
- 내려받기는 워드·엑셀·PPT 로 바꿔서 줘요 (구글 제한 10MB). 화면 안 보기(`inline`)와 편집기 저장(`PUT /content`)은 400
- **휴지통·복원·영구 삭제는 구글에도 똑같이**: TeamTalk 휴지통 → 구글 휴지통, 복원 → 구글 휴지통에서 꺼냄, 영구 삭제 → 구글에서도 영구 삭제 (되돌릴 수 없음). 폴더째 하면 안의 구글 문서 모두. 만든 사람의 구글 연결로 하고, 끊겨 있으면 TeamTalk 쪽만 처리하고 서버 기록에 남겨요 (한 번에 40개까지)
- **구글 → TeamTalk 도 맞춰요** (2시간마다 예약 실행, 관리자는 `POST /api/drive/google-sync` 로 바로): 구글에서 휴지통에 넣거나(폴더째 포함) 영구 삭제한 문서 → TeamTalk 휴지통 / 구글에서 복원 → TeamTalk 복원 (구글 때문에 휴지통에 들어간 파일만 — TeamTalk 에서 직접 지운 것은 되살리지 않음). 응답 `{ checked, trashed, restored, skipped }`
- 오류 `code`: `google_connect_needed`(409) / `google_not_shared`(403) / `google_owner_disconnected`(409, 만든 사람 구글 연결이 끊김) / `google_file_gone`(410) / `google_not_configured`(503)
