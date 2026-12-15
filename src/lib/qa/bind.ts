import { PDFDocument } from 'pdf-lib';
import type { BoundDoc } from './documents.ts';

/** The most the bound documents may add to one record's PDF; past it a document is listed and left out, never cut. */
export const BIND_MAX_BYTES = 40 * 1024 * 1024;

export interface DocFile {
  title: string; afterSignoff: boolean; addedAt: string; addedBy: string | null;
  /** The file as stored, or null when it could not be read. */
  bytes: Uint8Array | null;
}

/**
 * The record's documents as one run of pages (README R200), each exactly as it was received — nothing redrawn,
 * re-encoded or stamped. A file that will not open (protected, damaged, not really a PDF) or that would take the PDF
 * past its size is NOT bound in, and says so: the sheet lists it with the reason, and it is read from the record on
 * the screen. Built before the record is rendered, so the record's own list can say what follows it.
 */
export async function buildAppendix(files: DocFile[], maxBytes = BIND_MAX_BYTES): Promise<{ bound: BoundDoc[]; appendix: Uint8Array | null }> {
  const out = await PDFDocument.create();
  const bound: BoundDoc[] = [];
  let used = 0;
  for (const f of files) {
    const base = { title: f.title, afterSignoff: f.afterSignoff, addedAt: f.addedAt, addedBy: f.addedBy };
    if (!f.bytes) { bound.push({ ...base, pages: null, problem: 'the file could not be read' }); continue; }
    if (used + f.bytes.length > maxBytes) { bound.push({ ...base, pages: null, problem: 'left out to keep this PDF a size that can be sent' }); continue; }
    try {
      const src = await PDFDocument.load(f.bytes, { updateMetadata: false });
      const pages = await out.copyPages(src, src.getPageIndices());
      if (pages.length === 0) { bound.push({ ...base, pages: null, problem: 'the file has no pages' }); continue; }
      for (const page of pages) out.addPage(page);
      used += f.bytes.length;
      bound.push({ ...base, pages: pages.length });
    } catch (err) {
      const protectedFile = err instanceof Error && /encrypt/i.test(err.message);
      bound.push({ ...base, pages: null, problem: protectedFile ? 'the file is password-protected' : 'the file could not be opened as a PDF' });
    }
  }
  if (!bound.some((b) => b.pages)) return { bound, appendix: null };
  return { bound, appendix: await out.save() };
}

/** The record's own PDF with the appendix behind it. The record's pages, metadata and file id are untouched. */
export async function bindAppendix(recordPdf: Uint8Array, appendix: Uint8Array | null): Promise<Uint8Array> {
  if (!appendix) return recordPdf;
  const doc = await PDFDocument.load(recordPdf, { updateMetadata: false });
  const tail = await PDFDocument.load(appendix, { updateMetadata: false });
  const pages = await doc.copyPages(tail, tail.getPageIndices());
  for (const page of pages) doc.addPage(page);
  return doc.save();
}
