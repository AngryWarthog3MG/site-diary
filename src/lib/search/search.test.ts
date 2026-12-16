import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orFilter, readDay, readQuery, refNumber, wordsFor, worthAsking } from './query.ts';
import { INNER_PAGES, findPages, pageHref, pagesFor } from './pages.ts';
import { NAV_GROUPS, viewerFor } from '../nav.ts';

const titles = (q: string, role: 'admin' | 'labourer' | 'supervisor' = 'admin') => findPages(pagesFor(viewerFor({ role }, 2)), readQuery(q).words).map((p) => p.title);

test('a day is read only when it is one, the Australian way round', () => {
  assert.equal(readDay('12/11/2026'), '2026-11-12');
  assert.equal(readDay('3/2/26'), '2026-02-03');
  assert.equal(readDay('31/02/2026'), null);
  assert.deepEqual(readQuery('prestart 12/12/2026'), { words: ['prestart'], date: '2026-12-12' });
});

test('nothing typed can reach the filter as syntax', () => {
  const q = readQuery('a",id.eq.1) %_* crush(ed)');
  assert.ok(q.words.every((w) => !/[%_*\\"'(),:;]/.test(w)));
  assert.equal(orFilter(['title', 'code'], 'kerb'), 'title.ilike."%kerb%",code.ilike."%kerb%"');
  assert.equal(readQuery('a b c d e f g h').words.length, 6);
  assert.equal(worthAsking(readQuery('  % , ')), false);
  assert.equal(worthAsking(readQuery('k')), false);
});

test('a record is found by its number however it is typed', () => {
  for (const w of ['INC-003', 'inc3', 'inc-3']) assert.equal(refNumber(w, 'INC'), 3);
  assert.equal(refNumber('incident', 'INC'), null);
  assert.equal(orFilter(['item'], 'ord-12', 'ORD'), 'item.ilike."%ord-12%",seq.eq.12');
});

test('the word for the sort of record is not looked for inside it', () => {
  assert.deepEqual(wordsFor(['permits', 'trench'], ['permit']), ['trench']);
});

test('pages are found by name first, then by the words people use', () => {
  assert.equal(titles('dayworks')[0], 'Dayworks schedule');
  assert.equal(titles('payroll')[0], 'Timesheets');
  assert.ok(titles('msds').includes('Chemicals & SDS'));
  assert.ok(titles('itp').includes('ITPs & ITRs'));
  assert.ok(titles('white card').includes('White cards'));
});

test('search never offers a door the person does not have', () => {
  const doors = pagesFor(viewerFor({ role: 'labourer' }, 1)).map((p) => p.href);
  for (const no of ['/entries', '/claims', '/staff', '/timesheets#add', '/safety#injuries', '/signin/gate']) assert.ok(!doors.includes(no), no);
  assert.deepEqual(titles('rates', 'supervisor').filter((t) => t === 'Rates'), []);
});

test('an inner page belongs to a door that exists, and no two share an address', () => {
  const doors = new Set(NAV_GROUPS.flatMap((g) => g.items.map((i) => i.name)));
  for (const p of INNER_PAGES) assert.ok(doors.has(p.under), p.under);
  const hrefs = INNER_PAGES.map((p) => p.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
});

test('the job goes before the tab', () => {
  assert.equal(pageHref('/environment#legal', 'J'), '/environment?project=J#legal');
  assert.equal(pageHref('/registers?r=plant', 'J'), '/registers?r=plant&project=J');
  assert.equal(pageHref('/portfolio', 'J'), '/portfolio');
});
