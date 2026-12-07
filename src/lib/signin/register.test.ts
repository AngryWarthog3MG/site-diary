import test from 'node:test';
import assert from 'node:assert/strict';
import { awstClock, eventClock, splitDay, hoursOnSite, leftAt, leftAtStated, outClock, recordedAt, mustAskLeavingTime, statedInstant, leavingTimeProblem, type SignInRow } from './register.ts';

const row = (over: Partial<SignInRow>): SignInRow => ({
  id: 'x', person_name: 'Danny Rowe', company: null, person_kind: 'crew', inducted: true,
  signed_in_at: '2026-09-14T23:05:00Z', signed_in_on_device_at: '2026-09-14T23:05:00Z',
  signed_out_at: null, signed_out_on_device_at: null, ...over,
});

test('times print in Perth time, by hand', () => {
  assert.equal(awstClock('2026-09-14T23:05:00Z'), '07:05');
  assert.equal(awstClock(null), '—');
  assert.equal(awstClock('not a time'), '—');
});

test('the phone time is the event; the arrival is noted only when it disagrees', () => {
  assert.equal(eventClock('2026-09-14T23:05:00Z', '2026-09-14T23:06:10Z'), '07:06');
  assert.equal(eventClock('2026-09-14T23:05:00Z', '2026-09-15T01:00:00Z'), '07:05 (sent 09:00)');
});

test('the day splits into on site and left, each by arrival', () => {
  const rows = [
    row({ id: 'b', signed_in_on_device_at: '2026-09-14T23:30:00Z' }),
    row({ id: 'a', signed_in_on_device_at: '2026-09-14T23:00:00Z', signed_out_at: '2026-09-15T07:00:00Z', signed_out_on_device_at: '2026-09-15T07:00:00Z' }),
    row({ id: 'c', signed_in_on_device_at: '2026-09-14T23:10:00Z' }),
  ];
  const { onSite, left } = splitDay(rows);
  assert.deepEqual(onSite.map((r) => r.id), ['c', 'b']);
  assert.deepEqual(left.map((r) => r.id), ['a']);
});

test('hours on site round to the quarter hour and are null while still on site', () => {
  assert.equal(hoursOnSite(row({})), null);
  assert.equal(hoursOnSite(row({ signed_out_at: '2026-09-15T07:40:00Z', signed_out_on_device_at: '2026-09-15T07:40:00Z' })), 8.5);
});

// README R196: the supervisor taps at 21:47 and says the person left at 15:30.
const late = row({
  signed_in_on_device_at: '2026-09-14T22:02:00Z',        // 06:02 on the 15th
  signed_out_at: '2026-09-15T13:47:20Z', signed_out_on_device_at: '2026-09-15T13:47:00Z',   // 21:47
  signed_out_stated_at: '2026-09-15T07:30:00Z',           // 15:30
});

test('a stated leaving time is when they left; the tap is only when it was written down', () => {
  assert.equal(leftAt(late), '2026-09-15T07:30:00Z');
  assert.equal(leftAtStated(late), true);
  assert.equal(outClock(late), '15:30');
  assert.equal(hoursOnSite(late), 9.5, 'the hours run to the stated time, not to the tap');
  assert.equal(recordedAt(late, '2026-09-15'), '21:47');
  assert.equal(recordedAt({ ...late, signed_out_on_device_at: '2026-09-15T23:15:00Z' }, '2026-09-15'), '07:15 on 16/09', 'recorded the next morning says so');
});

test('with no stated time the tap stands, as it always did; an open row has left at nothing', () => {
  const tap = row({ signed_out_at: '2026-09-15T07:40:10Z', signed_out_on_device_at: '2026-09-15T07:40:00Z' });
  assert.equal(leftAt(tap), '2026-09-15T07:40:00Z');
  assert.equal(leftAtStated(tap), false);
  assert.equal(outClock(tap), '15:40');
  assert.equal(leftAt(row({})), null);
  assert.equal(leftAt(row({ signed_out_stated_at: '2026-09-15T07:30:00Z' })), null, 'a stated time on an open row is not a sign-out');
});

test('the gate asks when they left on an earlier day, and late today', () => {
  assert.equal(mustAskLeavingTime('2026-09-15', '2026-09-15', '15:40'), false);
  assert.equal(mustAskLeavingTime('2026-09-15', '2026-09-15', '18:00'), true);
  assert.equal(mustAskLeavingTime('2026-09-14', '2026-09-15', '07:00'), true);
});

test('a clock on the sign-in day is an instant in Perth, or nothing', () => {
  assert.equal(statedInstant('2026-09-15', '15:30'), '2026-09-15T07:30:00.000Z');
  assert.equal(statedInstant('2026-09-15', '25:00'), null);
  assert.equal(statedInstant('2026-09-15', ''), null);
});

test('a leaving time before the sign-in or still to come is refused on the screen, as the database refuses it', () => {
  const now = new Date('2026-09-15T13:47:00Z');           // 21:47 on site
  assert.equal(leavingTimeProblem(late, '2026-09-15', '15:30', now), null);
  assert.equal(leavingTimeProblem(late, '2026-09-15', '05:30', now), 'That is not after they signed in at 06:02.');
  assert.equal(leavingTimeProblem(late, '2026-09-15', '22:30', now), 'That time has not happened yet.');
  assert.match(leavingTimeProblem(late, '2026-09-15', '', now) ?? '', /Give the time they left/);
});
