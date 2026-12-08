import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inductionToken, linkExpiry, readInductionToken } from './link.ts';

const U = '11111111-1111-4111-8111-111111111182';
const O = 'aaaaaaaa-0000-4000-8000-000000000082';
const NOW = 1_800_000_000;
const SECRET = 'test-secret-not-a-real-key';

test('a token says who it is for, until it lapses', () => {
  const t = inductionToken({ userId: U, orgId: O, expires: linkExpiry(NOW) }, SECRET);
  assert.deepEqual(readInductionToken(t, SECRET, NOW), { userId: U, orgId: O });
  assert.deepEqual(readInductionToken(t, SECRET, NOW + 13 * 24 * 3600), { userId: U, orgId: O });
  assert.equal(readInductionToken(t, SECRET, NOW + 15 * 24 * 3600), null);
});

test('a token that has been altered, or signed with another key, is nobody\'s', () => {
  const t = inductionToken({ userId: U, orgId: O, expires: linkExpiry(NOW) }, SECRET);
  const [payload, sig] = t.split('.');
  const other = Buffer.from(`${U.replace(/1/g, '2')}.${O}.${linkExpiry(NOW)}`).toString('base64url');
  assert.equal(readInductionToken(`${other}.${sig}`, SECRET, NOW), null, 'another person under the same signature');
  const later = Buffer.from(`${U}.${O}.${linkExpiry(NOW) + 999999}`).toString('base64url');
  assert.equal(readInductionToken(`${later}.${sig}`, SECRET, NOW), null, 'a later date under the same signature');
  assert.equal(readInductionToken(`${payload}.${sig.slice(0, -2)}xx`, SECRET, NOW), null);
  assert.equal(readInductionToken(t, 'another-key', NOW), null);
  assert.equal(readInductionToken(t, '', NOW), null);
});

test('rubbish is refused without throwing', () => {
  for (const bad of [null, undefined, 42, '', 'abc', 'a.b.c', '.', `${'x'.repeat(500)}.y`]) assert.equal(readInductionToken(bad, SECRET, NOW), null);
});

test('the token is safe to put in a link as it is', () => {
  const t = inductionToken({ userId: U, orgId: O, expires: linkExpiry(NOW) }, SECRET);
  assert.match(t, /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.equal(encodeURIComponent(t), t);
});
