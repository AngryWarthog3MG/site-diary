'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { registerNumber } from '@/lib/claims/register';
import { buildUpOpen } from '@/lib/variations/costs';
import type { PriceSheetData } from '@/lib/variations/sheet-load';
import {
  DEFAULT_VALID_DAYS, STANDARD_EXCLUSIONS, bullets, closingLine, fmtLongDate, fmtPrice, fmtQty, moveItem, sheetAmount, sheetItems, sheetProblems, sheetTotals, unitShort,
  type PriceSheet,
} from '@/lib/variations/sheet';

/**
 * The variation's price sheet (README R194): the build-up above, laid out the way the company sends a price — who it
 * is to, the project, the date and how long it stands, the items in the order they should read, the totals, the scope
 * and assumptions, the exclusions — and printed to go in with the monthly claim. The figures are the build-up's
 * lines and are changed there; this is everything else on the page. It is kept while the variation is raised or
 * priced, and once the variation is submitted it reads as what was sent.
 */
export function PriceSheetBlock({ data, canManage, today }: { data: PriceSheetData; canManage: boolean; today: string }) {
  const router = useRouter();
  const { register: reg, sheet, defaults, lines } = data;
  const editable = canManage && buildUpOpen(reg.status);
  const [to, setTo] = useState(sheet?.addressed_to ?? defaults.addressed_to ?? '');
  const [projectLine, setProjectLine] = useState(sheet?.project_line ?? defaults.project_line);
  const [date, setDate] = useState(sheet?.price_date ?? today);
  const [validDays, setValidDays] = useState(String(sheet?.valid_days ?? DEFAULT_VALID_DAYS));
  const [scope, setScope] = useState(sheet?.scope ?? '');
  const [exclusions, setExclusions] = useState(sheet?.exclusions ?? '');
  const [closing, setClosing] = useState(sheet?.closing_note ?? '');
  const [order, setOrder] = useState<string[]>(sheet?.item_order ?? []);
  // A sheet nobody has saved yet is unsaved from the start: the page shows what it would say, the PDF waits for Save.
  const [dirty, setDirty] = useState(!sheet);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);
  const touch = () => { setDirty(true); setMsg(null); };

  const days = Number(validDays);
  const daysOk = Number.isInteger(days) && days >= 1 && days <= 365;
  const draft: PriceSheet = useMemo(() => ({
    addressed_to: to.trim() || null, project_line: projectLine.trim() || null, price_date: date || null, valid_days: daysOk ? days : null,
    scope: scope.trim() || null, exclusions: exclusions.trim() || null, closing_note: closing.trim() || null, item_order: order,
  }), [to, projectLine, date, days, daysOk, scope, exclusions, closing, order]);
  const items = useMemo(() => sheetItems(lines, order), [lines, order]);
  const totals = useMemo(() => sheetTotals(items), [items]);
  const problems = useMemo(() => [...sheetProblems(draft, lines), ...(daysOk ? [] : ['The price stands for a whole number of days, 1 to 365.']), ...(date && date > today ? ['A price is dated the day it is given, not a day ahead.'] : [])], [draft, lines, daysOk, date, today]);
  const ref = registerNumber(reg.seq);

  async function save() {
    if (!editable || busy) return;
    if (!daysOk) { setMsg({ kind: 'bad', text: 'The price stands for a whole number of days, 1 to 365.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const { error } = await createClient().from('variation_price_sheets').upsert({
        register_id: reg.id, project_id: reg.project_id, addressed_to: draft.addressed_to, project_line: draft.project_line, price_date: draft.price_date,
        valid_days: draft.valid_days, scope: draft.scope, exclusions: draft.exclusions, closing_note: draft.closing_note,
        // Only lines that still exist, in the order shown.
        item_order: items.map((l) => l.id),
      }, { onConflict: 'register_id' });
      if (error) throw new Error(/row-level security/i.test(error.message) ? 'Your role on this job does not keep the price sheet.' : error.message);
      setDirty(false); setMsg({ kind: 'ok', text: 'Saved.' }); router.refresh();
    } catch (err) { setMsg({ kind: 'bad', text: err instanceof Error ? err.message : 'The sheet did not save.' }); }
    finally { setBusy(false); }
  }

  const move = (id: string, by: -1 | 1) => { setOrder(moveItem(lines, order, id, by)); touch(); };
  const startExclusions = () => { setExclusions((cur) => [cur.trim(), ...STANDARD_EXCLUSIONS.filter((x) => !cur.includes(x))].filter(Boolean).join('\n')); touch(); };

  return (
    <section className="bu-section vps" id="price-sheet">
      <h2 className="bu-h">Variation price sheet</h2>
      <p className="caption">
        The build-up above, set out the way we send a price, to print and put in with the monthly claim. Change a figure in the
        build-up; set everything else here.{!editable && !buildUpOpen(reg.status) ? ` ${ref} has been ${reg.status}, so this reads as what was sent — move it back to Priced to change it.` : ''}
      </p>

      <div className="vps-sheet">
        <p className="vps-sheet__title">KOOBOOLONG — VARIATION PRICE</p>
        <p className="vps-sheet__meta">To: <strong>{draft.addressed_to ?? '—'}</strong> &nbsp;|&nbsp; Project: <strong>{draft.project_line ?? data.project.name}</strong></p>
        <p className="vps-sheet__meta">Variation: <strong>{reg.title}</strong></p>
        <p className="vps-sheet__meta">Date: <strong>{fmtLongDate(draft.price_date)}</strong> &nbsp;|&nbsp; Variation ref: <strong className="mono">{ref}</strong>{reg.vr_ref ? <> &nbsp;|&nbsp; Client ref: <strong>{reg.vr_ref}</strong></> : null} &nbsp;|&nbsp; Price valid {draft.valid_days ?? DEFAULT_VALID_DAYS} days</p>
        <div className="claims-tablewrap">
          <table className="claims-table vps-sheet__table">
            <thead><tr><th>Item</th><th>Description</th><th className="n">Qty</th><th>Unit</th><th className="n">Rate (ex GST)</th><th className="n">Amount (ex GST)</th>{editable && <th aria-label="Order" />}</tr></thead>
            <tbody>
              {items.length === 0 && <tr><td colSpan={editable ? 7 : 6} className="caption">No items yet — add the labour, plant and materials in the build-up above.</td></tr>}
              {items.map((l, i) => {
                const amount = sheetAmount(l);
                return (
                  <tr key={l.id}>
                    <td className="mono">{i + 1}</td>
                    <td>{l.description}</td>
                    <td className="n mono">{fmtQty(l.quantity)}</td>
                    <td>{unitShort(l.unit)}</td>
                    <td className="n mono">{fmtPrice(l.rate)}</td>
                    <td className={`n mono${amount == null ? ' claims-flag' : ''}`}>{amount == null ? 'Not priced' : fmtPrice(amount)}</td>
                    {editable && (
                      <td className="vps-sheet__move">
                        <button type="button" className="quotebtn" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(l.id, -1)}>▲</button>
                        <button type="button" className="quotebtn" aria-label={`Move item ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(l.id, 1)}>▼</button>
                      </td>
                    )}
                  </tr>
                );
              })}
              <tr className="dw-total"><td /><td colSpan={4}>Subtotal (ex GST)</td><td className="n mono">{fmtPrice(totals.subtotal)}</td>{editable && <td />}</tr>
              <tr className="dw-total"><td /><td colSpan={4}>GST (10%)</td><td className="n mono">{fmtPrice(totals.gst)}</td>{editable && <td />}</tr>
              <tr className="dw-total"><td /><td colSpan={4}><strong>Total (inc GST)</strong></td><td className="n mono"><strong>{fmtPrice(totals.total)}</strong></td>{editable && <td />}</tr>
            </tbody>
          </table>
        </div>
        {bullets(draft.scope).length > 0 && (<><p className="label">Scope &amp; assumptions</p><ul className="vps-sheet__list">{bullets(draft.scope).map((b, i) => <li key={i}>{b}</li>)}</ul></>)}
        {bullets(draft.exclusions).length > 0 && (<><p className="label">Exclusions</p><ul className="vps-sheet__list">{bullets(draft.exclusions).map((b, i) => <li key={i}>{b}</li>)}</ul></>)}
        <p className="vps-sheet__closing">{closingLine(draft)}</p>
      </div>

      {editable && (
        <div className="vps-form">
          <div className="signin__grid">
            <label className="fieldcell"><span className="label">To</span>
              <input className="field field--sm" value={to} placeholder="Who the price is to" onChange={(e) => { setTo(e.target.value); touch(); }} /></label>
            <label className="fieldcell"><span className="label">Project, as it should print</span>
              <input className="field field--sm" value={projectLine} placeholder={`${data.project.name} (Job 1234)`} onChange={(e) => { setProjectLine(e.target.value); touch(); }} /></label>
            <label className="fieldcell"><span className="label">Date of the price</span>
              <input className="field field--sm" type="date" value={date} max={today} onChange={(e) => { setDate(e.target.value); touch(); }} /></label>
            <label className="fieldcell"><span className="label">Price valid for (days)</span>
              <input className="field field--sm" inputMode="numeric" value={validDays} onChange={(e) => { setValidDays(e.target.value.replace(/[^\d]/g, '')); touch(); }} /></label>
          </div>
          <label className="fieldcell"><span className="label">Scope &amp; assumptions · one to a line</span>
            <textarea className="field" rows={4} value={scope} placeholder={'Supply, place and compact…\nBased on 4 weeks on site.'} onChange={(e) => { setScope(e.target.value); touch(); }} /></label>
          <label className="fieldcell"><span className="label">Exclusions · one to a line</span>
            <textarea className="field" rows={4} value={exclusions} placeholder="What the price does not cover" onChange={(e) => { setExclusions(e.target.value); touch(); }} /></label>
          <div className="dw-rates__form">
            <button type="button" className="quotebtn" onClick={startExclusions}>Start from our standard exclusions</button>
            <span className="caption">Adds the four the company’s sheet has carried; change or remove any of them.</span>
          </div>
          <label className="fieldcell"><span className="label">Closing line · leave blank for the standing one</span>
            <input className="field field--sm" value={closing} placeholder={closingLine({ closing_note: null, valid_days: daysOk ? days : null, addressed_to: to })} onChange={(e) => { setClosing(e.target.value); touch(); }} /></label>
        </div>
      )}

      {problems.length > 0 && <p className="notice gap">Before it prints: {problems.join(' ')}</p>}
      {msg && <p className={`notice${msg.kind === 'bad' ? ' alert' : ''}`} role="status">{msg.text}</p>}
      <div className="dw-rates__form" style={{ marginTop: '0.8rem' }}>
        {editable && <button type="button" className="button" disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : dirty ? 'Save the price sheet' : 'Saved'}</button>}
        {!dirty && problems.length === 0
          ? <a className="button button--quiet" href={`/api/variations/${reg.id}/pdf`} target="_blank" rel="noreferrer">Print the variation price (PDF)</a>
          : <span className="caption">{dirty && editable ? 'Save the sheet, then it prints.' : 'It prints once the points above are answered.'}</span>}
      </div>
    </section>
  );
}
