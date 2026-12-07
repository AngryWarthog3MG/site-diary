'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { registerNumber } from '@/lib/claims/register';
import { buildUpOpen } from '@/lib/variations/costs';
import type { PriceSheetData } from '@/lib/variations/sheet-load';
import { itemText } from '@/lib/variations/sheet-html';
import {
  DEFAULT_VALID_DAYS, STANDARD_EXCLUSIONS, bullets, closingLine, fmtLongDate, fmtPercent, fmtPrice, fmtQty, guessInstructionRef, moveItem, sheetAmount,
  sheetItems, sheetProblems, sheetTotals, sheetWords, unitShort, worksPeriod,
  type PriceSheet, type SheetBasis,
} from '@/lib/variations/sheet';

/**
 * The variation's sheet (README R194, R195): the build-up above, laid out the way the company sends it, and printed
 * to go in with the monthly claim. Two kinds of the one sheet — a PRICE given before the work, or WORKS COMPLETED
 * under the client's site instruction — and changing kind re-enters nothing: the items, the
 * addressee, the project line and the text all stay. The figures are the build-up's lines and are changed there; this
 * is everything else on the page. It is kept while the variation is raised or priced, and once the variation is
 * submitted it reads as what was sent.
 *
 * No margin is added on top (08/12, Mitchell: "remove the margin, as it will be added to the costs already") — the
 * rates in the build-up are what is charged. A sheet saved before that with a margin still shows and totals it, so
 * no figure moves unseen, and offers one tap to take it off; nothing on the screen can put one on.
 */
export function PriceSheetBlock({ data, canManage, today }: { data: PriceSheetData; canManage: boolean; today: string }) {
  const router = useRouter();
  const { register: reg, sheet, defaults, lines } = data;
  const editable = canManage && buildUpOpen(reg.status);
  const [basis, setBasis] = useState<SheetBasis>(sheet?.basis ?? 'price');
  // Only ever a margin an earlier sheet was saved with; it can be taken off here, never set.
  const [margin, setMargin] = useState<number | null>(sheet?.basis === 'completed' ? sheet.margin_percent : null);
  const [instructionRef, setInstructionRef] = useState(sheet?.instruction_ref ?? '');
  const [instructionDate, setInstructionDate] = useState(sheet?.instruction_date ?? '');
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
  const completed = basis === 'completed';
  const words = sheetWords(basis);

  // Changing kind keeps everything typed. Where the variation's title already carries the instruction's number,
  // works completed offers it — shown here and saved only with the sheet.
  const choose = (next: SheetBasis) => {
    if (next === basis) return;
    setBasis(next);
    if (next === 'completed') {
      if (instructionRef.trim() === '') setInstructionRef(guessInstructionRef(reg.title) ?? '');
    }
    touch();
  };

  const days = Number(validDays);
  const daysOk = Number.isInteger(days) && days >= 1 && days <= 365;
  const draft: PriceSheet = useMemo(() => ({
    basis,
    margin_percent: completed ? margin : null,
    instruction_ref: completed ? instructionRef.trim() || null : sheet?.instruction_ref ?? null,
    instruction_date: completed ? instructionDate || null : sheet?.instruction_date ?? null,
    addressed_to: to.trim() || null, project_line: projectLine.trim() || null, price_date: date || null, valid_days: daysOk ? days : null,
    scope: scope.trim() || null, exclusions: exclusions.trim() || null, closing_note: closing.trim() || null, item_order: order,
  }), [basis, completed, margin, instructionRef, instructionDate, sheet, to, projectLine, date, days, daysOk, scope, exclusions, closing, order]);
  const items = useMemo(() => sheetItems(lines, order), [lines, order]);
  const totals = useMemo(() => sheetTotals(items, draft.margin_percent), [items, draft.margin_percent]);
  const period = completed ? worksPeriod(items) : null;
  const showDay = completed && items.some((l) => l.work_date);
  const problems = useMemo(() => [
    ...sheetProblems(draft, lines),
    ...(completed || daysOk ? [] : ['The price stands for a whole number of days, 1 to 365.']),
    ...(date && date > today ? ['A sheet is dated the day it is given, not a day ahead.'] : []),
    ...(completed && instructionDate && instructionDate > today ? ['An instruction is dated the day it was given, not a day ahead.'] : []),
  ], [draft, lines, completed, daysOk, date, instructionDate, today]);
  const ref = registerNumber(reg.seq);
  const cols = (showDay ? 7 : 6) + (editable ? 1 : 0);
  const span = showDay ? 5 : 4;

  async function save() {
    if (!editable || busy) return;
    if (!completed && !daysOk) { setMsg({ kind: 'bad', text: 'The price stands for a whole number of days, 1 to 365.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const { error } = await createClient().from('variation_price_sheets').upsert({
        register_id: reg.id, project_id: reg.project_id,
        basis: draft.basis, margin_percent: draft.margin_percent, instruction_ref: draft.instruction_ref, instruction_date: draft.instruction_date,
        addressed_to: draft.addressed_to, project_line: draft.project_line, price_date: draft.price_date,
        valid_days: daysOk ? days : (sheet?.valid_days ?? null), scope: draft.scope, exclusions: draft.exclusions, closing_note: draft.closing_note,
        // Only lines that still exist, in the order shown.
        item_order: items.map((l) => l.id),
      }, { onConflict: 'register_id' });
      if (error) throw new Error(/row-level security/i.test(error.message) ? 'Your role on this job does not keep the variation sheet.' : error.message);
      setDirty(false); setMsg({ kind: 'ok', text: 'Saved.' }); router.refresh();
    } catch (err) { setMsg({ kind: 'bad', text: err instanceof Error ? err.message : 'The sheet did not save.' }); }
    finally { setBusy(false); }
  }

  const move = (id: string, by: -1 | 1) => { setOrder(moveItem(lines, order, id, by)); touch(); };
  const startExclusions = () => { setExclusions((cur) => [cur.trim(), ...STANDARD_EXCLUSIONS.filter((x) => !cur.includes(x))].filter(Boolean).join('\n')); touch(); };
  const instruction = [draft.instruction_ref, draft.instruction_date ? `dated ${fmtLongDate(draft.instruction_date)}` : null].filter(Boolean).join(' ');
  const footRow = (label: React.ReactNode, value: number, strong = false) => (
    <tr className="dw-total"><td /><td colSpan={span}>{strong ? <strong>{label}</strong> : label}</td><td className="n mono">{strong ? <strong>{fmtPrice(value)}</strong> : fmtPrice(value)}</td>{editable && <td />}</tr>
  );

  return (
    <section className="bu-section vps" id="price-sheet">
      <h2 className="bu-h">Variation sheet</h2>
      <p className="caption">
        The build-up above, set out the way we send it, to print and put in with the monthly claim. Change a figure in the
        build-up; set everything else here.{!editable && !buildUpOpen(reg.status) ? ` ${ref} has been ${reg.status}, so this reads as what was sent — move it back to Priced to change it.` : ''}
      </p>

      {editable && (
        <div className="vps-kind" role="group" aria-label="What this sheet is">
          <button type="button" className={`vps-kind__btn${!completed ? ' is-on' : ''}`} aria-pressed={!completed} onClick={() => choose('price')}>
            A price before the work<small>How long it stands, scope, exclusions</small>
          </button>
          <button type="button" className={`vps-kind__btn${completed ? ' is-on' : ''}`} aria-pressed={completed} onClick={() => choose('completed')}>
            Works completed<small>Under their site instruction — the items and rates as charged</small>
          </button>
        </div>
      )}

      <div className="vps-sheet">
        <p className="vps-sheet__title">{words.banner}</p>
        <p className="vps-sheet__meta">To: <strong>{draft.addressed_to ?? '—'}</strong> &nbsp;|&nbsp; Project: <strong>{draft.project_line ?? data.project.name}</strong></p>
        <p className="vps-sheet__meta">Variation: <strong>{reg.title}</strong></p>
        <p className="vps-sheet__meta">
          Date: <strong>{fmtLongDate(draft.price_date)}</strong> &nbsp;|&nbsp; Variation ref: <strong className="mono">{ref}</strong>{reg.vr_ref ? <> &nbsp;|&nbsp; Client ref: <strong>{reg.vr_ref}</strong></> : null}
          {completed
            ? <> &nbsp;|&nbsp; Site instruction: <strong>{instruction || '—'}</strong>{totals.marginPercent != null ? <> &nbsp;|&nbsp; Cost plus {fmtPercent(totals.marginPercent)}%</> : null}</>
            : <> &nbsp;|&nbsp; Price valid {draft.valid_days ?? DEFAULT_VALID_DAYS} days</>}
        </p>
        {period && <p className="vps-sheet__meta">Works carried out: <strong>{period.from === period.to ? fmtLongDate(period.from) : `${fmtLongDate(period.from)} to ${fmtLongDate(period.to)}`}</strong></p>}
        <div className="claims-tablewrap">
          <table className="claims-table vps-sheet__table">
            <thead><tr><th>Item</th>{showDay && <th>Day</th>}<th>Description</th><th className="n">Qty</th><th>Unit</th><th className="n">Rate (ex GST)</th><th className="n">Amount (ex GST)</th>{editable && <th aria-label="Order" />}</tr></thead>
            <tbody>
              {items.length === 0 && <tr><td colSpan={cols} className="caption">No items yet — add the labour, plant and materials in the build-up above.</td></tr>}
              {items.map((l, i) => {
                const amount = sheetAmount(l);
                return (
                  <tr key={l.id}>
                    <td className="mono">{i + 1}</td>
                    {showDay && <td className="mono">{l.work_date ? `${l.work_date.slice(8, 10)}/${l.work_date.slice(5, 7)}` : ''}</td>}
                    <td>{itemText(l, completed)}</td>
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
              {totals.margin != null && totals.marginPercent != null ? (
                <>
                  {footRow('Cost of works (ex GST)', totals.cost)}
                  {footRow(`Margin (${fmtPercent(totals.marginPercent)}%)`, totals.margin)}
                  {footRow('Subtotal (ex GST)', totals.subtotal)}
                </>
              ) : footRow('Subtotal (ex GST)', totals.subtotal)}
              {footRow('GST (10%)', totals.gst)}
              {footRow('Total (inc GST)', totals.total, true)}
            </tbody>
          </table>
        </div>
        {bullets(draft.scope).length > 0 && (<><p className="label">{words.scope}</p><ul className="vps-sheet__list">{bullets(draft.scope).map((b, i) => <li key={i}>{b}</li>)}</ul></>)}
        {bullets(draft.exclusions).length > 0 && (<><p className="label">{words.exclusions}</p><ul className="vps-sheet__list">{bullets(draft.exclusions).map((b, i) => <li key={i}>{b}</li>)}</ul></>)}
        <p className="vps-sheet__closing">{closingLine(draft)}</p>
      </div>

      {editable && (
        <div className="vps-form">
          <div className="signin__grid">
            <label className="fieldcell"><span className="label">To</span>
              <input className="field field--sm" value={to} placeholder="Who it is to" onChange={(e) => { setTo(e.target.value); touch(); }} /></label>
            <label className="fieldcell"><span className="label">Project, as it should print</span>
              <input className="field field--sm" value={projectLine} placeholder={`${data.project.name} (Job 1234)`} onChange={(e) => { setProjectLine(e.target.value); touch(); }} /></label>
            <label className="fieldcell"><span className="label">Date of the sheet</span>
              <input className="field field--sm" type="date" value={date} max={today} onChange={(e) => { setDate(e.target.value); touch(); }} /></label>
            {completed ? (
              <>
                <label className="fieldcell"><span className="label">Site instruction number</span>
                  <input className="field field--sm" value={instructionRef} placeholder="SI#0611" maxLength={120} onChange={(e) => { setInstructionRef(e.target.value); touch(); }} /></label>
                <label className="fieldcell"><span className="label">Date of the instruction · optional</span>
                  <input className="field field--sm" type="date" value={instructionDate} max={today} onChange={(e) => { setInstructionDate(e.target.value); touch(); }} /></label>
              </>
            ) : (
              <label className="fieldcell"><span className="label">Price valid for (days)</span>
                <input className="field field--sm" inputMode="numeric" value={validDays} onChange={(e) => { setValidDays(e.target.value.replace(/[^\d]/g, '')); touch(); }} /></label>
            )}
          </div>
          {completed && margin == null && <p className="caption">The rates in the build-up are what is charged — any margin is already in them. Nothing is added on top.</p>}
          {completed && margin != null && (
            <p className="notice">
              This sheet was saved with a {fmtPercent(margin)}% margin added on top of the rates, and the variation’s claim carries it.
              If the margin is in the rates now, take it off — the total drops by {fmtPrice(totals.margin)} when you save.{' '}
              <button type="button" className="chip chip--link" onClick={() => { setMargin(null); touch(); }}>Take the margin off</button>
            </p>
          )}
          <label className="fieldcell"><span className="label">{words.scope} · one to a line</span>
            <textarea className="field" rows={4} value={scope} placeholder={completed ? 'Reinstated grass and mulch to…\nRemoved and disposed of…' : 'Supply, place and compact…\nBased on 4 weeks on site.'} onChange={(e) => { setScope(e.target.value); touch(); }} /></label>
          <label className="fieldcell"><span className="label">{words.exclusions} · one to a line{completed ? ' · optional' : ''}</span>
            <textarea className="field" rows={completed ? 2 : 4} value={exclusions} placeholder={completed ? 'Anything they should know about the figures' : 'What the price does not cover'} onChange={(e) => { setExclusions(e.target.value); touch(); }} /></label>
          {!completed && (
            <div className="dw-rates__form">
              <button type="button" className="quotebtn" onClick={startExclusions}>Start from our standard exclusions</button>
              <span className="caption">Adds the four the company’s sheet has carried; change or remove any of them.</span>
            </div>
          )}
          <label className="fieldcell"><span className="label">Closing line · leave blank for the standing one</span>
            <input className="field field--sm" value={closing} placeholder={closingLine({ ...draft, closing_note: null })} onChange={(e) => { setClosing(e.target.value); touch(); }} /></label>
        </div>
      )}

      {problems.length > 0 && <p className="notice gap">Before it prints: {problems.join(' ')}</p>}
      {msg && <p className={`notice${msg.kind === 'bad' ? ' alert' : ''}`} role="status">{msg.text}</p>}
      <div className="dw-rates__form" style={{ marginTop: '0.8rem' }}>
        {editable && <button type="button" className="button" disabled={busy || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : dirty ? 'Save the sheet' : 'Saved'}</button>}
        {!dirty && problems.length === 0
          ? <a className="button button--quiet" href={`/api/variations/${reg.id}/pdf`} target="_blank" rel="noreferrer">{completed ? 'Print the works-completed sheet (PDF)' : 'Print the variation price (PDF)'}</a>
          : <span className="caption">{dirty && editable ? 'Save the sheet, then it prints.' : 'It prints once the points above are answered.'}</span>}
      </div>
    </section>
  );
}
