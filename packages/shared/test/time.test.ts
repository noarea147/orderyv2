import { describe, expect, it } from 'vitest';
import {
  describeOpenStatus,
  expandOccurrences,
  findOverlappingDays,
  findRamadanPeriod,
  formatTimeHM,
  getOpenStatus,
  getZonedParts,
  groupWeeklyHours,
  isEventPast,
  isMenuActive,
  isOpenNow,
  isValidRRule,
  buildRRule,
  localWeekBounds,
  nextOccurrence,
  nextOpening,
  parseRRule,
  RAMADAN_DATES_APPROX,
  toLocalDate,
  zonedTimeToUtc,
  type SpecialDay,
  type WeeklyRange,
} from '../src';

/** Wall-clock time in Tunis (UTC+1, no DST) → Date. */
const tunis = (iso: string): Date => new Date(`${iso}:00+01:00`);

/** Mon–Thu 08:00–23:00, Fri–Sat 08:00–01:00 (past midnight), Sunday 09:00–13:00 and 16:00–22:00. */
const weekly: WeeklyRange[] = [
  ...[1, 2, 3, 4].map((weekday) => ({ weekday, opens: '08:00', closes: '23:00' })),
  { weekday: 5, opens: '08:00', closes: '01:00', closesNextDay: true },
  { weekday: 6, opens: '08:00', closes: '01:00', closesNextDay: true },
  { weekday: 0, opens: '09:00', closes: '13:00' },
  { weekday: 0, opens: '16:00', closes: '22:00' },
];

// Reference dates: 2026-06-08 is a Monday; 2026-06-12 a Friday; 2026-06-13 a Saturday; 2026-06-14 a Sunday.

describe('zoned time helpers', () => {
  it('reads wall-clock parts in Africa/Tunis', () => {
    const p = getZonedParts(new Date('2026-06-08T23:30:00Z'));
    expect(p).toMatchObject({ year: 2026, month: 6, day: 9, hour: 0, minute: 30, weekday: 2 });
    expect(toLocalDate(new Date('2026-06-08T23:30:00Z'))).toBe('2026-06-09');
    expect(formatTimeHM(new Date('2026-06-08T07:05:00Z'))).toBe('08:05');
  });

  it('converts a Tunis wall-clock time to UTC', () => {
    expect(zonedTimeToUtc(2026, 6, 8, 8, 0).toISOString()).toBe('2026-06-08T07:00:00.000Z');
    expect(zonedTimeToUtc(2026, 1, 1, 0, 0).toISOString()).toBe('2025-12-31T23:00:00.000Z');
  });
});

describe('getOpenStatus / isOpenNow', () => {
  it('normal day: open inside the range, closed outside', () => {
    const open = getOpenStatus({ weekly, now: tunis('2026-06-08T10:00') });
    expect(open.isOpen).toBe(true);
    expect(open.reason).toBe('regular');
    expect(open.closesAt?.toISOString()).toBe(tunis('2026-06-08T23:00').toISOString());
    expect(open.opensAt).toBeNull();

    const before = getOpenStatus({ weekly, now: tunis('2026-06-08T07:30') });
    expect(before.isOpen).toBe(false);
    expect(before.reason).toBe('closed');
    expect(before.opensAt?.toISOString()).toBe(tunis('2026-06-08T08:00').toISOString());

    const after = getOpenStatus({ weekly, now: tunis('2026-06-08T23:00') });
    expect(after.isOpen).toBe(false); // closing time is exclusive
    expect(after.opensAt?.toISOString()).toBe(tunis('2026-06-09T08:00').toISOString());

    expect(isOpenNow({ weekly, now: tunis('2026-06-08T22:59') })).toBe(true);
    expect(nextOpening({ weekly, now: tunis('2026-06-08T10:00') })).toBeNull();
  });

  it('past midnight: still open at 00:30 from yesterday’s range', () => {
    // Saturday 00:30 belongs to Friday's 08:00–01:00 range
    const s = getOpenStatus({ weekly, now: tunis('2026-06-13T00:30') });
    expect(s.isOpen).toBe(true);
    expect(s.closesAt?.toISOString()).toBe(tunis('2026-06-13T01:00').toISOString());
    // 01:00 sharp: closed, reopens at 08:00 the same (Saturday) morning
    const closed = getOpenStatus({ weekly, now: tunis('2026-06-13T01:00') });
    expect(closed.isOpen).toBe(false);
    expect(closed.opensAt?.toISOString()).toBe(tunis('2026-06-13T08:00').toISOString());
    // Friday evening: closes tomorrow 01:00
    const fri = getOpenStatus({ weekly, now: tunis('2026-06-12T23:30') });
    expect(fri.isOpen).toBe(true);
    expect(fri.closesAt?.toISOString()).toBe(tunis('2026-06-13T01:00').toISOString());
    // Sunday 00:30 (from Saturday's range) is open, Monday 00:30 is not (Sunday closes 22:00)
    expect(isOpenNow({ weekly, now: tunis('2026-06-14T00:30') })).toBe(true);
    expect(isOpenNow({ weekly, now: tunis('2026-06-15T00:30') })).toBe(false);
  });

  it('infers past-midnight when closes <= opens even without the flag', () => {
    const w: WeeklyRange[] = [{ weekday: 1, opens: '18:00', closes: '02:00' }];
    expect(isOpenNow({ weekly: w, now: tunis('2026-06-09T01:30') })).toBe(true);
    expect(isOpenNow({ weekly: w, now: tunis('2026-06-09T02:00') })).toBe(false);
  });

  it('multiple ranges per day: closed during the break', () => {
    const lunchBreak = getOpenStatus({ weekly, now: tunis('2026-06-14T14:00') });
    expect(lunchBreak.isOpen).toBe(false);
    expect(lunchBreak.opensAt?.toISOString()).toBe(tunis('2026-06-14T16:00').toISOString());
    expect(isOpenNow({ weekly, now: tunis('2026-06-14T12:00') })).toBe(true);
    expect(isOpenNow({ weekly, now: tunis('2026-06-14T17:00') })).toBe(true);
  });

  it('merges back-to-back ranges so closesAt is the real closing time', () => {
    const w: WeeklyRange[] = [
      { weekday: 1, opens: '08:00', closes: '12:00' },
      { weekday: 1, opens: '12:00', closes: '20:00' },
    ];
    const s = getOpenStatus({ weekly: w, now: tunis('2026-06-08T09:00') });
    expect(s.closesAt?.toISOString()).toBe(tunis('2026-06-08T20:00').toISOString());
  });

  it('special day closed', () => {
    const special: SpecialDay[] = [{ date: '2026-06-08', closed: true, note: 'Jour férié' }];
    const s = getOpenStatus({ weekly, special, now: tunis('2026-06-08T10:00') });
    expect(s.isOpen).toBe(false);
    expect(s.reason).toBe('special_closed');
    expect(s.note).toBe('Jour férié');
    expect(s.opensAt?.toISOString()).toBe(tunis('2026-06-09T08:00').toISOString());
  });

  it('a closed special day does not cut yesterday’s past-midnight range', () => {
    const special: SpecialDay[] = [{ date: '2026-06-13', closed: true }];
    expect(isOpenNow({ weekly, special, now: tunis('2026-06-13T00:30') })).toBe(true);
    expect(isOpenNow({ weekly, special, now: tunis('2026-06-13T10:00') })).toBe(false);
  });

  it('special hours replace the weekly hours for that date', () => {
    const special: SpecialDay[] = [
      { date: '2026-06-08', closed: false, opens: '12:00', closes: '16:00' },
    ];
    expect(isOpenNow({ weekly, special, now: tunis('2026-06-08T10:00') })).toBe(false);
    const s = getOpenStatus({ weekly, special, now: tunis('2026-06-08T13:00') });
    expect(s.isOpen).toBe(true);
    expect(s.reason).toBe('special_hours');
    expect(s.closesAt?.toISOString()).toBe(tunis('2026-06-08T16:00').toISOString());
  });

  it('accepts special dates stored as DATE (UTC midnight)', () => {
    const special: SpecialDay[] = [{ date: new Date('2026-06-08T00:00:00Z'), closed: true }];
    expect(getOpenStatus({ weekly, special, now: tunis('2026-06-08T10:00') }).reason).toBe(
      'special_closed',
    );
  });

  it('Ramadan schedule overrides normal hours during Ramadan only', () => {
    const ramadan = {
      opens: '20:00',
      closes: '03:00',
      closesNextDay: true,
      note: 'Après la rupture du jeûne',
    };
    const ramadanPeriod = { start: '2026-02-18', end: '2026-03-19' };
    // Monday 2026-02-23 at 10:00: normally open, closed during Ramadan
    const morning = getOpenStatus({
      weekly,
      ramadan,
      ramadanPeriod,
      now: tunis('2026-02-23T10:00'),
    });
    expect(morning.isOpen).toBe(false);
    expect(morning.opensAt?.toISOString()).toBe(tunis('2026-02-23T20:00').toISOString());
    // Same day 21:00: open under the Ramadan schedule until 03:00
    const night = getOpenStatus({ weekly, ramadan, ramadanPeriod, now: tunis('2026-02-23T21:00') });
    expect(night.isOpen).toBe(true);
    expect(night.reason).toBe('ramadan');
    expect(night.note).toBe('Après la rupture du jeûne');
    expect(night.closesAt?.toISOString()).toBe(tunis('2026-02-24T03:00').toISOString());
    // 02:00 the next night is still open
    expect(isOpenNow({ weekly, ramadan, ramadanPeriod, now: tunis('2026-02-24T02:00') })).toBe(
      true,
    );
    // Outside Ramadan the weekly hours apply
    expect(isOpenNow({ weekly, ramadan, ramadanPeriod, now: tunis('2026-06-08T10:00') })).toBe(
      true,
    );
    expect(isOpenNow({ weekly, ramadan, ramadanPeriod, now: tunis('2026-06-08T21:00') })).toBe(
      true,
    );
    // No venue schedule → normal hours even inside Ramadan
    expect(
      isOpenNow({ weekly, ramadan: null, ramadanPeriod, now: tunis('2026-02-23T10:00') }),
    ).toBe(true);
    // Special day still wins over Ramadan
    const special: SpecialDay[] = [{ date: '2026-02-23', closed: true }];
    expect(
      isOpenNow({ weekly, special, ramadan, ramadanPeriod, now: tunis('2026-02-23T21:00') }),
    ).toBe(false);
  });

  it('finds the Ramadan period for a date', () => {
    expect(findRamadanPeriod(RAMADAN_DATES_APPROX, tunis('2026-03-01T12:00'))?.year).toBe(2026);
    expect(findRamadanPeriod(RAMADAN_DATES_APPROX, '2026-06-01')).toBeNull();
  });

  it('no hours configured', () => {
    const s = getOpenStatus({ weekly: [], now: tunis('2026-06-08T10:00') });
    expect(s).toMatchObject({ isOpen: false, reason: 'no_hours', opensAt: null, closesAt: null });
  });

  it('describeOpenStatus returns i18n keys', () => {
    const now = tunis('2026-06-08T10:00');
    expect(describeOpenStatus(getOpenStatus({ weekly, now }), now)).toEqual({
      key: 'venue.status.openUntil',
      params: { time: '23:00' },
    });
    const early = tunis('2026-06-08T07:00');
    expect(describeOpenStatus(getOpenStatus({ weekly, now: early }), early)).toEqual({
      key: 'venue.status.closedOpensAt',
      params: { time: '08:00' },
    });
    const late = tunis('2026-06-08T23:30');
    expect(describeOpenStatus(getOpenStatus({ weekly, now: late }), late).key).toBe(
      'venue.status.closedOpensTomorrowAt',
    );
    const onlyFriday: WeeklyRange[] = [{ weekday: 5, opens: '18:00', closes: '23:00' }];
    expect(describeOpenStatus(getOpenStatus({ weekly: onlyFriday, now }), now)).toEqual({
      key: 'venue.status.closedOpensDayAt',
      params: { time: '18:00', weekday: 5 },
    });
    expect(describeOpenStatus(getOpenStatus({ weekly: [], now }), now).key).toBe(
      'venue.status.noHours',
    );
  });
});

describe('hours helpers', () => {
  it('groups weekly hours Monday first', () => {
    const grouped = groupWeeklyHours(weekly);
    expect(grouped.map((d) => d.weekday)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(grouped[6]?.ranges).toHaveLength(2);
  });

  it('detects overlapping ranges', () => {
    expect(findOverlappingDays(weekly)).toEqual([]);
    expect(
      findOverlappingDays([
        { weekday: 2, opens: '08:00', closes: '14:00' },
        { weekday: 2, opens: '13:00', closes: '20:00' },
      ]),
    ).toEqual([2]);
  });

  it('isMenuActive handles windows, including across midnight', () => {
    expect(isMenuActive(null, null, tunis('2026-06-08T10:00'))).toBe(true);
    expect(isMenuActive('07:00', '11:00', tunis('2026-06-08T10:00'))).toBe(true);
    expect(isMenuActive('07:00', '11:00', tunis('2026-06-08T11:00'))).toBe(false);
    expect(isMenuActive('19:00', '02:00', tunis('2026-06-08T01:00'))).toBe(true);
    expect(isMenuActive('19:00', '02:00', tunis('2026-06-08T12:00'))).toBe(false);
  });

  it('localWeekBounds is Monday → Monday in Tunis', () => {
    const { start, end } = localWeekBounds(tunis('2026-06-10T15:00'));
    expect(start.toISOString()).toBe(tunis('2026-06-08T00:00').toISOString());
    expect(end.toISOString()).toBe(tunis('2026-06-15T00:00').toISOString());
  });
});

describe('rrule', () => {
  it('parses and validates rules', () => {
    expect(parseRRule('FREQ=WEEKLY;BYDAY=WE,SA;INTERVAL=2')).toMatchObject({
      freq: 'WEEKLY',
      interval: 2,
      byDay: [3, 6],
    });
    expect(parseRRule('RRULE:FREQ=DAILY;COUNT=5')).toMatchObject({ freq: 'DAILY', count: 5 });
    expect(isValidRRule('FREQ=YEARLY')).toBe(false);
    expect(isValidRRule('FREQ=WEEKLY;BYDAY=XX')).toBe(false);
    expect(isValidRRule('nonsense')).toBe(false);
    expect(isValidRRule('')).toBe(false);
    expect(buildRRule({ freq: 'WEEKLY', byDay: [3] })).toBe('FREQ=WEEKLY;BYDAY=WE');
    expect(buildRRule({ freq: 'DAILY', interval: 2, until: '2026-07-01' })).toBe(
      'FREQ=DAILY;INTERVAL=2;UNTIL=20260701',
    );
  });

  const footballNight = {
    startsAt: tunis('2026-06-10T20:00'), // Wednesday
    endsAt: tunis('2026-06-10T23:00'),
    rrule: 'FREQ=WEEKLY;BYDAY=WE',
  };

  it('expands a weekly event inside a window, keeping the wall-clock time', () => {
    const occ = expandOccurrences(
      footballNight,
      tunis('2026-06-15T00:00'),
      tunis('2026-07-06T00:00'),
    );
    expect(occ.map((o) => o.startsAt.toISOString())).toEqual([
      tunis('2026-06-17T20:00').toISOString(),
      tunis('2026-06-24T20:00').toISOString(),
      tunis('2026-07-01T20:00').toISOString(),
    ]);
    expect(occ[0]?.endsAt.toISOString()).toBe(tunis('2026-06-17T23:00').toISOString());
  });

  it('never returns occurrences before the first one', () => {
    expect(
      expandOccurrences(footballNight, tunis('2026-06-01T00:00'), tunis('2026-06-11T00:00')),
    ).toHaveLength(1);
  });

  it('honours COUNT, UNTIL and INTERVAL', () => {
    const win: [Date, Date] = [tunis('2026-06-01T00:00'), tunis('2026-12-31T00:00')];
    expect(
      expandOccurrences({ ...footballNight, rrule: 'FREQ=WEEKLY;COUNT=3' }, ...win),
    ).toHaveLength(3);
    expect(
      expandOccurrences({ ...footballNight, rrule: 'FREQ=WEEKLY;UNTIL=20260624' }, ...win),
    ).toHaveLength(3);
    const biweekly = expandOccurrences(
      { ...footballNight, rrule: 'FREQ=WEEKLY;INTERVAL=2;COUNT=3' },
      ...win,
    );
    expect(biweekly.map((o) => toLocalDate(o.startsAt))).toEqual([
      '2026-06-10',
      '2026-06-24',
      '2026-07-08',
    ]);
    const daily = expandOccurrences({ ...footballNight, rrule: 'FREQ=DAILY;COUNT=4' }, ...win);
    expect(daily.map((o) => toLocalDate(o.startsAt))).toEqual([
      '2026-06-10',
      '2026-06-11',
      '2026-06-12',
      '2026-06-13',
    ]);
    const monthly = expandOccurrences({ ...footballNight, rrule: 'FREQ=MONTHLY;COUNT=3' }, ...win);
    expect(monthly.map((o) => toLocalDate(o.startsAt))).toEqual([
      '2026-06-10',
      '2026-07-10',
      '2026-08-10',
    ]);
  });

  it('single events and next occurrence', () => {
    const single = { startsAt: tunis('2026-06-10T20:00'), endsAt: tunis('2026-06-10T23:00') };
    expect(
      expandOccurrences(single, tunis('2026-06-10T00:00'), tunis('2026-06-11T00:00')),
    ).toHaveLength(1);
    expect(
      expandOccurrences(single, tunis('2026-06-11T00:00'), tunis('2026-06-12T00:00')),
    ).toHaveLength(0);
    expect(nextOccurrence(footballNight, tunis('2026-06-11T00:00'))?.startsAt.toISOString()).toBe(
      tunis('2026-06-17T20:00').toISOString(),
    );
    expect(isEventPast(single, tunis('2026-06-11T00:00'))).toBe(true);
    expect(isEventPast(single, tunis('2026-06-10T21:00'))).toBe(false);
    expect(isEventPast(footballNight, tunis('2030-01-01T00:00'))).toBe(false);
    expect(
      isEventPast({ ...footballNight, rrule: 'FREQ=WEEKLY;COUNT=2' }, tunis('2026-07-01T00:00')),
    ).toBe(true);
  });
});
