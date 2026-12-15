'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { addMonths } from '@/lib/obligations/model';
import { calibrationRegister, fmtDay, type EquipmentRow } from '@/lib/registers/model';
import { Fold } from '@/components/fold';
import { EditList, worstMark } from './edit-list';
import { Field, Verdict, blankToNull, readMonths, useSave } from './shared';

interface Draft { name: string; serial: string; kind: string; interval: string; active: boolean }
interface CalDraft { on: string; due: string; cert: string; by: string }

const draftOf = (e: EquipmentRow | null): Draft => ({
  name: e?.name ?? '', serial: e?.serial_no ?? '', kind: e?.kind ?? '',
  interval: e ? (e.calibration_interval_months != null ? String(e.calibration_interval_months) : '') : '12', active: e?.active ?? true,
});

/**
 * The calibration register, edited in place (README R118). The equipment's
 * details change here; a calibration is a record — it is added, with its
 * certificate, and then it stands. A wrong one is answered by recording the
 * right one, not by editing the first.
 */
export function CalibrationEditor({ orgId, projectId, today, userId, equipment }: { orgId: string; projectId: string; today: string; userId: string; equipment: EquipmentRow[] }) {
  const save = useSave();
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(draftOf(null));
  const [calFor, setCalFor] = useState<string | null>(null);
  const [cal, setCal] = useState<CalDraft>({ on: today, due: '', cert: '', by: '' });
  const sorted = equipment.slice().sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const edit = (e: EquipmentRow | null) => { setDraft(draftOf(e)); setOpen(e ? e.id : 'new'); setCalFor(null); save.setError(null); };

  async function commit(e: EquipmentRow | null) {
    await save.run(e ? e.id : 'new', async () => {
      if (!draft.name.trim()) throw new Error('Give the equipment a name.');
      const supabase = createClient();
      const facts = { name: draft.name.trim(), serial_no: blankToNull(draft.serial), kind: blankToNull(draft.kind), calibration_interval_months: readMonths(draft.interval), active: draft.active };
      const clash = (m: string) => (/duplicate|unique/i.test(m) ? `${facts.name}${facts.serial_no ? ` (${facts.serial_no})` : ''} is already on the register.` : m);
      if (e) {
        const { error } = await supabase.from('measuring_equipment').update(facts).eq('id', e.id);
        if (error) throw new Error(clash(error.message));
      } else {
        const { error } = await supabase.from('measuring_equipment').insert({ ...facts, org_id: orgId, created_by: userId });
        if (error) throw new Error(clash(error.message));
      }
      setOpen(null);
      return e ? `${facts.name} saved.` : `${facts.name} added. Record its calibration next.`;
    });
  }

  async function commitCal(e: EquipmentRow) {
    const ok = await save.run(`cal:${e.id}`, async () => {
      if (!cal.cert.trim()) throw new Error('Put in the certificate number.');
      if (!cal.on || cal.on > today) throw new Error('The calibration date is today or earlier.');
      if (!cal.due || cal.due <= cal.on) throw new Error('The due date comes after the calibration date.');
      const { error } = await createClient().from('equipment_calibrations').insert({ equipment_id: e.id, calibrated_on: cal.on, due_on: cal.due, certificate_no: cal.cert.trim(), calibrated_by: blankToNull(cal.by) });
      if (error) throw new Error(error.message);
      return `Calibration recorded for ${e.name}, due ${fmtDay(cal.due)}.`;
    });
    if (ok) setCalFor(null);
  }

  const rowOf = (e: EquipmentRow) => calibrationRegister([{ ...e, active: true }], today).sections[0].rows[0];

  const calForm = (e: EquipmentRow) => (
    <div className="ls__inner">
      <p className="label">Record a calibration</p>
      <div className="regs__fields">
        <Field label="Calibrated on"><input className="field field--sm" type="date" max={today} value={cal.on} onChange={(ev) => setCal({ ...cal, on: ev.target.value, due: e.calibration_interval_months && ev.target.value ? addMonths(ev.target.value, e.calibration_interval_months) : cal.due })} /></Field>
        <Field label="Next due"><input className="field field--sm" type="date" value={cal.due} onChange={(ev) => setCal({ ...cal, due: ev.target.value })} /></Field>
        <Field label="Certificate no."><input className="field field--sm" value={cal.cert} onChange={(ev) => setCal({ ...cal, cert: ev.target.value })} /></Field>
        <Field label="Calibrated by"><input className="field field--sm" value={cal.by} placeholder="Laboratory, NATA accreditation" onChange={(ev) => setCal({ ...cal, by: ev.target.value })} /></Field>
      </div>
      <div className="regs__actions">
        <button type="button" className="button" disabled={save.busy !== null} onClick={() => void commitCal(e)}>{save.busy ? 'Saving…' : 'Save the calibration'}</button>
        <button type="button" className="linklike" onClick={() => setCalFor(null)}>Cancel</button>
      </div>
      <p className="caption">Once saved it stands. A wrong one is put right by recording the right one.</p>
    </div>
  );

  const form = (e: EquipmentRow | null) => {
    const row = e ? rowOf(e) : null;
    const history = e ? e.calibrations.slice().sort((a, b) => b.calibrated_on.localeCompare(a.calibrated_on)) : [];
    return (
      <>
        {row && (
          <div className="regs__facts">
            <Verdict label="Last calibrated" cell={row[3]} />
            <Verdict label="Certificate" cell={row[4]} />
            <Verdict label="Due" cell={row[5]} />
            <Verdict label="Status" cell={row[6]} />
          </div>
        )}
        {e && e.active && calFor !== e.id && <p className="regs__links"><button type="button" className="linklike" onClick={() => { setCalFor(e.id); save.setError(null); setCal({ on: today, due: e.calibration_interval_months ? addMonths(today, e.calibration_interval_months) : '', cert: '', by: '' }); }}>Record a calibration</button></p>}
        {e && calFor === e.id && calForm(e)}
        <div className="regs__fields">
          <Field label="Equipment" wide><input className="field field--sm" value={draft.name} placeholder="Nuclear density gauge" onChange={(ev) => set('name', ev.target.value)} /></Field>
          <Field label="Serial no."><input className="field field--sm" value={draft.serial} onChange={(ev) => set('serial', ev.target.value)} /></Field>
          <Field label="What it measures"><input className="field field--sm" value={draft.kind} placeholder="Density, level, torque" onChange={(ev) => set('kind', ev.target.value)} /></Field>
          <Field label="Calibrate every (months)"><input className="field field--sm" inputMode="numeric" value={draft.interval} onChange={(ev) => set('interval', ev.target.value)} /></Field>
        </div>
        {e && <label className="regs__tick regs__tick--out"><input type="checkbox" checked={!draft.active} onChange={(ev) => set('active', !ev.target.checked)} /><span>No longer in use — kept for the record</span></label>}
        <div className="regs__actions">
          <button type="button" className="button" disabled={save.busy !== null} onClick={() => void commit(e)}>{save.busy ? 'Saving…' : e ? 'Save' : 'Add it'}</button>
          <button type="button" className="linklike" onClick={() => setOpen(null)}>Cancel</button>
        </div>
        {history.length > 1 && (
          <Fold label="Earlier calibrations" count={history.length - 1}>
            <ul className="regs__others">
              {history.slice(1).map((h, i) => <li key={`${h.certificate_no}-${i}`}>{fmtDay(h.calibrated_on)} to {fmtDay(h.due_on)} · certificate {h.certificate_no}{h.calibrated_by ? ` · ${h.calibrated_by}` : ''}</li>)}
            </ul>
          </Fold>
        )}
      </>
    );
  };

  return (
    <EditList
      save={save} projectId={projectId} pdf="/api/quality/equipment/pdf" job={false}
      addLabel="Add equipment" newLabel="New equipment" empty="No measuring equipment on the register yet."
      openId={open} onOpen={(id) => (id == null ? setOpen(null) : edit(equipment.find((e) => e.id === id) ?? null))}
      panel={(id) => form(equipment.find((e) => e.id === id) ?? null)}
      rows={sorted.map((e) => {
        const row = rowOf(e);
        const due = row[5].text !== '—' ? `Due ${row[5].text}` : null;
        const status = row[6];
        const mark = worstMark([{ label: 'Calibration', cell: status }], 'Not calibrated');
        return {
          id: e.id, title: e.name, active: e.active, here: false, attention: mark.tone === 'bad' || mark.tone === 'warn',
          sub: [[e.serial_no ? `Serial ${e.serial_no}` : null, e.kind].filter(Boolean).join(' · '), due], mark: e.active ? mark : null,
        };
      })}
    />
  );
}
