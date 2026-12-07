import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bullets, claimTotal, closingLine, fmtLongDate, fmtPrice, fmtQty, guessInstructionRef, moveItem, percentOf, sheetItems, sheetProblems, sheetTotals, sheetWords, unitShort, worksPeriod, type SheetLine } from './sheet.ts';

const line = (id: string, over: Partial<SheetLine> = {}): SheetLine => ({ id, kind: 'other', description: `Item ${id}`, person_name: null, work_date: null, quantity: 1, unit: 'each', rate: 10, amount: 10, ...over });
// A sheet of invented items, each amount the quantity times the rate to the cent, added up by hand.
const SENT: SheetLine[] = [
  line('1', { kind: 'labour', description: 'Labour — 2 operators', quantity: 120, unit: 'hour', rate: 98.5, amount: 11820 }),
  line('2', { kind: 'plant', description: 'Excavator — dry hire', quantity: 6, unit: 'day', rate: 612.4, amount: 3674.4 }),
  line('3', { description: 'Plant fuel', quantity: 310, unit: 'L', rate: 2.85, amount: 883.5 }),
  line('4', { description: 'Mobilisation & demobilisation', quantity: 2, unit: 'trip', rate: 450, amount: 900 }),
  line('5', { description: 'Water for dust suppression', quantity: 1, unit: 'allowance', rate: 375.25, amount: 375.25 }),
  line('6', { kind: 'material', description: 'Mulch — supply & deliver', quantity: 18, unit: 't', rate: 64.9, amount: 1168.2 }),
  line('7', { description: 'Green waste — tip fees', quantity: 7.5, unit: 't', rate: 41.32, amount: 309.9 }),
];

test('the totals are the sheet\'s own: subtotal, ten per cent, the total', () => {
  assert.deepEqual(sheetTotals(SENT), { cost: 19131.25, margin: null, marginPercent: null, subtotal: 19131.25, gst: 1913.13, total: 21044.38, unpriced: 0 });
  // The database's amount is trusted where it is given; without it, the same arithmetic.
  assert.deepEqual(sheetTotals(SENT.map((l) => ({ ...l, amount: null }))).total, 21044.38);
});

test('an item with no quantity or no rate is counted, never added as nothing', () => {
  const t = sheetTotals([line('a'), line('b', { rate: null, amount: null }), line('c', { quantity: null, amount: null })]);
  assert.deepEqual([t.cost, t.subtotal, t.gst, t.total, t.unpriced], [10, 10, 1, 11, 2]);
});

test('the items print in the order the office set, the rest after in the build-up\'s order', () => {
  const lines = [line('m', { kind: 'material', description: 'Mulch' }), line('l', { kind: 'labour', description: 'Labour' }), line('p', { kind: 'plant', description: 'Plant' })];
  assert.deepEqual(sheetItems(lines, []).map((l) => l.id), ['l', 'p', 'm']);
  assert.deepEqual(sheetItems(lines, ['m', 'gone', 'm']).map((l) => l.id), ['m', 'l', 'p']);
  assert.deepEqual(moveItem(lines, [], 'm', -1), ['l', 'm', 'p']);
  assert.deepEqual(moveItem(lines, ['l', 'm', 'p'], 'l', 1), ['m', 'l', 'p']);
  assert.deepEqual(moveItem(lines, [], 'l', -1), ['l', 'p', 'm']);
});

test('it does not print with something unanswered', () => {
  assert.deepEqual(sheetProblems({ addressed_to: 'Head Contractor', price_date: '2026-11-16' }, SENT), []);
  assert.deepEqual(sheetProblems(null, []), ['There are no items yet — add the labour, plant and materials in the build-up above.', 'Say who the price is to.', 'Give the price its date.']);
  assert.deepEqual(sheetProblems({ addressed_to: ' ', price_date: '2026-11-16' }, [line('a', { rate: null, amount: null, description: 'Tip fees' })]), ['1 item has no quantity or no rate: Tip fees.', 'Say who the price is to.']);
});

test('typed text becomes dot points; figures print as a price is written', () => {
  assert.deepEqual(bullets('• Supply and place.\n\n- Based on 4 weeks.\n  3) Plant is dry hire.  '), ['Supply and place.', 'Based on 4 weeks.', 'Plant is dry hire.']);
  assert.deepEqual(bullets(null), []);
  assert.equal(fmtPrice(90180), '$90,180.00');
  assert.equal(fmtPrice(4.51), '$4.51');
  assert.equal(fmtPrice(19131.25), '$19,131.25');
  assert.equal(fmtPrice(null), '—');
  assert.equal(fmtQty(2880), '2,880');
  assert.equal(fmtQty(0.5), '0.5');
  assert.equal(fmtQty(null), '—');
  assert.equal(unitShort('hour'), 'hr');
  assert.equal(unitShort('allowance'), 'allow');
  assert.equal(unitShort('t'), 't');
  assert.equal(fmtLongDate('2026-11-16'), '16 November 2026');
});

test('the closing line is the standing one unless its own was typed', () => {
  assert.equal(closingLine({ closing_note: null, valid_days: 30, addressed_to: 'Head Contractor' }), "Price valid for 30 days and subject to Head Contractor's written instruction before works start.");
  assert.equal(closingLine({ closing_note: null, valid_days: null, addressed_to: null }), "Price valid for 30 days and subject to the client's written instruction before works start.");
  assert.equal(closingLine({ closing_note: ' As agreed on site. ', valid_days: 14, addressed_to: 'Head Contractor' }), 'As agreed on site.');
});

test('cost plus: the margin is a line of its own, to the cent, and the claim is the cost with it on', () => {
  // The database's own cases (suite 79): 275 → 302.50; 290 at 12.5% → 326.25; a tenth of 19,131.25 is 1,913.125 → 1,913.13.
  assert.equal(claimTotal(275, 10), 302.5);
  assert.equal(claimTotal(290, 12.5), 326.25);
  assert.equal(percentOf(19131.25, 10), 1913.13);
  assert.equal(claimTotal(19131.25, 10), 21044.38);
  assert.equal(claimTotal(290, null), 290);
  assert.equal(claimTotal(290, 0), 290);
  const t = sheetTotals(SENT, 10);
  assert.deepEqual(t, { cost: 19131.25, margin: 1913.13, marginPercent: 10, subtotal: 21044.38, gst: 2104.44, total: 23148.82, unpriced: 0 });
});

test('works completed: its own words, the instruction it stands on, the days it was done', () => {
  assert.equal(sheetWords('completed').scope, 'Works completed');
  assert.equal(sheetWords('price').exclusions, 'Exclusions');
  const sheet = { addressed_to: 'Head Contractor', price_date: '2026-12-07', basis: 'completed' as const, instruction_ref: null, instruction_date: null };
  assert.deepEqual(sheetProblems(sheet, SENT), ['Give the site instruction’s number or its date.']);
  assert.deepEqual(sheetProblems({ ...sheet, instruction_ref: 'SI#0611' }, SENT), []);
  assert.deepEqual(sheetProblems({ ...sheet, instruction_date: '2026-11-20' }, SENT), []);
  assert.equal(closingLine({ closing_note: null, valid_days: null, addressed_to: 'Head Contractor', basis: 'completed', margin_percent: 10, instruction_ref: 'SI#0611', instruction_date: '2026-11-20' }),
    "Works carried out under Head Contractor's site instruction SI#0611 dated 20 November 2026, priced at cost plus 10%.");
  assert.equal(closingLine({ closing_note: null, valid_days: null, addressed_to: null, basis: 'completed', margin_percent: null, instruction_ref: null, instruction_date: null }), "Works carried out under the client's site instruction.");
  assert.deepEqual(worksPeriod([line('a', { work_date: '2026-11-24' }), line('b'), line('c', { work_date: '2026-11-21' })]), { from: '2026-11-21', to: '2026-11-24' });
  assert.equal(worksPeriod([line('a')]), null);
  assert.equal(guessInstructionRef('SI#0611- Old Brand Drive - Grass & Mulch Reinstatement'), 'SI#0611');
  assert.equal(guessInstructionRef('Site instruction SI 42 kerb relay'), 'SI42');
  assert.equal(guessInstructionRef('Import cracker dust'), null);
});
