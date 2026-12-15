import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { bindAppendix, buildAppendix, type DocFile } from './bind.ts';

async function pdf(pages: number, title?: string): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage([595, 842]);
  if (title) d.setTitle(title);
  return d.save();
}
const file = (title: string, bytes: Uint8Array | null, afterSignoff = false): DocFile => ({ title, afterSignoff, addedAt: '2026-12-15T02:00:00Z', addedBy: 'M', bytes });

test('each document is bound in whole, in the order attached, behind the record\'s own pages', async () => {
  const record = await pdf(3, 'The record');
  const { bound, appendix } = await buildAppendix([file('7-day', await pdf(2)), file('28-day', await pdf(4), true)]);
  assert.deepEqual(bound.map((b) => [b.title, b.pages, b.problem]), [['7-day', 2, undefined], ['28-day', 4, undefined]]);
  assert.equal(bound[1].afterSignoff, true);
  const out = await PDFDocument.load(await bindAppendix(record, appendix));
  assert.equal(out.getPageCount(), 9);
  assert.equal(out.getTitle(), 'The record', 'the record\'s own metadata stays');
});

test('a file that will not open is listed with why and left out; the rest still bind', async () => {
  const notPdf = new TextEncoder().encode('this is a Word file renamed .pdf');
  const { bound, appendix } = await buildAppendix([file('Broken', notPdf), file('Missing', null), file('Good', await pdf(1))]);
  assert.equal(bound[0].pages, null); assert.match(bound[0].problem ?? '', /could not be opened as a PDF/);
  assert.equal(bound[1].pages, null); assert.match(bound[1].problem ?? '', /could not be read/);
  assert.equal(bound[2].pages, 1);
  assert.equal((await PDFDocument.load(await bindAppendix(await pdf(2), appendix))).getPageCount(), 3);
});

test('past the size the PDF may be, a document is left out whole — never cut — and a smaller later one still goes in', async () => {
  const a = await pdf(2), b = await pdf(6), c = await pdf(1);
  const { bound } = await buildAppendix([file('A', a), file('B', b), file('C', c)], a.length + c.length + 10);
  assert.deepEqual(bound.map((x) => x.pages), [2, null, 1]);
  assert.match(bound[1].problem ?? '', /left out/);
});

test('nothing to bind leaves the record\'s PDF exactly as rendered', async () => {
  const record = await pdf(2);
  const none = await buildAppendix([]);
  assert.equal(none.appendix, null);
  assert.equal(await bindAppendix(record, none.appendix), record);
  const allBad = await buildAppendix([file('Missing', null)]);
  assert.equal(allBad.appendix, null);
});
