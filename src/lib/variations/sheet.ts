/**
 * The variation price sheet (README R194): a variation priced in the company's own format, to go in with the monthly
 * claim. The figures are the build-up's lines (R104) — quantity, unit and rate as the office typed them; this file is
 * the rest of the sheet: the order the items print in, the totals, the words either side of the table, and what has
 * to be answered before it prints. Pure, relative imports only — node-tested.
 *
 * Nothing here estimates. An item with no quantity or no rate has no amount, the sheet will not total around it, and
 * it does not print until that is answered — a price sent with a blank in it is a price nobody can hold us to.
 */
import { lineAmount, orderLines, type CostKind } from './costs.ts';

export interface SheetLine {
  id: string;
  kind: CostKind;
  description: string;
  person_name: string | null;
  work_date: string | null;
  quantity: number | null;
  unit: string;
  rate: number | null;
  amount: number | null;
}

/**
 * Two kinds of the one sheet (README R195): a PRICE given before the work, and WORKS COMPLETED under the client's
 * site instruction. Same row, same lines — a sheet changes kind without anything re-entered. A works-completed sheet
 * no longer has a margin put on top (08/12): the rates carry it. The margin arithmetic stays for a sheet saved with
 * one before that, and because it is the twin of app.variation_claim_total.
 */
export type SheetBasis = 'price' | 'completed';

export interface PriceSheet {
  basis: SheetBasis;
  /** A margin an earlier works-completed sheet was saved with. Null — every sheet made since 08/12 — is no margin line. No screen sets one. */
  margin_percent: number | null;
  /** The site instruction the work was done under: its number, and its date. */
  instruction_ref: string | null;
  instruction_date: string | null;
  addressed_to: string | null;
  project_line: string | null;
  price_date: string | null;
  valid_days: number | null;
  scope: string | null;
  exclusions: string | null;
  closing_note: string | null;
  item_order: string[];
}

export const DEFAULT_VALID_DAYS = 30;
export const GST_PERCENT = 10;

/** The words that differ between the two kinds. */
export function sheetWords(basis: SheetBasis): { title: string; banner: string; scope: string; exclusions: string; slug: string } {
  return basis === 'completed'
    ? { title: 'Variation — works completed', banner: 'KOOBOOLONG — VARIATION, WORKS COMPLETED', scope: 'Works completed', exclusions: 'Notes', slug: 'works_completed' }
    : { title: 'Variation price', banner: 'KOOBOOLONG — VARIATION PRICE', scope: 'Scope & assumptions', exclusions: 'Exclusions', slug: 'price' };
}

/** The exclusions the company's sheet has carried — offered as a start, never put on a sheet unasked. */
export const STANDARD_EXCLUSIONS = [
  'Contaminated, hazardous or asbestos-containing material, and any testing or classification of it.',
  'Rock, buried services, obstructions and other latent conditions.',
  'Survey and set-out, design, and works outside the area described.',
  'Delays or standby caused by others. Quantities above those stated will be charged at the rates above.',
];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A line's amount: the database's own figure where it has one, else the same arithmetic. */
export const sheetAmount = (l: Pick<SheetLine, 'quantity' | 'rate' | 'amount'>): number | null => l.amount ?? lineAmount(l.quantity, l.rate);

/**
 * The items in the order they print: the order the office set, then any line it has not placed, in the build-up's
 * own order. An id on the list that is no longer a line (the line was removed) is passed over.
 */
export function sheetItems<T extends SheetLine>(lines: readonly T[], order: readonly string[]): T[] {
  const byId = new Map(lines.map((l) => [l.id, l]));
  const placed: T[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    const l = byId.get(id);
    if (l && !seen.has(id)) { placed.push(l); seen.add(id); }
  }
  return [...placed, ...orderLines(lines.filter((l) => !seen.has(l.id)))];
}

/** The whole order with one item moved up or down a place — what the screen saves when an arrow is tapped. */
export function moveItem(lines: readonly SheetLine[], order: readonly string[], id: string, by: -1 | 1): string[] {
  const ids = sheetItems(lines, order).map((l) => l.id);
  const i = ids.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return ids;
}

/**
 * So many per cent of an amount, to the cent, half up — in whole cents and hundredths of a per cent, so it comes out
 * as the database's `round(cost * pct / 100, 2)` does and never a float's cent short (a tenth of 19,131.25 is 1,913.13).
 */
export function percentOf(amount: number, percent: number): number {
  return Math.floor((Math.round(amount * 100) * Math.round(percent * 100) + 5000) / 10000) / 100;
}

/** A variation's claim: the cost of its lines plus the margin on it — the TS twin of app.variation_claim_total; change both together. */
export function claimTotal(cost: number, marginPercent: number | null | undefined): number {
  return marginPercent == null ? round2(cost) : round2(cost + percentOf(cost, marginPercent));
}

export interface SheetTotals {
  /** The priced items added up. */
  cost: number;
  /** The margin on the cost, where the sheet names one; null where it does not. */
  margin: number | null;
  marginPercent: number | null;
  /** Ex GST: the cost, with the margin on it where there is one. */
  subtotal: number;
  gst: number;
  total: number;
  unpriced: number;
}
/** The priced items added up, the margin where there is one, GST at ten per cent, the total. Unpriced items are counted, never added as nothing. */
export function sheetTotals(lines: readonly Pick<SheetLine, 'quantity' | 'rate' | 'amount'>[], marginPercent: number | null = null): SheetTotals {
  let cost = 0; let unpriced = 0;
  for (const l of lines) { const a = sheetAmount(l); if (a == null) unpriced += 1; else cost += a; }
  cost = round2(cost);
  const margin = marginPercent == null ? null : percentOf(cost, marginPercent);
  const subtotal = round2(cost + (margin ?? 0));
  const gst = percentOf(subtotal, GST_PERCENT);
  return { cost, margin, marginPercent, subtotal, gst, total: round2(subtotal + gst), unpriced };
}

/** 10 · 12.5 — a percentage as it is said. */
export const fmtPercent = (n: number) => String(Math.round(n * 100) / 100);

/** The days the work was done on, from the lines that carry one: first to last. Null where no line says. */
export function worksPeriod(lines: readonly Pick<SheetLine, 'work_date'>[]): { from: string; to: string } | null {
  const days = lines.map((l) => l.work_date).filter((d): d is string => Boolean(d)).sort();
  return days.length ? { from: days[0], to: days[days.length - 1] } : null;
}

/** The instruction's number where the variation's title already carries it ("SI#0611 – …") — offered, never saved unasked. */
export function guessInstructionRef(title: string): string | null {
  const m = /\bS\.?I\.?\s*#?\s*-?\s*\d[\w/]*/i.exec(title);
  return m ? m[0].replace(/\s+/g, '') : null;
}

/** What has to be answered before the sheet prints. Empty means it is ready to send. */
export function sheetProblems(sheet: (Pick<PriceSheet, 'addressed_to' | 'price_date'> & Partial<Pick<PriceSheet, 'basis' | 'instruction_ref' | 'instruction_date'>>) | null, lines: readonly SheetLine[]): string[] {
  const out: string[] = [];
  if (lines.length === 0) out.push('There are no items yet — add the labour, plant and materials in the build-up above.');
  const blank = lines.filter((l) => sheetAmount(l) == null);
  if (blank.length) out.push(`${blank.length} item${blank.length === 1 ? ' has' : 's have'} no quantity or no rate: ${blank.slice(0, 4).map((l) => l.description).join('; ')}${blank.length > 4 ? '…' : ''}.`);
  if (!sheet?.addressed_to?.trim()) out.push('Say who the price is to.');
  if (!sheet?.price_date) out.push(sheet?.basis === 'completed' ? 'Give the sheet its date.' : 'Give the price its date.');
  // Works completed stand on the instruction to do them: its number or its date has to be on the sheet.
  if (sheet?.basis === 'completed' && !sheet.instruction_ref?.trim() && !sheet.instruction_date) out.push('Give the site instruction’s number or its date.');
  return out;
}

/** A block of typed text as the sheet's dot points: one to a line, a typed bullet or dash dropped, blank lines gone. */
export function bullets(text: string | null | undefined): string[] {
  return (text ?? '').split(/\r?\n/).map((l) => l.replace(/^\s*(?:[•·\-–—*]|\d+[.)])\s*/, '').trim()).filter(Boolean);
}

/** The unit as the sheet prints it. */
export function unitShort(unit: string): string {
  const u = unit.trim();
  return u === 'hour' ? 'hr' : u === 'allowance' ? 'allow' : u === 'lump sum' ? 'LS' : u;
}

/** 2,880 · 0.5 · 12.25 — a quantity with its thousands marked, by hand so a PDF prints it the same anywhere. */
export function fmtQty(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const [whole, frac] = String(round2(n)).split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac ? `.${frac}` : ''}`;
}

/** $90,180.00 — always to the cent, as a price is written. A figure nobody stated is a dash, never $0.00. */
export function fmtPrice(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const [whole, frac] = round2(Math.abs(n)).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 16 November 2026 — the date as the sheet writes it. */
export function fmtLongDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '—';
}

/** The line the sheet closes on: its own if one was typed, else the standing one built from who it is to and how long it stands. */
export function closingLine(sheet: Pick<PriceSheet, 'closing_note' | 'valid_days' | 'addressed_to'> & Partial<Pick<PriceSheet, 'basis' | 'margin_percent' | 'instruction_ref' | 'instruction_date'>>): string {
  if (sheet.closing_note?.trim()) return sheet.closing_note.trim();
  const who = sheet.addressed_to?.trim();
  const whose = who ? `${who}'s` : 'the client\'s';
  if (sheet.basis === 'completed') {
    const ref = sheet.instruction_ref?.trim();
    return `Works carried out under ${whose} site instruction${ref ? ` ${ref}` : ''}${sheet.instruction_date ? ` dated ${fmtLongDate(sheet.instruction_date)}` : ''}`
      + `${sheet.margin_percent != null ? `, priced at cost plus ${fmtPercent(sheet.margin_percent)}%` : ''}.`;
  }
  const days = sheet.valid_days ?? DEFAULT_VALID_DAYS;
  return `Price valid for ${days} days and subject to ${whose} written instruction before works start.`;
}
