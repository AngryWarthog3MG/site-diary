import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageOn, changes, cleanTickets, isDay, newKey, NONE_DECLARED, ticketLabel, updateIsEmpty, validateSignup, validateUpdate, type PersonDetails } from './model.ts';

const TODAY = '2026-12-08';
const good = (over: Record<string, unknown> = {}) => ({
  name: '  Kel   Brady ', email: ' Kel@Example.com ', phone: '0400 000 081', ownEmployee: false, employer: 'Brady Earthmoving',
  emergencyContact: 'Pat Brady 0400 111 081', dateOfBirth: '1990-04-12', address: '1 Example St, Perth', hasMedical: false, medical: '',
  tickets: [{ type: 'white_card', number: 'WC81', issuedOn: '2020-01-01', expiresOn: null }], ...over,
});

test('a sign-up is tidied, and "nothing medical" is kept as an answer', () => {
  const r = validateSignup(good(), TODAY);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.value.name, 'Kel Brady');
  assert.equal(r.value.email, 'kel@example.com');
  assert.equal(r.value.employer, 'Brady Earthmoving');
  assert.equal(r.value.medical, NONE_DECLARED);
  assert.equal(r.value.tickets.length, 1);
});

test('the company\'s own employee has no employer named', () => {
  const r = validateSignup(good({ ownEmployee: true, employer: 'ignored' }), TODAY);
  assert.ok(r.ok && r.value.employer === null);
});

test('what a sign-up must carry', () => {
  const bad = (over: Record<string, unknown>, fragment: string) => {
    const r = validateSignup(good(over), TODAY);
    assert.ok(!r.ok, `expected a refusal for ${JSON.stringify(over)}`);
    if (!r.ok) assert.match(r.reason, new RegExp(fragment, 'i'));
  };
  bad({ name: 'Kel' }, 'first and last name');
  bad({ email: 'kel@' }, 'email');
  bad({ phone: '12345' }, 'mobile');
  bad({ phone: 'call me' }, 'mobile');
  bad({ emergencyContact: 'Pat' }, 'emergency');
  bad({ emergencyContact: 'Pat Brady' }, 'phone number for your emergency contact');
  bad({ dateOfBirth: null }, 'date of birth');
  bad({ dateOfBirth: '2020-01-01' }, 'date of birth');
  bad({ dateOfBirth: '1990-02-31' }, 'date of birth');
  bad({ address: '' }, 'address');
  bad({ hasMedical: undefined }, 'medical question');
  bad({ hasMedical: true, medical: '' }, 'supervisor should know');
  bad({ ownEmployee: undefined }, 'who you work for');
  bad({ ownEmployee: false, employer: '' }, 'company you work for');
});

test('medical notes are kept as written when there are some', () => {
  const r = validateSignup(good({ hasMedical: true, medical: ' Allergic to bee stings — carries an EpiPen ' }), TODAY);
  assert.ok(r.ok && r.value.medical === 'Allergic to bee stings — carries an EpiPen');
});

test('tickets: which one, sane dates, and a limit', () => {
  assert.deepEqual(cleanTickets(undefined, TODAY), { ok: true, value: [] });
  const bad = (t: unknown, fragment: string) => {
    const r = cleanTickets(t, TODAY);
    assert.ok(!r.ok);
    if (!r.ok) assert.match(r.reason, new RegExp(fragment, 'i'));
  };
  bad([{ type: 'pilot' }], 'which ticket');
  bad([{ type: 'other' }], 'what the "Other" ticket is');
  bad([{ type: 'first_aid', issuedOn: '2027-01-01' }], 'future');
  bad([{ type: 'first_aid', issuedOn: '2024-01-01', expiresOn: '2023-01-01' }], 'expires before');
  bad([{ type: 'first_aid', expiresOn: 'soon' }], 'date does not look right');
  bad(Array.from({ length: 13 }, () => ({ type: 'white_card' })), '12 tickets');
  const ok = cleanTickets([{ type: 'other', notes: ' Dogging ', number: ' D1 ', expiresOn: '2028-01-01' }], TODAY);
  assert.ok(ok.ok && ok.value[0].notes === 'Dogging' && ok.value[0].number === 'D1' && ok.value[0].issuedOn === null);
  assert.equal(ticketLabel('other', 'Dogging'), 'Other — Dogging');
  assert.equal(ticketLabel('white_card'), 'White card');
});

test('an update needs no date of birth or address, but still answers the medical question', () => {
  const r = validateUpdate({ phone: '0400 333 081', emergencyContact: 'Lee Tan 0400 444 081', hasMedical: true, medical: 'Asthma' }, TODAY);
  assert.ok(r.ok && r.value.dateOfBirth === null && r.value.address === null && r.value.medical === 'Asthma');
  assert.ok(!validateUpdate({ phone: '0400 333 081', emergencyContact: 'Lee Tan 0400 444 081' }, TODAY).ok);
});

test('what an update changes: a blank clears nothing, a match is not a change', () => {
  const current: PersonDetails = { phone: '0400 333 081', emergencyContact: 'Lee Tan 0400 444 081', dateOfBirth: '1988-02-03', address: '9 Sample Rd', medical: null };
  const asked: PersonDetails = { phone: '0400  333 081', emergencyContact: 'Sam Tan 0400 555 081', dateOfBirth: null, address: null, medical: NONE_DECLARED };
  const c = changes(current, asked);
  assert.deepEqual(c.map((x) => x.field), ['emergencyContact', 'medical']);
  assert.equal(c[0].was, 'Lee Tan 0400 444 081');
  assert.equal(c[1].was, null);
  assert.ok(updateIsEmpty(current, { ...current, tickets: [] }));
  assert.ok(!updateIsEmpty(current, { ...current, tickets: [{ type: 'first_aid', number: null, issuedOn: null, expiresOn: null, notes: null }] }));
});

test('days, ages and keys', () => {
  assert.ok(isDay('2024-02-29') && !isDay('2023-02-29') && !isDay('1/2/2024'));
  assert.equal(ageOn('1990-12-09', TODAY), 35);
  assert.equal(ageOn('1990-12-08', TODAY), 36);
  const k = newKey();
  assert.equal(k.length, 32);
  assert.match(k, /^[a-z2-9]+$/);
  assert.notEqual(k, newKey());
});
