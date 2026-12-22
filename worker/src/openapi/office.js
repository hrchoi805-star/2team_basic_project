// 사무 기능: 전자결재 · 회의실 예약 · 주간보고 · 공문 대장
//   modules/approval/approval.routes.js · meetings/meetings.routes.js · reports/reports.routes.js · documents/documents.routes.js
import { FORM_KEYS, BOX_KEYS } from '../modules/approval/approval.service.js';
import * as M from '../modules/meetings/meetings.rules.js';
import * as R from '../modules/reports/reports.rules.js';
import { LIMITS, DIRS, ALL_STATUSES } from '../modules/documents/documents.rules.js';
import { op, obj, str, int, bool, arr, nullable, date, pathParam, query, range, paging, ok } from './common.js';

const AP = 'Approvals';
const MT = 'Meetings';
const RP = 'Reports';
const DC = 'Documents';
const any = (description) => obj({}, [], description);

// ── 전자결재 ──
const docNo = pathParam('docNo', '문서번호', str('', { maxLength: 30, example: 'AP-2026-0012' }));
const apDoc = obj({ doc: any('결재 문서 (docNo, form, title, values, status, drafter, line, history …)') }, ['doc']);
const signature = obj({ image: nullable(str('서명 이미지 (data URL)')) }, ['image']);
const apInput = obj(
  {
    form: str('양식', { enum: FORM_KEYS }),
    title: str('제목'),
    values: any('양식 칸 값 (양식마다 다름)'),
    line: arr(int(), '결재선: 결재할 사람 번호 (순서대로)'),
    submit: bool('바로 상신 (false 면 임시 저장)'),
    roomId: int('상신 소식을 남길 채팅방'),
  },
  ['form', 'title', 'values', 'line'],
);

// ── 회의실 ──
const bookingId = pathParam('id', '예약 번호');
const roomId = pathParam('id', '회의실 번호');
const mtRoom = obj(
  {
    name: str(`이름 (최대 ${M.ROOM_NAME_MAX}자)`, { maxLength: M.ROOM_NAME_MAX }),
    location: str(`위치 (최대 ${M.ROOM_TEXT_MAX}자)`, { maxLength: M.ROOM_TEXT_MAX }),
    capacity: int(`정원 (최대 ${M.CAPACITY_MAX})`, { minimum: 1, maximum: M.CAPACITY_MAX }),
    equipment: str(`장비 (최대 ${M.ROOM_TEXT_MAX}자)`, { maxLength: M.ROOM_TEXT_MAX }),
    open: bool('예약 받기 (false = 잠시 닫음)'),
  },
  ['name'],
);
const slot = str(`시각 HH:mm (${M.OPEN}~${M.CLOSE}, ${M.STEP_MIN}분 단위)`, { pattern: '^([01]\\d|2[0-3]):(00|30)$', example: '10:00' });
const bookingFields = {
  roomId: int('회의실 번호'),
  date: date('날짜 (오늘부터 180일 뒤까지)'),
  start: slot,
  end: { ...slot, example: '11:00' },
  title: str(`제목 (최대 ${M.TITLE_MAX}자)`, { maxLength: M.TITLE_MAX }),
  memo: str(`메모 (최대 ${M.MEMO_MAX}자)`, { maxLength: M.MEMO_MAX }),
  attendees: arr(int(), `초대할 사람 번호 (최대 ${M.ATTENDEES_MAX}명)`, { maxItems: M.ATTENDEES_MAX }),
};

// ── 주간보고 ──
const week = str('주 (그 주 월요일 YYYY-MM-DD, 없으면 이번 주)', { format: 'date', example: '2026-12-21' });
const report = obj({ report: any('주간보고 (id, week, user, done, next, issue, submittedAt, checkedAt, feedback …)') }, ['report']);
const reportId = pathParam('id', '보고 번호');

// ── 공문 ──
const dcId = pathParam('id', '공문 번호');
const dcDoc = obj({ doc: any('공문 (id, dir, docNo, title, org, status, assignee, dueDate, files, notes, replies, original …)') }, ['doc']);
const dcInput = obj(
  {
    dir: str('수신 in · 발신 out (만들 때만, 못 바꿈)', { enum: DIRS }),
    title: str(`제목 (최대 ${LIMITS.title}자)`, { maxLength: LIMITS.title }),
    org: str(`상대 기관 (최대 ${LIMITS.org}자)`, { maxLength: LIMITS.org }),
    orgRef: str(`상대 문서번호 (최대 ${LIMITS.orgRef}자)`, { maxLength: LIMITS.orgRef }),
    docDate: date('공문 일자'),
    body: str(`내용 (최대 ${LIMITS.body}자)`, { maxLength: LIMITS.body }),
    department: str('담당 부서'),
    assigneeId: nullable(int('담당자 번호')),
    dueDate: nullable(date('회신 기한')),
    replyTo: nullable(int('회신하는 수신 공문 번호 (발신)')),
    cc: str(`참조 (최대 ${LIMITS.cc}자)`, { maxLength: LIMITS.cc }),
    signer: str(`발신 명의 (최대 ${LIMITS.signer}자)`, { maxLength: LIMITS.signer }),
    fileIds: arr(int(), `첨부할 드라이브 파일 번호 (최대 ${LIMITS.files}개)`, { maxItems: LIMITS.files }),
  },
  ['dir', 'title'],
);

export const tags = [
  { name: AP, description: '전자결재. 바뀌면 관련된 사람들에게 실시간 approval:changed' },
  { name: MT, description: `회의실 예약. ${M.OPEN}~${M.CLOSE}, ${M.STEP_MIN}분 단위. 회의실 관리는 관리자` },
  { name: RP, description: `주간보고. 마감: 금요일 ${R.DEADLINE_TIME}. ${R.PAST_WEEKS}주 전 보고까지 쓰고 고칠 수 있어요.` },
  { name: DC, description: '공문 대장 (수신 · 발신)' },
];

export const paths = {
  // ── 전자결재 ──
  '/api/approvals': {
    get: op({
      tag: AP,
      summary: '결재함',
      description: '관리자는 진행 · 완료 · 반려 함에서 모든 문서를 봐요. 서명 이미지는 빼고 줘요.',
      params: [
        query('box', '결재함', str('', { enum: BOX_KEYS, default: 'todo' })),
        query('q', '제목 · 기안자 · 문서번호'),
        query('form', '양식', str('', { enum: FORM_KEYS })),
        query('from', '상신(없으면 작성)일 시작', date()),
        query('to', '상신(없으면 작성)일 끝', date()),
        query('drafter', '기안자 번호', int()),
        query('approver', '결재선에 든 사람 번호, 또는 turn (지금 내 차례)'),
        query('statuses', '상태 여러 개 (쉼표)'),
        ...paging(200, 50),
      ],
      res: { 200: ['문서 목록', obj({ docs: arr(any()), total: int() }, ['docs', 'total'])] },
    }),
    post: op({ tag: AP, summary: '결재 문서 만들기 (임시 저장 · 상신)', body: apInput, res: { 201: ['만든 문서', apDoc] }, errors: [400] }),
  },
  '/api/approvals/facets': {
    get: op({
      tag: AP,
      summary: '결재함 걸러내기 목록',
      params: [query('box', '결재함', str('', { enum: BOX_KEYS }))],
      res: {
        200: [
          '목록',
          obj({
            drafters: arr(obj({ id: int(), name: str(), n: int() })),
            approvers: arr(obj({ id: int(), name: str(), n: int() })),
            statuses: arr(obj({ status: str(), n: int() })),
            myTurn: int('지금 내 차례인 문서 수'),
          }),
        ],
      },
    }),
  },
  '/api/approvals/counts': {
    get: op({ tag: AP, summary: '결재함별 개수', res: { 200: ['개수', obj({ counts: any('결재함 → 개수') }, ['counts'])] } }),
  },
  '/api/approvals/rules': {
    get: op({ tag: AP, summary: '전결 규칙', res: { 200: ['규칙', obj({ rules: arr(any()) }, ['rules'])] } }),
  },
  '/api/approvals/me/signature': {
    get: op({ tag: AP, summary: '내 서명', res: { 200: ['서명', signature] } }),
    put: op({ tag: AP, summary: '내 서명 저장', body: obj({ image: str('서명 이미지 (data URL)') }, ['image']), res: { 200: ['저장', signature] }, errors: [400] }),
    delete: op({ tag: AP, summary: '내 서명 지우기', res: { 200: ['지움', signature] } }),
  },
  '/api/approvals/{docNo}': {
    parameters: [docNo],
    get: op({ tag: AP, summary: '결재 문서 하나', description: '기안자 · 결재선 사람만 (관리자는 함에 따라).', res: { 200: ['문서', apDoc] }, errors: [404] }),
    patch: op({
      tag: AP,
      summary: '결재 문서 고치기',
      description: '임시 · 반려 · 회수 상태일 때 기안자만.',
      body: obj({ title: str(), values: any(), line: arr(int()), roomId: int() }, ['title', 'values', 'line']),
      res: { 200: ['고친 문서', apDoc] },
      errors: [400, 404, 409],
    }),
    delete: op({ tag: AP, summary: '임시 문서 지우기', res: { 200: ['지움', ok] }, errors: [404, 409] }),
  },
  '/api/approvals/{docNo}/submit': {
    post: op({ tag: AP, summary: '상신 · 재상신 (기안자)', params: [docNo], body: obj({ roomId: int('상신 소식을 남길 채팅방') }), bodyRequired: false, res: { 200: ['문서', apDoc] }, errors: [400, 404, 409] }),
  },
  '/api/approvals/{docNo}/withdraw': {
    post: op({
      tag: AP,
      summary: '회수',
      description: '기안자: 진행 중 언제든 (결재가 시작됐으면 사유 필수) / 관리자: 강제 회수 (사유 필수).',
      params: [docNo],
      body: obj({ comment: str('사유') }),
      bodyRequired: false,
      res: { 200: ['문서', apDoc] },
      errors: [400, 404, 409],
    }),
  },
  '/api/approvals/{docNo}/approve': {
    post: op({
      tag: AP,
      summary: '승인 (지금 차례)',
      params: [docNo],
      body: obj({ comment: str('의견'), useSignature: bool('내 서명 넣기') }),
      bodyRequired: false,
      res: { 200: ['문서', apDoc] },
      errors: [400, 404, 409],
    }),
  },
  '/api/approvals/{docNo}/delegate': {
    post: op({
      tag: AP,
      summary: '전결 (지금 차례 + 팀장)',
      params: [docNo],
      body: obj({ comment: str('의견 (필수)'), useSignature: bool() }, ['comment']),
      res: { 200: ['문서', apDoc] },
      errors: [400, 404, 409],
    }),
  },
  '/api/approvals/{docNo}/reject': {
    post: op({ tag: AP, summary: '반려 (지금 차례)', params: [docNo], body: obj({ comment: str('사유 (필수)') }, ['comment']), res: { 200: ['문서', apDoc] }, errors: [400, 404, 409] }),
  },

  // ── 회의실 ──
  '/api/meetings/rooms': {
    get: op({ tag: MT, summary: '회의실 목록', res: { 200: ['회의실', obj({ rooms: arr(any('회의실 (id, name, location, capacity, equipment, open)')), canManage: bool('관리자인지') }, ['rooms'])] } }),
    post: op({ tag: MT, summary: '회의실 만들기 (관리자)', body: mtRoom, res: { 201: ['만든 회의실', obj({ room: any() }, ['room'])] }, errors: [400, 409] }),
  },
  '/api/meetings/rooms/{id}': {
    parameters: [roomId],
    patch: op({ tag: MT, summary: '회의실 고치기 (관리자)', description: '전체를 다시 보내요.', body: mtRoom, res: { 200: ['고친 회의실', obj({ room: any() }, ['room'])] }, errors: [400, 404, 409] }),
    delete: op({ tag: MT, summary: '회의실 지우기 (관리자)', description: '앞으로 예약이 있으면 409.', res: { 200: ['지움', ok] }, errors: [404, 409] }),
  },
  '/api/meetings': {
    get: op({
      tag: MT,
      summary: '그날 예약 (시간표)',
      params: [query('date', '날짜', date(), true)],
      res: { 200: ['예약', obj({ bookings: arr(any('예약')) }, ['bookings'])] },
      errors: [400],
    }),
    post: op({
      tag: MT,
      summary: '예약하기',
      description: `겹치면 409 (code taken). skipTaken: true 면 겹치는 주만 빼고 예약해요. 매주 반복은 ${M.REPEAT_MAX}주까지.`,
      body: obj(
        {
          ...bookingFields,
          repeatWeeks: int(`매주 반복 횟수 (1 = 반복 없음, 최대 ${M.REPEAT_MAX})`, { minimum: 1, maximum: M.REPEAT_MAX, default: 1 }),
          skipTaken: bool('겹치는 주는 빼고'),
        },
        ['roomId', 'date', 'start', 'end', 'title'],
      ),
      res: { 201: ['예약됨', obj({ bookings: arr(any()), skipped: arr(date(), '겹쳐서 뺀 날') }, ['bookings'])] },
      errors: [400, 404, 409],
    }),
  },
  '/api/meetings/mine': {
    get: op({ tag: MT, summary: '내 예약 · 초대', params: range('조회'), res: { 200: ['예약', obj({ bookings: arr(any()) }, ['bookings'])] }, errors: [400] }),
  },
  '/api/meetings/free': {
    get: op({
      tag: MT,
      summary: '그날 빈 시간',
      params: [query('date', '날짜', date(), true)],
      res: { 200: ['회의실마다 빈 시간', obj({ rooms: arr(obj({ room: any(), free: arr(arr(str(), '[시작, 끝]')) })) }, ['rooms'])] },
      errors: [400],
    }),
  },
  '/api/meetings/{id}': {
    parameters: [bookingId],
    get: op({ tag: MT, summary: '예약 하나', res: { 200: ['예약', obj({ booking: any() }, ['booking'])] }, errors: [404] }),
    patch: op({
      tag: MT,
      summary: '예약 고치기',
      description: '예약한 사람 · 관리자. 이 예약 하나만 (반복은 그대로).',
      body: obj(bookingFields, ['roomId', 'date', 'start', 'end', 'title']),
      res: { 200: ['고친 예약', obj({ booking: any() }, ['booking'])] },
      errors: [400, 404, 409],
    }),
    delete: op({
      tag: MT,
      summary: '예약 취소',
      description: '예약한 사람 · 관리자.',
      params: [query('series', '1 = 이 예약부터 뒤의 반복까지', str('', { enum: ['1'] }))],
      res: { 200: ['취소한 수', obj({ cancelled: int() }, ['cancelled'])] },
      errors: [404],
    }),
  },
  '/api/meetings/{id}/attend': {
    delete: op({ tag: MT, summary: '참석 빠지기 (초대받은 사람)', params: [bookingId], res: { 200: ['빠짐', ok] }, errors: [400, 404] }),
  },

  // ── 주간보고 ──
  '/api/reports': {
    get: op({
      tag: RP,
      summary: '그 주 내 보고 + 부서별 제출 현황',
      params: [query('week', '주', week)],
      res: {
        200: [
          '현황',
          obj({
            week: str(),
            thisWeek: str(),
            deadline: str(),
            closed: bool(),
            mine: any('내 보고'),
            lastNext: nullable(str('지난주 "다음 주 할 일"')),
            teams: arr(any()),
            team: any('내 부서'),
            totals: any(),
          }),
        ],
      },
      errors: [400],
    }),
  },
  '/api/reports/activity': {
    get: op({ tag: RP, summary: '그 주 내 활동', description: '회의 · 일정 · 결재 · 공지 + 지난주 "다음 주 할 일". 보고 쓸 때 참고.', params: [query('week', '주', week)], res: { 200: ['활동', any()] }, errors: [400] }),
  },
  '/api/reports/draft': {
    post: op({
      tag: RP,
      summary: 'AI 초안 (저장 안 함)',
      description: '10분에 5번까지. AI 가 꺼져 있으면 503, 이번 주 활동이 없으면 400.',
      params: [query('week', '주', week)],
      body: obj({ done: str('지금 적어 둔 한 일'), next: str('지금 적어 둔 할 일') }),
      bodyRequired: false,
      res: { 200: ['초안', obj({ done: str(), next: str() }, ['done', 'next'])] },
      errors: [400, 429, 503],
    }),
  },
  '/api/reports/week/{week}': {
    put: op({
      tag: RP,
      summary: '내 보고 저장 · 제출',
      params: [pathParam('week', '주 (월요일 YYYY-MM-DD)', week)],
      body: obj(
        {
          done: str(`한 일 (최대 ${R.DONE_MAX}자)`, { maxLength: R.DONE_MAX }),
          next: str(`다음 주 할 일 (최대 ${R.NEXT_MAX}자)`, { maxLength: R.NEXT_MAX }),
          issue: str(`이슈 (최대 ${R.ISSUE_MAX}자)`, { maxLength: R.ISSUE_MAX }),
          submit: bool('제출 (false 면 저장만)'),
        },
      ),
      res: { 200: ['보고', report] },
      errors: [400, 409],
    }),
  },
  '/api/reports/user/{id}': {
    get: op({ tag: RP, summary: '그 사람 최근 보고', description: '볼 수 있는 것만.', params: [pathParam('id', '사람 번호')], res: { 200: ['보고', obj({ reports: arr(any()) }, ['reports'])] }, errors: [404] }),
  },
  '/api/reports/remind': {
    post: op({
      tag: RP,
      summary: '안 낸 사람에게 다시 알리기',
      description: `팀장 · 관리자, ${R.REMIND_GAP_MIN}분에 한 번.`,
      body: obj({ week, department: str('부서 이름 (없으면 내 부서)') }),
      res: { 200: ['보낸 수', obj({ sent: int() }, ['sent'])] },
      errors: [400, 429],
    }),
  },
  '/api/reports/{id}': {
    get: op({ tag: RP, summary: '보고 하나', params: [reportId], res: { 200: ['보고', report] }, errors: [404] }),
  },
  '/api/reports/{id}/unsubmit': {
    post: op({ tag: RP, summary: '제출 취소 (확인 전)', params: [reportId], res: { 200: ['보고', report] }, errors: [404, 409] }),
  },
  '/api/reports/{id}/check': {
    post: op({
      tag: RP,
      summary: '확인 + 한 줄 의견',
      description: '같은 부서 팀장 · 관리자.',
      params: [reportId],
      body: obj({ feedback: str(`의견 (최대 ${R.FEEDBACK_MAX}자)`, { maxLength: R.FEEDBACK_MAX }) }),
      bodyRequired: false,
      res: { 200: ['보고', report] },
      errors: [400, 404, 409],
    }),
  },

  // ── 공문 ──
  '/api/documents': {
    get: op({
      tag: DC,
      summary: '공문 목록',
      params: [
        query('dir', '수신 · 발신', str('', { enum: DIRS })),
        query('status', '상태 · open(처리 중) · done(끝남)'),
        query('q', `검색 (최대 ${LIMITS.q}자)`),
        query('mine', '내 것만', str('', { enum: ['assigned', 'created'] })),
        query('org', '상대 기관'),
        query('statuses', `상태 여러 개 (쉼표): ${ALL_STATUSES.join(' · ')}`),
        query('from', '공문 일자 시작', date()),
        query('to', '공문 일자 끝', date()),
        ...paging(),
      ],
      res: {
        200: [
          '목록',
          obj({ docs: arr(any()), total: int(), counts: any(), myOpen: int('내가 맡은 처리 중 공문'), mineCount: int(), openCount: int() }, ['docs', 'total']),
        ],
      },
    }),
    post: op({ tag: DC, summary: '공문 등록', body: dcInput, res: { 201: ['등록한 공문', dcDoc] }, errors: [400] }),
  },
  '/api/documents/orgs': {
    get: op({
      tag: DC,
      summary: '상대 기관 목록 (많은 순)',
      params: [query('dir', '수신 · 발신', str('', { enum: DIRS }))],
      res: { 200: ['기관', obj({ orgs: arr(obj({ org: str(), n: int() })) }, ['orgs'])] },
    }),
  },
  '/api/documents/due': {
    get: op({ tag: DC, summary: '캘린더: 회신 기한인 내 공문', params: range('조회'), res: { 200: ['공문', obj({ docs: arr(any()) }, ['docs'])] }, errors: [400] }),
  },
  '/api/documents/parse': {
    post: op({
      tag: DC,
      summary: '첨부 글 → 등록 칸 (저장 안 함)',
      description: '첨부에서 뽑은 글을 AI 가 공문 칸으로 나눠 줘요.',
      body: obj({ text: str('첨부에서 뽑은 글') }, ['text']),
      res: { 200: ['칸', obj({ fields: any('공문 칸'), ai: bool('AI 로 뽑았는지'), note: str() }, ['fields'])] },
      errors: [400],
    }),
  },
  '/api/documents/notes/{noteId}': {
    delete: op({ tag: DC, summary: '검토 의견 지우기', params: [pathParam('noteId', '의견 번호')], res: { 200: ['공문', dcDoc] }, errors: [404] }),
  },
  '/api/documents/{id}': {
    parameters: [dcId],
    get: op({ tag: DC, summary: '공문 하나', description: '첨부 · 검토 의견 · 회신 · 원문 공문까지.', res: { 200: ['공문', dcDoc] }, errors: [404] }),
    patch: op({ tag: DC, summary: '공문 고치기', description: '전체를 다시 보내요. dir 은 못 바꿔요.', body: dcInput, res: { 200: ['공문', dcDoc] }, errors: [400, 404] }),
    delete: op({ tag: DC, summary: '공문 지우기', res: { 200: ['지움', ok] }, errors: [404] }),
  },
  '/api/documents/{id}/status': {
    put: op({
      tag: DC,
      summary: '상태 바꾸기',
      description: '발송 취소(발송완료 → 작성중)는 reason 필수. 철회한 공문을 단계로 되돌리면 철회 취소.',
      params: [dcId],
      body: obj({ status: str('', { enum: ALL_STATUSES }), reason: str('사유 (최대 300자)', { maxLength: 300 }) }, ['status']),
      res: { 200: ['공문', dcDoc] },
      errors: [400, 404],
    }),
  },
  '/api/documents/{id}/withdraw': {
    post: op({
      tag: DC,
      summary: '철회',
      description: '수신: 보낸 곳이 철회 / 발신: 발송한 공문을 거둬들임.',
      params: [dcId],
      body: obj({ reason: str('사유 (필수, 최대 300자)', { maxLength: 300 }) }, ['reason']),
      res: { 200: ['공문', dcDoc] },
      errors: [400, 404],
    }),
  },
  '/api/documents/{id}/notes': {
    post: op({
      tag: DC,
      summary: '검토 의견 남기기',
      params: [dcId],
      body: obj({ body: str(`의견 (최대 ${LIMITS.note}자)`, { maxLength: LIMITS.note }) }, ['body']),
      res: { 200: ['공문', dcDoc] },
      errors: [400, 404],
    }),
  },
};

export const schemas = {};
