// /api/calendar — modules/calendar/calendar.routes.js · calendar.rules.js · calendar.service.js
import { COLORS, VISIBILITY, MAX_SHARE_PEOPLE, MAX_SHARE_TEAMS, MAX_EVENTS_PER_USER } from '../modules/calendar/calendar.rules.js';
import { op, ref, obj, str, int, bool, arr, nullable, date, time, pathParam, range, ok } from './common.js';

const tag = 'Calendar';
const event = obj({ event: ref('Event') }, ['event']);

export const tags = [{ name: tag, description: 'TeamTalk 캘린더 일정. 고치기·지우기는 만든 사람만 할 수 있어요.' }];

export const paths = {
  '/api/calendar/events': {
    get: op({
      tag,
      summary: '일정 목록',
      description: '내 일정 + 나에게 공개된 다른 사람의 일정. 기간 from~to (둘 다 포함)에 걸친 일정을 돌려줍니다. 한 번에 최대 62일, 최대 2000개.',
      params: range('조회'),
      res: { 200: ['일정 목록', obj({ events: arr(ref('Event')) }, ['events'])] },
      errors: [400],
    }),
    post: op({
      tag,
      summary: '일정 만들기',
      description: `새 일정을 만듭니다. 한 사람당 최대 ${MAX_EVENTS_PER_USER}개. 볼 수 있는 사람들 화면에 실시간(calendar:changed)으로 알려요.`,
      body: ref('EventInput'),
      res: { 201: ['만든 일정', event] },
      errors: [400],
    }),
  },
  '/api/calendar/events/{id}': {
    parameters: [pathParam('id', '일정 번호')],
    patch: op({
      tag,
      summary: '일정 고치기',
      description: '내 일정을 고칩니다. **바꿀 칸만이 아니라 일정 전체를 다시 보내야 해요** (빠진 칸은 기본값으로 바뀜). 없거나 다른 사람의 일정이면 404.',
      body: ref('EventInput'),
      res: { 200: ['고친 일정', event] },
      errors: [400, 404],
    }),
    delete: op({
      tag,
      summary: '일정 지우기',
      description: '내 일정을 지웁니다. 없거나 다른 사람의 일정이면 404.',
      res: { 200: ['지움', ok] },
      errors: [404],
    }),
  },
};

export const schemas = {
  CalendarColor: str('정해진 색 이름', { enum: COLORS, default: 'blue' }),
  CalendarVisibility: str('공개 범위: private = 나만 / people = 고른 직원 / teams = 고른 팀(부서)에 지금 속한 사람 / all = 모두', {
    enum: VISIBILITY,
    default: 'private',
  }),
  EventInput: {
    ...obj(
      {
        title: str('제목 (앞뒤 공백 제거, 1~100자)', { minLength: 1, maxLength: 100, example: '주간 회의' }),
        date: date('시작하는 날'),
        endDate: date('끝나는 날 (없으면 date 와 같음, date 부터 최대 365일)'),
        allDay: bool('하루 종일 (false 일 때만 시각 일정)', { default: true }),
        start: time('시작 시각 HH:mm (allDay=false 일 때)'),
        end: { ...time('끝 시각 HH:mm (allDay=false 일 때)'), example: '11:00' },
        color: ref('CalendarColor'),
        memo: str('메모 (최대 500자)', { maxLength: 500, default: '' }),
        visibility: ref('CalendarVisibility'),
        shareUsers: arr(int('', { minimum: 1 }), `visibility=people 일 때: 공개할 직원 id (나 말고 한 명 이상, 최대 ${MAX_SHARE_PEOPLE}명)`, { maxItems: MAX_SHARE_PEOPLE }),
        shareTeams: arr(str('', { maxLength: 50 }), `visibility=teams 일 때: 공개할 부서 이름 (하나 이상, 최대 ${MAX_SHARE_TEAMS}개)`, { maxItems: MAX_SHARE_TEAMS }),
      },
      ['title', 'date'],
      'allDay 가 false 면 start·end 가 꼭 있어야 해요. 같은 날이면 end 가 start 보다 늦어야 해요.',
    ),
    example: { title: '주간 회의', date: '2026-12-24', allDay: false, start: '10:00', end: '11:00', color: 'blue', memo: '', visibility: 'teams', shareTeams: ['개발팀'] },
  },
  Event: obj(
    {
      id: int('', { example: 12 }),
      title: str('', { example: '주간 회의' }),
      date: date('시작하는 날'),
      endDate: date('끝나는 날'),
      allDay: bool(),
      start: nullable(str('시작 시각 HH:mm (하루 종일이면 null)', { example: '10:00' })),
      end: nullable(str('끝 시각 HH:mm (하루 종일이면 null)', { example: '11:00' })),
      color: ref('CalendarColor'),
      memo: nullable(str()),
      visibility: ref('CalendarVisibility'),
      owner: obj({ id: int(), nickname: str(), department: nullable(str()) }, ['id', 'nickname'], '만든 사람'),
      mine: bool('내가 만든 일정인지'),
      updatedAt: str('마지막으로 바뀐 때', { example: '2026-12-23 09:00:00' }),
      shareUsers: arr(obj({ id: int(), nickname: str(), department: nullable(str()) }), '공개한 직원 (내 일정에만 있음)'),
      shareTeams: arr(str(), '공개한 부서 이름 (내 일정에만 있음)'),
    },
    ['id', 'title', 'date', 'endDate', 'allDay', 'start', 'end', 'color', 'memo', 'visibility', 'owner', 'mine', 'updatedAt'],
  ),
};
