/**
 * The variation price sheet as the inside of a page (README R194), in the company's own layout: who it is to, the
 * project, the variation, the date and how long the price stands; the items at their rates; subtotal, GST and total;
 * scope and assumptions; exclusions; the closing line. Pure strings — every figure arrives already worked out.
 */
import { bullets, closingLine, fmtLongDate, fmtPrice, fmtQty, sheetAmount, sheetItems, sheetTotals, unitShort, type PriceSheet, type SheetLine } from './sheet.ts';

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const VARIATION_PRICE_CSS = [
  '.vps__meta{display:grid;grid-template-columns:1fr 1fr;gap:1.5mm 8mm;font-size:9.5pt;margin:0}',
  '.vps__meta p{margin:0} .vps__meta .lbl{margin-bottom:0.6mm}',
  '.vps__meta .vps__wide{grid-column:1 / -1}',
  '.vps table{width:100%;border-collapse:collapse;font-size:9pt}',
  '.vps th{font-size:7.5pt;text-align:left;vertical-align:bottom}',
  '.vps td{vertical-align:top;padding-top:1.3mm;padding-bottom:1.3mm}',
  '.vps tr{break-inside:avoid}',
  '.vps .n{text-align:right;white-space:nowrap}',
  '.vps .vps__no{width:9mm} .vps .vps__qty{width:18mm} .vps .vps__unit{width:14mm} .vps .vps__rate{width:27mm} .vps .vps__amt{width:31mm}',
  '.vps tfoot td{border-top:0.5pt solid #C9D1CE;font-weight:600}',
  '.vps tfoot tr.vps__total td{font-size:10.5pt;font-weight:700;border-top:0.9pt solid #131A1E}',
  '.vps ul{margin:0;padding-left:4.5mm;font-size:9pt} .vps li{margin:0 0 1mm}',
  '.vps__closing{font-size:9.5pt;font-weight:600;margin:0}',
].join(' ');

export interface VariationPriceHead {
  orgName: string;
  logo: string;
  /** V-002 */
  ref: string;
  title: string;
  /** The client's own reference for it, where they gave one. */
  clientRef: string | null;
  /** The project as it prints when the sheet has no line of its own. */
  projectFallback: string;
}

export function variationPriceBodyHtml(head: VariationPriceHead, sheet: PriceSheet, lines: readonly SheetLine[]): string {
  const items = sheetItems(lines, sheet.item_order);
  const totals = sheetTotals(items);
  const scope = bullets(sheet.scope);
  const exclusions = bullets(sheet.exclusions);
  const days = sheet.valid_days ?? 30;
  const list = (rows: string[]) => `<ul>${rows.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`;
  return [
    '<div class="docket vps">',
    `<header class="head"><div class="head__left"><p class="lbl">${head.logo ? `<img class="brandmark" src="${head.logo}" alt="" /> ` : ''}${esc(head.orgName)}</p><h1>Variation price</h1><p class="mono sub">${esc(head.ref)}${head.clientRef ? ` · ${esc(head.clientRef)}` : ''}</p></div>`,
    `<div class="head__right"><p class="lbl">Date</p><p class="mono">${esc(fmtLongDate(sheet.price_date))}</p></div></header>`,
    '<section class="sect"><div class="vps__meta">',
    `<div><p class="lbl">To</p><p>${esc(sheet.addressed_to ?? '—')}</p></div>`,
    `<div><p class="lbl">Project</p><p>${esc(sheet.project_line ?? head.projectFallback)}</p></div>`,
    `<div class="vps__wide"><p class="lbl">Variation</p><p>${esc(head.title)}</p></div>`,
    `<div><p class="lbl">Variation ref</p><p class="mono">${esc(head.ref)}${head.clientRef ? ` · client ref ${esc(head.clientRef)}` : ''}</p></div>`,
    `<div><p class="lbl">Price valid</p><p>${days} days from ${esc(fmtLongDate(sheet.price_date))}</p></div>`,
    '</div></section>',
    '<section class="sect"><table>',
    '<thead><tr><th class="vps__no">Item</th><th>Description</th><th class="n vps__qty">Qty</th><th class="vps__unit">Unit</th><th class="n vps__rate">Rate (ex GST)</th><th class="n vps__amt">Amount (ex GST)</th></tr></thead>',
    `<tbody>${items.map((l, i) => `<tr><td class="mono">${i + 1}</td><td>${esc(l.description)}</td><td class="n mono">${esc(fmtQty(l.quantity))}</td><td>${esc(unitShort(l.unit))}</td><td class="n mono">${esc(fmtPrice(l.rate))}</td><td class="n mono">${esc(fmtPrice(sheetAmount(l)))}</td></tr>`).join('')}</tbody>`,
    '<tfoot>',
    `<tr><td></td><td colspan="4">Subtotal (ex GST)</td><td class="n mono">${esc(fmtPrice(totals.subtotal))}</td></tr>`,
    `<tr><td></td><td colspan="4">GST (10%)</td><td class="n mono">${esc(fmtPrice(totals.gst))}</td></tr>`,
    `<tr class="vps__total"><td></td><td colspan="4">Total (inc GST)</td><td class="n mono">${esc(fmtPrice(totals.total))}</td></tr>`,
    '</tfoot></table></section>',
    scope.length ? `<section class="sect"><p class="lbl">Scope &amp; assumptions</p>${list(scope)}</section>` : '',
    exclusions.length ? `<section class="sect"><p class="lbl">Exclusions</p>${list(exclusions)}</section>` : '',
    `<section class="sect"><p class="vps__closing">${esc(closingLine(sheet))}</p></section>`,
    '</div>',
  ].join('');
}
