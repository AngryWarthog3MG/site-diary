import test from 'node:test';
import assert from 'node:assert/strict';
import { personNudgeDue, personNudge, digestDue, digestRows, gateDigest, MAX_SIGNOUT_REMINDERS, type OpenSignIn } from './remind.ts';

// 06:02 Perth on 2026-12-08 is 22:02 UTC on the 7th.
const row = (over: Partial<OpenSignIn> = {}): OpenSignIn => ({
  id: 'a', project_id: 'p', person_name: 'Danny Rowe', signin_date: '2026-12-08',
  signed_in_on_device_at: '2026-12-07T22:02:00Z', signout_reminders: 0, signout_reminded_at: null, signout_digest_at: null, ...over,
});
const at = (perth: string) => new Date(`2026-12-08T${perth}:00+08:00`);

test('someone still signed in at the firing is told, on the day they signed in', () => {
  assert.equal(personNudgeDue(row(), at('16:00'), '2026-12-08'), true);
  assert.equal(personNudgeDue(row({ signin_date: '2026-12-07' }), at('16:00'), '2026-12-08'), false, 'an earlier day is gate duty’s to close');
});

test('someone who has only just signed in is not told to sign out', () => {
  assert.equal(personNudgeDue(row({ signed_in_on_device_at: '2026-12-08T06:30:00Z' }), at('16:00'), '2026-12-08'), false);
  assert.equal(personNudgeDue(row({ signed_in_on_device_at: '2026-12-08T06:30:00Z' }), at('17:00'), '2026-12-08'), true);
});

test('the same firing twice tells nobody twice, and three is the cap', () => {
  const told = row({ signout_reminders: 1, signout_reminded_at: at('16:00').toISOString() });
  assert.equal(personNudgeDue(told, at('16:10'), '2026-12-08'), false);
  assert.equal(personNudgeDue(told, at('17:00'), '2026-12-08'), true);
  assert.equal(personNudgeDue(row({ signout_reminders: MAX_SIGNOUT_REMINDERS, signout_reminded_at: at('18:00').toISOString() }), at('20:00'), '2026-12-08'), false);
});

test('the first word is a prompt; the later ones say what to do if they have gone', () => {
  assert.deepEqual(personNudge(row(), 'Curtin'), { title: 'Still signed in — Curtin', body: 'In since 06:02. Tap to sign out when you leave.' });
  assert.match(personNudge(row({ signout_reminders: 1 }), 'Curtin').body, /ask your supervisor to sign you out with the time you left/);
});

test('gate duty gets the list from the hour a tap stops standing for the leaving time, each row once', () => {
  assert.equal(digestDue('17:00'), false);
  assert.equal(digestDue('18:00'), true);
  const rows = [row(), row({ id: 'b', signout_digest_at: at('18:00').toISOString() }), row({ id: 'c', signin_date: '2026-12-07' })];
  assert.deepEqual(digestRows(rows, '2026-12-08').map((r) => r.id), ['a']);
});

test('the list names people, and says how many it left out', () => {
  assert.deepEqual(gateDigest(['Danny Rowe'], 'C001'), { title: '1 still signed in — C001', body: 'Danny Rowe. Sign them out with the time they left.' });
  const many = gateDigest(['A', 'B', 'C', 'D', 'E', 'F', 'G'], 'C001');
  assert.equal(many.title, '7 still signed in — C001');
  assert.equal(many.body, 'A, B, C, D, E and 2 more. Sign each out with the time they left.');
});
