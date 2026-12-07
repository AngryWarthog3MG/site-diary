import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGateWeek, gateWeekSummary, howSignedOut, type GateFact, type DiaryDay } from './report.ts';

const TODAY = '2026-12-10';
const fact = (over: Partial<GateFact> = {}): GateFact => ({
  projectId: 'p1', projectCode: 'C001', date: '2026-12-08', personName: 'Danny Rowe',
  signedInAt: '2026-12-07T22:00:00Z', leftAt: '2026-12-08T07:30:00Z', stated: false, outBySelf: true, ...over,
});

test('a sign-in ends one of five ways, and an open row today is not a miss yet', () => {
  assert.equal(howSignedOut(fact(), TODAY), 'self');
  assert.equal(howSignedOut(fact({ outBySelf: false }), TODAY), 'other');
  assert.equal(howSignedOut(fact({ outBySelf: null }), TODAY), 'other');
  assert.equal(howSignedOut(fact({ outBySelf: false, stated: true }), TODAY), 'given');
  assert.equal(howSignedOut(fact({ outBySelf: true, stated: true }), TODAY), 'given', 'a stated time is a stated time, whoever gave it');
  assert.equal(howSignedOut(fact({ leftAt: null }), TODAY), 'never');
  assert.equal(howSignedOut(fact({ leftAt: null, date: TODAY }), TODAY), 'on_site');
});

test('one row per person, however the name is cased, with the jobs they were on', () => {
  const week = buildGateWeek([
    fact(),
    fact({ personName: 'danny  rowe', date: '2026-12-09', projectId: 'p2', projectCode: 'C010', leftAt: null }),
    fact({ personName: 'Ada Lowe' }),
  ], [], TODAY);
  const danny = week.people.find((p) => p.key === 'danny rowe')!;
  assert.deepEqual([danny.signIns, danny.self, danny.never], [2, 1, 1]);
  assert.deepEqual(danny.jobs, ['C001', 'C010']);
  assert.equal(week.people[0].key, 'danny rowe', 'the one with a miss is first');
  assert.equal(week.totals.signIns, 3);
});

test('a late tap reads as over twelve hours; a stated time does not', () => {
  const week = buildGateWeek([
    fact({ outBySelf: false, leftAt: '2026-12-08T14:10:00Z' }),                       // 06:00 to 22:10
    fact({ date: '2026-12-09', signedInAt: '2026-12-08T22:00:00Z', outBySelf: false, stated: true, leftAt: '2026-12-09T07:30:00Z' }),
  ], [], TODAY);
  assert.deepEqual([week.people[0].other, week.people[0].given, week.people[0].over12], [1, 1, 1]);
});

test('a day on the diary with no sign-in is counted once, and only where the gate has no row for that job and day', () => {
  const diary: DiaryDay[] = [
    { projectId: 'p1', projectCode: 'C001', date: '2026-12-08', personName: 'Danny Rowe' },   // signed in: not counted
    { projectId: 'p1', projectCode: 'C001', date: '2026-12-09', personName: 'Danny Rowe' },   // no sign-in
    { projectId: 'p1', projectCode: 'C001', date: '2026-12-09', personName: 'DANNY ROWE' },   // the same day twice
    { projectId: 'p2', projectCode: 'C010', date: '2026-12-08', personName: 'Danny Rowe' },   // signed in on the other job only
    { projectId: 'p1', projectCode: 'C001', date: '2026-12-11', personName: 'Danny Rowe' },   // not happened yet
    { projectId: 'p1', projectCode: 'C001', date: '2026-12-09', personName: 'Kel Brady' },    // never at the gate at all
  ];
  const week = buildGateWeek([fact()], diary, TODAY);
  assert.equal(week.people.find((p) => p.key === 'danny rowe')!.diaryNoGate, 2);
  const kel = week.people.find((p) => p.key === 'kel brady')!;
  assert.deepEqual([kel.signIns, kel.diaryNoGate], [0, 1]);
  assert.equal(week.totals.diaryNoGate, 3);
});

test('the summary says what the week came to, and nothing when the gate saw nobody', () => {
  assert.equal(gateWeekSummary(buildGateWeek([], [], TODAY)), null);
  const week = buildGateWeek([fact(), fact({ date: '2026-12-09', leftAt: null }), fact({ date: TODAY, leftAt: null })], [], TODAY);
  assert.equal(gateWeekSummary(week), '3 sign-ins · 1 signed out by the person · 1 never signed out · 1 still on site');
});
