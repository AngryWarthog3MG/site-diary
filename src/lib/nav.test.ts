import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NAV_GROUPS, navFor, viewerFor } from './nav.ts';
import { SCREENS } from './roles.ts';

const doors = NAV_GROUPS.flatMap((g) => g.items);

test('every screen has a door, and no door is drawn twice', () => {
  const hrefs = doors.map((d) => d.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  const drawn = new Set(doors.map((d) => d.screen).filter(Boolean));
  // Home draws itself; a labourer's own plant check is a row on their home (README R162), not a menu item.
  assert.deepEqual(SCREENS.filter((s) => !drawn.has(s)), ['today', 'plant_check']);
});

test('no two doors share a name, in the drawer or in the rail', () => {
  const twice = (names: string[]) => names.filter((n, i) => names.indexOf(n) !== i);
  assert.deepEqual(twice(doors.map((d) => d.name)), []);
  assert.deepEqual(twice(doors.map((d) => d.short ?? d.name)), []);
});

test('headings stay few, unique and worth opening', () => {
  const labels = NAV_GROUPS.map((g) => g.label);
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(NAV_GROUPS.length <= 12, 'a new heading needs an old one folded — README R201');
  for (const g of NAV_GROUPS) assert.ok(g.items.length >= 3 && g.items.length <= 8, `${g.label} holds ${g.items.length}`);
});

test('a labourer gets their own doors and nothing of the company', () => {
  const got = navFor(viewerFor({ role: 'labourer' }, 2));
  assert.deepEqual(got.map((g) => [g.label, g.items.map((i) => i.href)]), [
    ['Daily records', ['/signin']],
    ['Safety & environment', ['/incidents', '/forms', '/emergency', '/chemicals']],
    ['Documents & setup', ['/procedures']],
    ['For you', ['/prestart/sign', '/swms/sign', '/inbox', '/my-details']],
  ]);
});
