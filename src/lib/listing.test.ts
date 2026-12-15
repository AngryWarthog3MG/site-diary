import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countLists, groupRows, readList, rowMatches, type ListRow } from './listing.ts';

const rows: ListRow[] = [
  { id: '1', href: '/a', title: 'INC-001 Near miss', sub: ['Gate 2', null, false], mark: { tone: 'bad', text: 'Overdue' }, lists: ['open', 'late'], group: 'Open' },
  { id: '2', href: '/b', title: 'INC-002 Hazard', alert: 'No control in place', lists: ['open'], group: 'Open', find: 'excavator' },
  { id: '3', href: '/c', title: 'INC-003', lists: ['closed'], group: 'Closed' },
];
const tabs = [{ key: 'open', label: 'Open' }, { key: 'late', label: 'Overdue', warn: true }, { key: 'closed', label: 'Closed' }];

test('a count is exactly the number of lines pressing it shows', () => {
  assert.deepEqual(countLists(rows, tabs), { open: 2, late: 1, closed: 1 });
});
test('the finder wants every word, anywhere on the line, drawn or not', () => {
  assert.equal(rowMatches(rows[0], 'gate near'), true);
  assert.equal(rowMatches(rows[0], 'gate hazard'), false);
  assert.equal(rowMatches(rows[1], 'EXCAVATOR control'), true);
  assert.equal(rowMatches(rows[2], '  '), true);
});
test('headings keep the order of the rows; an unknown list in the address opens the first', () => {
  assert.deepEqual(groupRows(rows).map((g) => [g.label, g.rows.length]), [['Open', 2], ['Closed', 1]]);
  assert.equal(readList('closed', tabs), 'closed');
  assert.equal(readList('nonsense', tabs), 'open');
  assert.equal(readList(null, tabs), 'open');
  assert.equal(readList(null, tabs, [rows[2]]), 'closed');
  assert.equal(readList(null, tabs, []), 'open');
});
