import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canTakeOff, currentDocs, docPath, fileProblem, fmtSize, QA_DOC_MAX_BYTES, removedDocs, titleFromFile } from './documents.ts';

test('a document sits in the record\'s own folder, named by its own id', () => {
  assert.equal(docPath('p', 'r', 'd'), 'p/r/d.pdf');
});

test('the listed name comes from the file: extension off, underscores read as spaces, never blank', () => {
  assert.equal(titleFromFile('Crush_results_7_day.PDF'), 'Crush results 7 day');
  assert.equal(titleFromFile('  Lot 12   28-day.pdf'), 'Lot 12 28-day');
  assert.equal(titleFromFile('.pdf'), 'Document');
  assert.equal(titleFromFile(`${'x'.repeat(300)}.pdf`).length, 160);
});

test('only a PDF of a size the bucket takes is attached', () => {
  assert.equal(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: 5000 }), null);
  assert.equal(fileProblem({ name: 'a.pdf', type: '', size: 5000 }), null, 'no type from the browser: the name decides');
  assert.match(fileProblem({ name: 'a.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 5000 }) ?? '', /not a PDF/);
  assert.match(fileProblem({ name: 'photo.jpg', type: 'image/jpeg', size: 5000 }) ?? '', /not a PDF/);
  assert.match(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: 0 }) ?? '', /empty/);
  assert.match(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: QA_DOC_MAX_BYTES + 1 }) ?? '', /20 MB/);
  assert.equal(fileProblem({ name: 'a.pdf', type: 'application/pdf', size: QA_DOC_MAX_BYTES }), null);
});

test('what is on the record now, in the order attached; what came off, apart', () => {
  const docs = [
    { id: 'b', added_at: '2026-12-10T02:00:00Z', removed_at: null },
    { id: 'x', added_at: '2026-12-09T02:00:00Z', removed_at: '2026-12-11T00:00:00Z' },
    { id: 'a', added_at: '2026-12-08T02:00:00Z', removed_at: null },
  ];
  assert.deepEqual(currentDocs(docs).map((d) => d.id), ['a', 'b']);
  assert.deepEqual(removedDocs(docs).map((d) => d.id), ['x']);
});

test('a document comes off an open record freely, a signed one only if attached after, a voided one never', () => {
  const open = { completed_at: null, voided_at: null };
  const signed = { completed_at: '2026-12-01T00:00:00Z', voided_at: null };
  const voided = { completed_at: null, voided_at: '2026-12-02T00:00:00Z' };
  assert.equal(canTakeOff({ after_signoff: false, removed_at: null }, open), true);
  assert.equal(canTakeOff({ after_signoff: false, removed_at: null }, signed), false, 'signed with it: it stays');
  assert.equal(canTakeOff({ after_signoff: true, removed_at: null }, signed), true);
  assert.equal(canTakeOff({ after_signoff: true, removed_at: null }, voided), false);
  assert.equal(canTakeOff({ after_signoff: true, removed_at: '2026-12-03T00:00:00Z' }, signed), false, 'once');
});

test('sizes read as a person would say them', () => {
  assert.equal(fmtSize(400), '1 KB');
  assert.equal(fmtSize(356_000), '348 KB');
  assert.equal(fmtSize(1024 * 1024), '1 MB');
  assert.equal(fmtSize(2.5 * 1024 * 1024), '2.5 MB');
  assert.equal(fmtSize(20 * 1024 * 1024), '20 MB');
  assert.equal(fmtSize(null), '');
});
