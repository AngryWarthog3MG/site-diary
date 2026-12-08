/**
 * Turning the office's PDF into slides, in the office's own browser (README R198).
 *
 * The server cannot do it — sharp's prebuilt binary has no PDF reader, and launching Chromium to rasterise a
 * hundred pages is exactly the load R110 warns against. So the page that uploads the deck draws each PDF page to
 * a canvas with pdf.js and uploads the JPEG. pdf.js is served from /public/pdfjs (the installed package's own two
 * files; `model.test.ts` holds them equal) and loaded with a native import the bundler is told to leave alone.
 *
 * Browser only. Never import this from a server component.
 */
import { MAX_PAGES } from './model';

/** The long edge of a stored slide, in pixels — sharp on a phone held upright, about 150 KB a slide. */
export const SLIDE_LONG_EDGE = 1600;
export const MAX_DECK_BYTES = 50 * 1024 * 1024;

interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> };
  cleanup(): void;
}
interface PdfDoc { numPages: number; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> }
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: { data: Uint8Array }): { promise: Promise<PdfDoc> };
}

let loading: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  if (!loading) {
    const src = '/pdfjs/pdf.min.mjs';
    loading = (import(/* webpackIgnore: true */ /* turbopackIgnore: true */ src) as Promise<PdfJs>).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      return lib;
    });
    loading.catch(() => { loading = null; });
  }
  return loading;
}

export class DeckError extends Error {}

/**
 * Draw every page of a PDF and hand each one over as a JPEG, in order, one at a time — `onSlide` is awaited, so
 * the caller can upload a slide before the next is drawn and a hundred of them never sit in memory together.
 * Returns the number of slides.
 */
export async function renderDeck(file: File, onSlide: (page: number, total: number, jpeg: Blob) => Promise<void>): Promise<number> {
  if (file.size > MAX_DECK_BYTES) throw new DeckError('That file is over 50 MB. Export the deck as a smaller PDF.');
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...head) !== '%PDF-') throw new DeckError('That file is not a PDF. In PowerPoint: File › Export › PDF.');
  let lib: PdfJs;
  try { lib = await loadPdfJs(); } catch { throw new DeckError('The PDF reader did not load. Check the connection and try again.'); }
  let doc: PdfDoc;
  try { doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; } catch { throw new DeckError('That PDF could not be opened. Export it again and retry.'); }
  try {
    if (doc.numPages > MAX_PAGES) throw new DeckError(`That deck has ${doc.numPages} pages; the most an induction takes is ${MAX_PAGES}.`);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new DeckError('This browser cannot draw the slides. Try another browser.');
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SLIDE_LONG_EDGE / Math.max(base.width, base.height) });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      page.cleanup();
      const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      if (!jpeg) throw new DeckError(`Slide ${n} could not be drawn.`);
      await onSlide(n, doc.numPages, jpeg);
    }
    return doc.numPages;
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}
