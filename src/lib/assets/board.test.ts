import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardRows, byType, checkLine, countViews, inView, type MachineFacts } from './board.ts';
import { assetRegister } from '../registers/assets.ts';
import { assetVerdict, type AssetRow, type CheckoutFacts, type MeterFacts, type ProfileRow } from './model.ts';

const today = '2026-12-16';
const asset = (over: Partial<AssetRow> = {}): AssetRow => ({
  id: 'a1', org_id: 'o', plant_id: null, asset_class: 'electrical', name: 'Lead', asset_no: null, barcode: null, category: null, make_model: null, serial_no: null,
  ownership: 'own', supplier: null, hire_ref: null, location: null, purchased_on: null, notes: null, active: true, retired_reason: null, ...over,
});
const profile = (over: Partial<ProfileRow> = {}): ProfileRow => ({
  id: 'p1', asset_id: 'a1', kind: 'test', label: 'Test and tag', basis: null, every: 3, unit: 'month', first_due_on: '2027-03-01',
  every_hours: null, start_hours: null, assigned_to: null, priority: 'normal', active: true, notes: null, ...over,
});
const machine = (over: Partial<MachineFacts> = {}): MachineFacts => ({
  inspection_basis: null, inspection_interval_months: null, registration_required: false, registration_no: null, registration_expires_on: null, records: [], jobs: [], ...over,
});
const verdict = (a: AssetRow, p: ProfileRow[] = [], r: MeterFacts[] = [], c: CheckoutFacts[] = []) => assetVerdict(a, p, [], r, c, today);

test('a machine with its own inspection never reads as "No checks set"', () => {
  const v = verdict(asset({ id: 'm', plant_id: 'pl', asset_class: 'plant' }));
  assert.equal(checkLine(v, machine(), today).text, 'No checks set');
  const annual = machine({ inspection_basis: 'annual', records: [{ kind: 'inspection', done_on: '2026-06-01', next_due_on: null, outcome: 'pass' }] });
  assert.deepEqual(checkLine(v, annual, today), { label: 'Inspection', text: 'Due 01/06/2027', status: 'upcoming', due: '2027-06-01' });
  assert.equal(checkLine(v, machine({ inspection_basis: 'annual' }), today).text, 'None on record');
});

test('the worst check is the one said: a lapsed registration over a service not yet due', () => {
  const v = verdict(asset({ plant_id: 'pl', asset_class: 'plant' }), [profile()]);
  const line = checkLine(v, machine({ registration_required: true, registration_no: 'X1', registration_expires_on: '2026-12-01' }), today);
  assert.equal(line.label, 'Registration');
  assert.equal(line.status, 'overdue');
  assert.match(line.text, /not to be used/);
});

test('a date says the date, a meter says the hours', () => {
  assert.equal(checkLine(verdict(asset(), [profile({ first_due_on: '2026-12-01' })]), null, today).text, 'Overdue — was due 01/12/2026');
  const byHours = profile({ every: null, unit: null, first_due_on: null, every_hours: 250, start_hours: 1000 });
  assert.equal(checkLine(verdict(asset(), [byHours], [{ reading: 1300, read_on: today, source: 'reading' }]), null, today).text, 'Overdue — was due at 1,250 h');
  // Both clocks, over on the meter only: the meter is what is said.
  const both = profile({ every_hours: 250, start_hours: 1000 });
  assert.equal(checkLine(verdict(asset(), [both], [{ reading: 1300, read_on: today, source: 'reading' }]), null, today).text, 'Overdue — was due at 1,250 h');
});

test('the four lists: needs a check takes in what is late coming back, and retired is in none', () => {
  const late: CheckoutFacts = { id: 'c', asset_id: 'b', holder_name: 'Sam', project_code: null, out_at: '2026-12-01T01:00:00Z', due_back_on: '2026-12-10', in_at: null };
  const rows = boardRows([
    verdict(asset({ id: 'a1' }), [profile({ first_due_on: '2026-12-01' })]),
    verdict(asset({ id: 'b', asset_class: 'tool' }), [], [], [late]),
    verdict(asset({ id: 'c', asset_class: 'plant', plant_id: 'pl' })),
    verdict(asset({ id: 'd', active: false }), [profile({ asset_id: 'd', first_due_on: '2026-01-01' })]),
  ], { pl: machine({ jobs: ['C001'] }) }, new Set(['c']), today);
  assert.deepEqual(countViews(rows), { all: 3, job: 1, check: 2, out: 1 });
  assert.equal(rows.find((r) => r.v.asset.id === 'd')?.needsCheck, false);
  assert.deepEqual(byType(rows.filter((r) => inView(r, 'all'))).map((g) => g.type), ['plant', 'electrical', 'tool']);
});

test('the printed register says the same: a machine inspection is on it and in its counts', () => {
  const v = verdict(asset({ id: 'm', plant_id: 'pl', asset_class: 'plant' }));
  const doc = assetRegister([v], today, { pl: machine({ inspection_basis: 'annual' }) });
  const cells = doc.sections[0].rows[0];
  assert.equal(cells[6].text, 'None on record · Inspection');
  assert.equal(cells[7].text, 'Overdue');
  assert.match(doc.summary.join(' '), /1 overdue · 0 due within 30 days · 0 with nothing set/);
  assert.equal(assetRegister([v], today).sections[0].rows[0][6].text, 'Nothing set');
});
