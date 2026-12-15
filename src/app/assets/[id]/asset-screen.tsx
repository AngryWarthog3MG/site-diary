'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import * as outbox from '@/lib/outbox/store';
import { runOrQueue } from '@/lib/outbox/sync';
import { usePending } from '@/lib/outbox/use-pending';
import { fmtDate, fmtPerthDate } from '@/lib/pdf/dates';
import { Fold } from '@/components/fold';
import { PRIORITY_LABEL, type ActionPriority } from '@/lib/actions/model';
import {
  ASSET_CLASSES, ASSET_OWNERSHIP, ASSET_RECORD_KINDS, CLASS_LABEL, METER_UNITS, OUTCOME_LABEL, OWNERSHIP_LABEL, PROFILE_KINDS, PROFILE_KIND_LABEL,
  RECORD_KIND_LABEL, custodySays, describeProfile, presetsFor, profileState,
  type AssetClass, type AssetOwnership, type AssetRecordKind, type AssetVerdict, type DoneFacts, type MeterFacts, type MeterUnit, type Outcome, type ProfileKind, type ProfilePreset, type ProfileRow,
} from '@/lib/assets/model';
import type { Unit } from '@/lib/forms/schedule';
import { checkLine, machineChecks, type MachineFacts } from '@/lib/assets/board';
import { Field, Messages, blankToNull, useSave } from '../../registers/shared';
import { CheckPill } from '../check-pill';

export interface AssetRecordRow {
  id: string; profile_id: string | null; kind: AssetRecordKind; done_on: string; performed_by_name: string; competence: string | null; organisation: string | null;
  meter_reading: number | null; outcome: Outcome | null; findings: string | null; next_due_on: string | null; file_path: string | null; created_at: string;
}
export interface CheckoutRow {
  id: string; holder_name: string; purpose: string | null; due_back_on: string | null; out_at: string; condition_out: string | null; in_at: string | null; condition_in: string | null; project_code: string | null;
}
export interface OpenAction { id: string; profile_id: string; due_on: string; action: string; detail: string | null; priority: ActionPriority; assigned_to: string | null; done_at: string | null }

interface Props {
  orgId: string; projectId: string; today: string;
  verdict: AssetVerdict; profiles: ProfileRow[]; done: DoneFacts[]; readings: MeterFacts[];
  records: AssetRecordRow[]; history: CheckoutRow[]; actions: OpenAction[];
  people: Array<{ id: string; name: string }>; crew: string[]; machine: MachineFacts | null; jobs: Array<{ id: string; code: string; name: string }>;
  canManage: boolean;
}

const fmtHours = (n: number) => `${n.toLocaleString('en-AU', { maximumFractionDigits: 1 })} h`;
type Panel = 'check' | 'hand' | 'hours';

/**
 * One thing's page (README R186, simplified R202): the answer first — does it need a check, who has it, where it lives —
 * then the three things people come here to do, one open at a time. Under that what is checked regularly, what has been
 * done, and its details folded away. Handing over and hours go through the outbox so they work with no signal; checks
 * are written live, because a record carries a file. A machine's checks are recorded on its own page (reg. 237).
 */
export function AssetScreen({ orgId, projectId, today, verdict, profiles, done, readings, records, history, actions, people, crew, machine, jobs, canManage }: Props) {
  const a = verdict.asset;
  const isPlant = a.plant_id != null;
  const q = `?project=${projectId}`;
  const machineHref = `/plant/machine/${a.plant_id}${q}`;
  const who = custodySays(verdict.custody, today);
  const check = checkLine(verdict, machine, today);
  const active = profiles.filter((p) => p.active);
  const states = active.map((p) => profileState(p, done, readings, today)).sort((x, y) => (x.due ?? '9999').localeCompare(y.due ?? '9999'));
  const own = machine ? machineChecks(machine, today) : [];
  const pendingOut = usePending('asset_checkout', a.id, 'subject');
  const pendingMeter = usePending('asset_meter', a.id, 'subject');
  const pendingIn = usePending('asset_checkin', verdict.custody?.id ?? 'none', 'subject');
  const nameOf = (id: string | null) => (id ? people.find((p) => p.id === id)?.name ?? 'Someone on another job' : null);

  const [panel, setPanel] = useState<Panel | null>(null);
  const [forCheck, setForCheck] = useState('');
  const [adding, setAdding] = useState<number | 'own' | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const top = useRef<HTMLElement>(null);
  const open = (next: Panel, profileId = '') => {
    setSaid(null); setForCheck(profileId); setPanel(panel === next && profileId === forCheck ? null : next);
    if (profileId) top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const finished = (message: string) => { setPanel(null); setAdding(null); setSaid(message); };
  // Hours matter on a machine, and on anything that has a reading or is serviced by the hour; on an extinguisher they are noise.
  const hasMeter = isPlant || verdict.meter != null || active.some((p) => p.every_hours != null);
  const presets = presetsFor(a.asset_class).map((p, i) => ({ ...p, i })).filter((p) => !active.some((x) => x.label === p.label));
  const facts = [
    a.ownership === 'own' ? 'Owned by us' : `${OWNERSHIP_LABEL[a.ownership]}${a.supplier ? ` — ${a.supplier}` : ''}`, a.hire_ref ? `hire ref ${a.hire_ref}` : null,
    a.serial_no ? `serial ${a.serial_no}` : null, a.barcode ? `barcode ${a.barcode}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="eq">
      <section className="eq__card eq__top" ref={top}>
        {!a.active && <p className="alert">No longer in use{a.retired_reason ? ` — ${a.retired_reason}` : ''}. Kept for the record.</p>}
        <dl className="eq__facts">
          {a.active && <div><dt>Next check</dt><dd><CheckPill check={check} /></dd></div>}
          {a.active && (
            <div>
              <dt>{isPlant && !verdict.custody ? 'Where it is' : 'Who has it'}</dt>
              <dd className={who.tone === 'bad' ? 'eq__late' : undefined}>
                {verdict.custody ? <>{who.text}{who.tone === 'bad' ? ' — late' : ''}</> : pendingOut.length > 0 ? 'Handed over — waiting on signal' : machine?.jobs.length ? `On ${machine.jobs.join(', ')}` : isPlant ? 'Not on any of your jobs' : 'Nobody'}
                {verdict.custody && <small>Since {fmtPerthDate(verdict.custody.out_at)}</small>}
              </dd>
            </div>
          )}
          {(a.location || !isPlant) && <div><dt>Kept at</dt><dd>{a.location ?? 'Not recorded'}</dd></div>}
          {hasMeter && (
            <div>
              <dt>Hours</dt>
              <dd>
                {verdict.meter ? fmtHours(verdict.meter.reading) : 'No reading yet'}
                {verdict.meter && <small>{verdict.meter.source === 'prestart' ? 'Prestart' : verdict.meter.source === 'service' ? 'Service' : 'Read'} {fmtDate(verdict.meter.read_on)}</small>}
                {pendingMeter.length > 0 && <small>A new reading is waiting on signal</small>}
              </dd>
            </div>
          )}
        </dl>

        {canManage && a.active && (
          <div className="eq__do">
            {isPlant
              ? <Link className="button" href={machineHref}>Record a check</Link>
              : <button type="button" className="button" aria-expanded={panel === 'check'} onClick={() => open('check')}>Record a check</button>}
            {pendingOut.length === 0 && pendingIn.length === 0 && <button type="button" className="button button--quiet" aria-expanded={panel === 'hand'} onClick={() => open('hand')}>{verdict.custody ? 'It’s back' : 'Hand it to someone'}</button>}
            {hasMeter && <button type="button" className="button button--quiet" aria-expanded={panel === 'hours'} onClick={() => open('hours')}>Enter hours</button>}
          </div>
        )}
        {pendingIn.length > 0 && <p className="notice" role="status">Marked as back on this phone; it goes when there is signal.</p>}
        {said && <p className="notice" role="status">{said}</p>}

        {panel === 'check' && <RecordCheck key={forCheck} assetId={a.id} orgId={orgId} today={today} profiles={active} profileId={forCheck || (active.length === 1 ? active[0].id : '')} hasMeter={hasMeter} onDone={finished} onCancel={() => setPanel(null)} />}
        {panel === 'hand' && (verdict.custody
          ? <HandBack checkout={verdict.custody} projectId={projectId} onDone={finished} onCancel={() => setPanel(null)} />
          : <HandOver assetId={a.id} orgId={orgId} projectId={projectId} jobs={jobs} crew={crew} today={today} onDone={finished} onCancel={() => setPanel(null)} />)}
        {panel === 'hours' && <EnterHours assetId={a.id} projectId={projectId} today={today} latest={verdict.meter} onDone={finished} onCancel={() => setPanel(null)} />}
      </section>

      <section className="eq__group">
        <h2 className="label">Regular checks</h2>
        {states.length === 0 && own.length === 0 && <p className="caption">{a.active ? 'Nothing is set, so nothing will remind you about it.' : 'None.'}</p>}
        <ul className="eq__rows">
          {own.map((c) => (
            <li key={c.label} className="eq__row">
              <Link className="eq__open" href={machineHref}>
                <span className="eq__main"><b>{c.label}</b><span className="eq__sub">Kept on the machine&rsquo;s page</span></span>
                <CheckPill check={{ ...c, label: null }} />
                <span className="eq__go" aria-hidden>›</span>
              </Link>
            </li>
          ))}
          {states.map((s) => (
            <li key={s.profile.id} className="eq__row eq__row--check">
              <div className="eq__open">
                <span className="eq__main">
                  <b>{s.profile.label}</b>
                  <span className="eq__sub">{describeProfile(s.profile)}{s.profile.assigned_to ? ` · reminds ${nameOf(s.profile.assigned_to)}` : ''}{s.profile.priority !== 'normal' ? ` · ${PRIORITY_LABEL[s.profile.priority]}` : ''}</span>
                  {(s.profile.basis || s.profile.notes) && <span className="eq__sub">{[s.profile.basis, s.profile.notes].filter(Boolean).join(' · ')}</span>}
                </span>
                <CheckPill check={{ label: null, text: s.says, status: s.status, due: s.due }} />
              </div>
              {canManage && a.active && (
                <div className="eq__row-do">
                  {!isPlant && <button type="button" className="linklike" onClick={() => open('check', s.profile.id)}>Record it</button>}
                  <StopCheck profile={s.profile} />
                </div>
              )}
            </li>
          ))}
        </ul>
        {canManage && a.active && adding == null && (
          <div className="eq__usual">
            {presets.length > 0 && <p className="caption">Set up a reminder — press one to start from:</p>}
            <div className="eq__usual-row">
              {presets.map((p) => <button key={p.label} type="button" className="eq__usual-one" onClick={() => setAdding(p.i)}><b>{p.label}</b><span>{describeProfile({ every: p.every ?? null, unit: p.unit ?? null, every_hours: p.every_hours ?? null })}</span></button>)}
              <button type="button" className="eq__usual-one" onClick={() => setAdding('own')}><b>Something else</b><span>You say what and how often</span></button>
            </div>
          </div>
        )}
        {adding != null && <AddCheck key={String(adding)} asset={a} orgId={orgId} people={people} meter={verdict.meter} preset={adding === 'own' ? null : presetsFor(a.asset_class)[adding]} onDone={finished} onCancel={() => setAdding(null)} />}
        {actions.length > 0 && (
          <div className="eq__open-actions">
            <p className="label">Still to be done</p>
            <ul className="regs__others">
              {actions.map((x) => (
                <li key={x.id}>
                  <strong>{x.action}</strong> · due {fmtDate(x.due_on)}{x.due_on < today ? ' · overdue' : ''}{x.priority !== 'normal' ? ` · ${PRIORITY_LABEL[x.priority]}` : ''}
                  {x.assigned_to ? ` · ${nameOf(x.assigned_to)}` : ''}{x.detail ? ` · ${x.detail}` : ''}
                </li>
              ))}
            </ul>
            <p className="caption">Recording the check closes it. Or close it on the <Link className="linklike" href={`/actions${q}`}>action register</Link>.</p>
          </div>
        )}
      </section>

      <section className="eq__group">
        <h2 className="label">History</h2>
        {isPlant
          ? <p className="caption"><Link className="linklike" href={machineHref}>Its inspections, services and repairs</Link> are on the machine&rsquo;s page.</p>
          : records.length === 0 ? <p className="caption">No checks recorded yet.</p> : <Records records={records} profiles={profiles} />}
        {profiles.some((p) => !p.active) && (
          <Fold label="Checks no longer needed" count={profiles.filter((p) => !p.active).length}>
            <ul className="regs__others">{profiles.filter((p) => !p.active).map((p) => <li key={p.id}>{p.label} · {describeProfile(p)}</li>)}</ul>
          </Fold>
        )}
        {history.length > 0 && (
          <Fold label="Who has had it" count={history.length}>
            <ul className="regs__others">
              {history.map((h) => (
                <li key={h.id}>
                  <strong>{h.holder_name}</strong>{h.project_code ? ` on ${h.project_code}` : ''} · from {fmtPerthDate(h.out_at)}{h.in_at ? ` to ${fmtPerthDate(h.in_at)}` : ' · still has it'}
                  {h.purpose ? ` · ${h.purpose}` : ''}{h.condition_out ? ` · went out: ${h.condition_out}` : ''}{h.condition_in ? ` · came back: ${h.condition_in}` : ''}
                </li>
              ))}
            </ul>
          </Fold>
        )}
        {readings.length > 0 && (
          <Fold label="Hours" count={readings.length}>
            <ul className="regs__others">
              {[...readings].sort((x, y) => y.read_on.localeCompare(x.read_on) || y.reading - x.reading).slice(0, 40).map((r, i) => (
                <li key={`${r.read_on}-${r.reading}-${i}`}>{fmtDate(r.read_on)} · {fmtHours(r.reading)} · {r.source === 'prestart' ? 'prestart' : r.source === 'service' ? 'service record' : 'read by hand'}</li>
              ))}
            </ul>
          </Fold>
        )}
      </section>

      <section className="eq__group">
        <h2 className="label">Details</h2>
        <p className="caption">{facts}{a.notes ? <><br />{a.notes}</> : null}</p>
        <p className="regs__links">
          {isPlant && <Link className="linklike" href={machineHref}>The machine&rsquo;s page</Link>}
          {a.active && <a className="linklike" href={`/api/assets/labels?project=${projectId}&ids=${a.id}`} target="_blank" rel="noreferrer">Print a QR sticker</a>}
        </p>
        {canManage && <Fold label={isPlant ? 'Edit these details' : a.active ? 'Edit, or take it out of use' : 'Edit, or put it back in use'}><EditAsset asset={a} isPlant={isPlant} today={today} /></Fold>}
      </section>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- */

function EditAsset({ asset: a, isPlant, today }: { asset: AssetVerdict['asset']; isPlant: boolean; today: string }) {
  const save = useSave();
  const [cls, setCls] = useState<AssetClass>(a.asset_class);
  const [name, setName] = useState(a.name);
  const [assetNo, setAssetNo] = useState(a.asset_no ?? '');
  const [barcode, setBarcode] = useState(a.barcode ?? '');
  const [category, setCategory] = useState(a.category ?? '');
  const [makeModel, setMakeModel] = useState(a.make_model ?? '');
  const [serial, setSerial] = useState(a.serial_no ?? '');
  const [ownership, setOwnership] = useState<AssetOwnership>(a.ownership);
  const [supplier, setSupplier] = useState(a.supplier ?? '');
  const [hireRef, setHireRef] = useState(a.hire_ref ?? '');
  const [location, setLocation] = useState(a.location ?? '');
  const [purchased, setPurchased] = useState(a.purchased_on ?? '');
  const [notes, setNotes] = useState(a.notes ?? '');
  const [retire, setRetire] = useState(!a.active);
  const [reason, setReason] = useState(a.retired_reason ?? '');

  async function saveIt() {
    if (!isPlant && !name.trim()) { save.setError('Give it a name.'); return; }
    if (retire && !reason.trim()) { save.setError('Say why it is no longer in use.'); return; }
    await save.run('edit', async () => {
      const patch: Record<string, unknown> = {
        barcode: blankToNull(barcode), serial_no: blankToNull(serial), location: blankToNull(location), purchased_on: purchased || null, notes: blankToNull(notes),
      };
      if (!isPlant) Object.assign(patch, {
        asset_class: cls, name: name.trim(), asset_no: blankToNull(assetNo), category: blankToNull(category), make_model: blankToNull(makeModel),
        ownership, supplier: blankToNull(supplier), hire_ref: ownership === 'own' ? null : blankToNull(hireRef), active: !retire, retired_reason: retire ? reason.trim() : null,
      });
      else Object.assign(patch, { category: blankToNull(category) });
      const { error } = await createClient().from('assets').update(patch).eq('id', a.id);
      if (error) throw new Error(error.message);
    });
  }

  return (
    <div className="regs__form">
      <div className="regs__fields">
        {!isPlant && (
          <>
            <Field label="Type">
              <select className="field field--sm" value={cls} onChange={(e) => setCls(e.target.value as AssetClass)}>
                {ASSET_CLASSES.filter((c) => c !== 'plant').map((c) => <option key={c} value={c}>{CLASS_LABEL[c]}</option>)}
              </select>
            </Field>
            <Field label="Name" wide><input className="field field--sm" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Number on it"><input className="field field--sm" value={assetNo} onChange={(e) => setAssetNo(e.target.value)} /></Field>
            <Field label="Make and model"><input className="field field--sm" value={makeModel} onChange={(e) => setMakeModel(e.target.value)} /></Field>
            <Field label="Whose is it">
              <select className="field field--sm" value={ownership} onChange={(e) => setOwnership(e.target.value as AssetOwnership)}>
                {ASSET_OWNERSHIP.map((o) => <option key={o} value={o}>{o === 'own' ? 'Ours' : OWNERSHIP_LABEL[o]}</option>)}
              </select>
            </Field>
            <Field label={ownership === 'own' ? 'Bought from' : ownership === 'hired' ? 'Hired from' : 'Who owns it'}><input className="field field--sm" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
            {ownership !== 'own' && <Field label="Hire reference"><input className="field field--sm" value={hireRef} onChange={(e) => setHireRef(e.target.value)} /></Field>}
          </>
        )}
        {!isPlant && <Field label="Kind"><input className="field field--sm" value={category} onChange={(e) => setCategory(e.target.value)} /></Field>}
        <Field label="Barcode or tag"><input className="field field--sm" value={barcode} onChange={(e) => setBarcode(e.target.value)} /></Field>
        <Field label="Serial number"><input className="field field--sm" value={serial} onChange={(e) => setSerial(e.target.value)} /></Field>
        <Field label="Where it is kept"><input className="field field--sm" value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
        <Field label="Bought or hired on"><input className="field field--sm" type="date" value={purchased} max={today} onChange={(e) => setPurchased(e.target.value)} /></Field>
        <Field label="Notes" wide><input className="field field--sm" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      {!isPlant && (
        <div className="regs__ticks" style={{ marginTop: '0.6rem' }}>
          <label className="regs__tick"><input type="checkbox" checked={retire} onChange={(e) => setRetire(e.target.checked)} /> No longer in use — sold, scrapped, returned to the hirer, lost</label>
          {retire && <label className="fieldcell"><span className="label">Why</span><input className="field field--sm" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
        </div>
      )}
      {isPlant && <p className="caption">Its name, number, make, ownership and supplier are kept on the plant register, on the Plant prestarts page. Take it out of use there too.</p>}
      <Messages error={save.error} notice={save.notice} />
      <div className="regs__actions"><button type="button" className="button" disabled={save.busy !== null} onClick={() => void saveIt()}>{save.busy ? 'Saving…' : 'Save'}</button></div>
    </div>
  );
}

function HandOver({ assetId, orgId, projectId, jobs, crew, today, onDone, onCancel }: { assetId: string; orgId: string; projectId: string; jobs: Array<{ id: string; code: string; name: string }>; crew: string[]; today: string; onDone: (said: string) => void; onCancel: () => void }) {
  const router = useRouter();
  const [holder, setHolder] = useState('');
  const [job, setJob] = useState(projectId);
  const [purpose, setPurpose] = useState('');
  const [dueBack, setDueBack] = useState('');
  const [condition, setCondition] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    if (!holder.trim()) { setError('Say who has it.'); return; }
    setBusy(true); setError(null);
    const id = outbox.newId();
    const row = { id, org_id: orgId, asset_id: assetId, project_id: job || null, holder_name: holder.trim(), purpose: blankToNull(purpose), due_back_on: dueBack || null, condition_out: blankToNull(condition) };
    try {
      const live = async () => {
        const { error: e } = await createClient().from('asset_checkouts').insert(row);
        if (e) throw new Error(/asset_checkouts_one_open/i.test(e.message) ? 'Someone else has it already. Refresh the page.' : e.message);
      };
      const queue = () => outbox.enqueue({ kind: 'asset_checkout', projectId, subjectId: assetId, payload: { row } }).then(() => undefined);
      const outcome = await runOrQueue(live, queue);
      onDone(outcome === 'sent' ? `${row.holder_name} has it.` : `Saved on this phone — ${row.holder_name} has it. It goes when there is signal.`);
      if (outcome === 'sent') router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="regs__form">
      <p className="label">Hand it to someone</p>
      <div className="regs__fields">
        <Field label="Who" wide>
          <input className="field field--sm" value={holder} autoFocus list="eq-crew" autoComplete="off" placeholder="Start typing a name" onChange={(e) => setHolder(e.target.value)} />
        </Field>
        <datalist id="eq-crew">{crew.map((c) => <option key={c} value={c} />)}</datalist>
        <Field label="Where it is going">
          <select className="field field--sm" value={job} onChange={(e) => setJob(e.target.value)}>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.code} {j.name}</option>)}
            <option value="">Not a job — the yard, a ute, the office</option>
          </select>
        </Field>
        <Field label="Back by (optional)"><input className="field field--sm" type="date" value={dueBack} min={today} onChange={(e) => setDueBack(e.target.value)} /></Field>
      </div>
      <Fold label="More (optional)">
        <div className="regs__fields">
          <Field label="What for"><input className="field field--sm" value={purpose} onChange={(e) => setPurpose(e.target.value)} /></Field>
          <Field label="Condition now"><input className="field field--sm" value={condition} onChange={(e) => setCondition(e.target.value)} /></Field>
        </div>
      </Fold>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="regs__actions">
        <button type="button" className="button" disabled={busy || !holder.trim()} onClick={() => void go()}>{busy ? 'Saving…' : 'Hand it over'}</button>
        <button type="button" className="linklike" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function HandBack({ checkout, projectId, onDone, onCancel }: { checkout: NonNullable<AssetVerdict['custody']>; projectId: string; onDone: (said: string) => void; onCancel: () => void }) {
  const router = useRouter();
  const [condition, setCondition] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setBusy(true); setError(null);
    const patch = { in_at: new Date().toISOString(), condition_in: blankToNull(condition) };
    try {
      const live = async () => {
        const { data, error: e } = await createClient().from('asset_checkouts').update(patch).eq('id', checkout.id).is('in_at', null).select('id');
        if (e) throw new Error(e.message);
        if (!data || data.length === 0) throw new Error('It was already marked as back, or this account cannot do that.');
      };
      const queue = () => outbox.enqueue({ kind: 'asset_checkin', projectId, subjectId: checkout.id, payload: { patch } }).then(() => undefined);
      const outcome = await runOrQueue(live, queue);
      onDone(outcome === 'sent' ? `Back from ${checkout.holder_name}.` : 'Saved on this phone. It goes when there is signal.');
      if (outcome === 'sent') router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="regs__form">
      <p className="label">Back from {checkout.holder_name}</p>
      <div className="regs__fields"><Field label="Condition (optional)" wide><input className="field field--sm" value={condition} placeholder="Good; handle cracked" onChange={(e) => setCondition(e.target.value)} /></Field></div>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="regs__actions">
        <button type="button" className="button" disabled={busy} onClick={() => void go()}>{busy ? 'Saving…' : 'It’s back'}</button>
        <button type="button" className="linklike" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function EnterHours({ assetId, projectId, today, latest, onDone, onCancel }: { assetId: string; projectId: string; today: string; latest: MeterFacts | null; onDone: (said: string) => void; onCancel: () => void }) {
  const router = useRouter();
  const [reading, setReading] = useState('');
  const [readOn, setReadOn] = useState(today);
  const [unit, setUnit] = useState<MeterUnit>('hours');
  const [replaced, setReplaced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = Number(reading);
  // Only asked when it matters: a meter that has gone backwards is a new meter, or a typo.
  const lower = latest != null && reading.trim() !== '' && Number.isFinite(n) && n < latest.reading;

  async function go() {
    if (reading.trim() === '' || !Number.isFinite(n) || n < 0) { setError('The reading is a number.'); return; }
    if (lower && !replaced) { setError(`It read ${fmtHours(latest.reading)} on ${fmtDate(latest.read_on)}. Check the number, or tick that the meter was replaced.`); return; }
    setBusy(true); setError(null);
    const row = { id: outbox.newId(), asset_id: assetId, read_on: readOn, reading: n, unit, meter_replaced: lower && replaced };
    try {
      const live = async () => { const { error: e } = await createClient().from('asset_meter_readings').insert(row); if (e) throw new Error(e.message); };
      const queue = () => outbox.enqueue({ kind: 'asset_meter', projectId, subjectId: assetId, payload: { row } }).then(() => undefined);
      const outcome = await runOrQueue(live, queue);
      onDone(outcome === 'sent' ? 'Reading saved.' : 'Saved on this phone. It goes when there is signal.');
      if (outcome === 'sent') router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="regs__form">
      <p className="label">What does the meter read?</p>
      <div className="regs__fields">
        <Field label="Reading"><input className="field field--sm" inputMode="decimal" autoFocus value={reading} placeholder={latest ? `Last ${fmtHours(latest.reading)}` : ''} onChange={(e) => setReading(e.target.value)} /></Field>
        <Field label="In"><select className="field field--sm" value={unit} onChange={(e) => setUnit(e.target.value as MeterUnit)}>{METER_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></Field>
        <Field label="Read on"><input className="field field--sm" type="date" value={readOn} max={today} onChange={(e) => setReadOn(e.target.value)} /></Field>
      </div>
      {lower && <label className="regs__tick"><input type="checkbox" checked={replaced} onChange={(e) => setReplaced(e.target.checked)} /> The meter was replaced, so it starts again from here</label>}
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="regs__actions">
        <button type="button" className="button" disabled={busy || !reading.trim()} onClick={() => void go()}>{busy ? 'Saving…' : 'Save the reading'}</button>
        <button type="button" className="linklike" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function AddCheck({ asset, orgId, people, meter, preset, onDone, onCancel }: { asset: AssetVerdict['asset']; orgId: string; people: Array<{ id: string; name: string }>; meter: MeterFacts | null; preset: ProfilePreset | null; onDone: (said: string) => void; onCancel: () => void }) {
  const save = useSave();
  const [kind, setKind] = useState<ProfileKind>(preset?.kind ?? 'inspection');
  const [label, setLabel] = useState(preset?.label ?? '');
  const [basis, setBasis] = useState(preset?.basis ?? '');
  const [clock, setClock] = useState<'date' | 'hours' | 'both'>(preset?.every_hours != null ? (preset.every != null ? 'both' : 'hours') : 'date');
  const [every, setEvery] = useState(String(preset?.every ?? 6));
  const [unit, setUnit] = useState<Unit>(preset?.unit ?? 'month');
  const [firstDue, setFirstDue] = useState('');
  const [everyHours, setEveryHours] = useState(String(preset?.every_hours ?? 250));
  const [startHours, setStartHours] = useState(meter ? String(meter.reading) : '');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState<ActionPriority>('normal');
  const [notes, setNotes] = useState('');
  const byDate = clock !== 'hours';
  const byHours = clock !== 'date';

  async function add() {
    if (!label.trim()) { save.setError('Say what the check is.'); return; }
    const n = Number(every);
    if (byDate && (!Number.isInteger(n) || n < 1 || n > 365)) { save.setError('How often is a whole number of days, weeks or months.'); return; }
    if (byDate && !firstDue) { save.setError('Say when the next one is due.'); return; }
    const h = Number(everyHours); const sh = Number(startHours);
    if (byHours && (!Number.isFinite(h) || h <= 0)) { save.setError('Every how many hours — a number above zero.'); return; }
    if (byHours && (startHours.trim() === '' || !Number.isFinite(sh) || sh < 0)) { save.setError('Say what the meter read at the last service, or reads now.'); return; }
    const ok = await save.run('profile', async () => {
      const { error } = await createClient().from('asset_profiles').insert({
        org_id: orgId, asset_id: asset.id, kind, label: label.trim(), basis: blankToNull(basis),
        every: byDate ? n : null, unit: byDate ? unit : null, first_due_on: byDate ? firstDue : null,
        every_hours: byHours ? h : null, start_hours: byHours ? sh : null,
        assigned_to: assignee || null, priority, notes: blankToNull(notes),
      });
      if (error) throw new Error(error.message);
    });
    if (ok) onDone(`${label.trim()} is set. ${byDate ? 'A reminder goes on the action register a week before it is due.' : 'A reminder goes on the action register when the meter gets there.'}`);
  }

  return (
    <div className="eq__card eq__add">
      <div className="eq__add-head"><p className="label">{preset ? preset.label : 'A regular check'}</p><button type="button" className="linklike" onClick={onCancel}>Cancel</button></div>
      <div className="regs__fields">
        {!preset && <Field label="What is the check" wide><input className="field field--sm" value={label} autoFocus placeholder="Battery check; yearly service" onChange={(e) => setLabel(e.target.value)} /></Field>}
        <Field label="Goes by">
          <select className="field field--sm" value={clock} onChange={(e) => setClock(e.target.value as typeof clock)}><option value="date">The date</option><option value="hours">Hours on the meter</option><option value="both">Both — whichever comes first</option></select>
        </Field>
        {byDate && <Field label="Every"><span className="eq__every"><input className="field field--sm" inputMode="numeric" aria-label="Every how many" value={every} onChange={(e) => setEvery(e.target.value)} /><select className="field field--sm" aria-label="Days, weeks or months" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}><option value="day">days</option><option value="week">weeks</option><option value="month">months</option></select></span></Field>}
        {byDate && <Field label="Next one is due"><input className="field field--sm" type="date" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} /></Field>}
        {byHours && <Field label="Every how many hours"><input className="field field--sm" inputMode="decimal" value={everyHours} onChange={(e) => setEveryHours(e.target.value)} /></Field>}
        {byHours && <Field label="Meter at the last service"><input className="field field--sm" inputMode="decimal" value={startHours} placeholder={meter ? `Now ${fmtHours(meter.reading)}` : ''} onChange={(e) => setStartHours(e.target.value)} /></Field>}
        <Field label="Remind">
          <select className="field field--sm" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Nobody in particular</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      </div>
      {basis && <p className="caption">{basis}</p>}
      <Fold label="More (optional)">
        <div className="regs__fields">
          {preset && <Field label="What it is called" wide><input className="field field--sm" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>}
          <Field label="Type of check"><select className="field field--sm" value={kind} onChange={(e) => setKind(e.target.value as ProfileKind)}>{PROFILE_KINDS.map((k) => <option key={k} value={k}>{PROFILE_KIND_LABEL[k]}</option>)}</select></Field>
          <Field label="Priority"><select className="field field--sm" value={priority} onChange={(e) => setPriority(e.target.value as ActionPriority)}>{(['normal', 'high', 'critical'] as const).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></Field>
          <Field label="Why — the standard or the maker’s schedule" wide><input className="field field--sm" value={basis} onChange={(e) => setBasis(e.target.value)} /></Field>
          <Field label="Notes" wide><input className="field field--sm" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
      </Fold>
      <p className="caption">After that it counts from the day it was last done.</p>
      <Messages error={save.error} notice={null} />
      <button type="button" className="button" disabled={save.busy !== null || !label.trim()} onClick={() => void add()}>{save.busy ? 'Saving…' : 'Set the reminder'}</button>
    </div>
  );
}

function StopCheck({ profile }: { profile: ProfileRow }) {
  const save = useSave();
  const [sure, setSure] = useState(false);
  if (!sure) return <button type="button" className="linklike eq__quiet" onClick={() => setSure(true)}>Stop checking this</button>;
  return (
    <>
      <span className="caption">What has been recorded stays. Stop reminding?</span>
      <button type="button" className="linklike" disabled={save.busy !== null} onClick={() => void save.run('retire', async () => {
        const { error } = await createClient().from('asset_profiles').update({ active: false }).eq('id', profile.id);
        if (error) throw new Error(error.message);
      })}>Yes, stop</button>
      <button type="button" className="linklike" onClick={() => setSure(false)}>Keep it</button>
      {save.error && <span className="alert" role="alert">{save.error}</span>}
    </>
  );
}

function Records({ records, profiles }: { records: AssetRecordRow[]; profiles: ProfileRow[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const paths = records.map((r) => r.file_path).filter((p): p is string => Boolean(p));
    if (paths.length === 0) return;
    let cancelled = false;
    void (async () => {
      const { data } = await createClient().storage.from('plant-records').createSignedUrls(paths, 3600);
      if (cancelled || !data) return;
      const next: Record<string, string> = {};
      for (const row of data) if (row.path && row.signedUrl) next[row.path] = row.signedUrl;
      setUrls(next);
    })();
    return () => { cancelled = true; };
  }, [records]);

  return (
    <ul className="eq__rows">
      {records.map((r) => (
        <li key={r.id} className="eq__row">
          <div className="eq__open">
            <span className="eq__main">
              <b>{profiles.find((p) => p.id === r.profile_id)?.label ?? RECORD_KIND_LABEL[r.kind]}</b>
              <span className="eq__sub">{fmtDate(r.done_on)} · {r.performed_by_name}{r.competence ? ` (${r.competence})` : ''}{r.organisation ? `, ${r.organisation}` : ''}{r.meter_reading != null ? ` · ${fmtHours(r.meter_reading)}` : ''}{r.next_due_on ? ` · next due ${fmtDate(r.next_due_on)}` : ''}</span>
              {r.findings && <span className="eq__sub">{r.findings}</span>}
              {r.file_path && (urls[r.file_path] ? <a className="linklike" href={urls[r.file_path]} target="_blank" rel="noreferrer">Open the report</a> : <span className="eq__sub">A report is attached</span>)}
            </span>
            {r.outcome && <span className={`eq__pill eq__pill--${r.outcome === 'fail' ? 'bad' : r.outcome === 'pass' ? 'ok' : 'warn'}`}><b>{OUTCOME_LABEL[r.outcome]}</b></span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function RecordCheck({ assetId, orgId, today, profiles, profileId: initialProfile, hasMeter, onDone, onCancel }: { assetId: string; orgId: string; today: string; profiles: ProfileRow[]; profileId: string; hasMeter: boolean; onDone: (said: string) => void; onCancel: () => void }) {
  const save = useSave();
  const [profileId, setProfileId] = useState(initialProfile);
  const [otherKind, setOtherKind] = useState<AssetRecordKind>('inspection');
  const [doneOn, setDoneOn] = useState(today);
  const [by, setBy] = useState('');
  const [competence, setCompetence] = useState('');
  const [organisation, setOrganisation] = useState('');
  const [meter, setMeter] = useState('');
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const [findings, setFindings] = useState('');
  const [nextDue, setNextDue] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const profile = profiles.find((p) => p.id === profileId) ?? null;
  // A service by the hour counts on from the reading at the service, so it is asked for up front there.
  const meterUpFront = profile?.every_hours != null;
  const meterField = <Field label="Hours on the meter"><input className="field field--sm" inputMode="decimal" value={meter} onChange={(e) => setMeter(e.target.value)} /></Field>;

  async function add() {
    if (!by.trim()) { save.setError('Say who did it.'); return; }
    const m = meter.trim() === '' ? null : Number(meter);
    if (m != null && (!Number.isFinite(m) || m < 0)) { save.setError('The meter reading is a number, or leave it blank.'); return; }
    const ok = await save.run('record', async () => {
      const supabase = createClient();
      const id = crypto.randomUUID();
      let filePath: string | null = null;
      if (file) {
        const ext = (file.name.split('.').pop() ?? 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf';
        filePath = `${orgId}/${assetId}/${id}.${ext}`;
        const { error: upErr } = await supabase.storage.from('plant-records').upload(filePath, file, { contentType: file.type || 'application/pdf', upsert: false });
        if (upErr) throw new Error(`The file did not upload: ${upErr.message}`);
      }
      const { error } = await supabase.from('asset_records').insert({
        id, asset_id: assetId, profile_id: profile?.id ?? null, kind: profile?.kind ?? otherKind, done_on: doneOn, performed_by_name: by.trim(), competence: blankToNull(competence), organisation: blankToNull(organisation),
        meter_reading: m, outcome: outcome || null, findings: blankToNull(findings), next_due_on: nextDue || null, file_path: filePath,
      });
      if (error) {
        // The row was refused, so the file it names would be an orphan: remove exactly the path just uploaded.
        if (filePath) await supabase.storage.from('plant-records').remove([filePath]).catch(() => undefined);
        throw new Error(error.message);
      }
    });
    if (ok) onDone(`${profile?.label ?? RECORD_KIND_LABEL[otherKind]} recorded.`);
  }

  return (
    <div className="regs__form">
      <p className="label">Record a check</p>
      <div className="regs__fields">
        {profiles.length > 0 && (
          <Field label="Which check">
            <select className="field field--sm" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              <option value="">Something else — a one-off</option>
            </select>
          </Field>
        )}
        {!profile && <Field label="What was done"><select className="field field--sm" value={otherKind} onChange={(e) => setOtherKind(e.target.value as AssetRecordKind)}>{ASSET_RECORD_KINDS.map((k) => <option key={k} value={k}>{RECORD_KIND_LABEL[k]}</option>)}</select></Field>}
        <Field label="When"><input className="field field--sm" type="date" value={doneOn} max={today} onChange={(e) => setDoneOn(e.target.value)} /></Field>
        <Field label="Who did it"><input className="field field--sm" value={by} placeholder="The person, by name" onChange={(e) => setBy(e.target.value)} /></Field>
        <Field label="Result">
          <select className="field field--sm" value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome | '')}>
            <option value="">Not stated</option>
            {(Object.keys(OUTCOME_LABEL) as Outcome[]).map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
          </select>
        </Field>
        {meterUpFront && meterField}
        {(outcome === 'fail' || outcome === 'pass_with_actions') && <Field label="What was wrong" wide><input className="field field--sm" value={findings} onChange={(e) => setFindings(e.target.value)} /></Field>}
      </div>
      <label className="button button--quiet" style={{ marginTop: '0.75rem' }}>
        {file ? `Attached: ${file.name}` : 'Attach the report or a photo of the tag'}
        <input type="file" accept="application/pdf,image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <Fold label="More (optional)">
        <div className="regs__fields">
          <Field label="Their ticket or trade"><input className="field field--sm" value={competence} placeholder="Licensed electrician" onChange={(e) => setCompetence(e.target.value)} /></Field>
          <Field label="Their company"><input className="field field--sm" value={organisation} onChange={(e) => setOrganisation(e.target.value)} /></Field>
          <Field label="Next due, if the tag says"><input className="field field--sm" type="date" value={nextDue} min={doneOn} onChange={(e) => setNextDue(e.target.value)} /></Field>
          {hasMeter && !meterUpFront && meterField}
          {outcome !== 'fail' && outcome !== 'pass_with_actions' && <Field label="Notes" wide><input className="field field--sm" value={findings} onChange={(e) => setFindings(e.target.value)} /></Field>}
        </div>
      </Fold>
      <Messages error={save.error} notice={null} />
      <div className="regs__actions">
        <button type="button" className="button" disabled={save.busy !== null || !by.trim()} onClick={() => void add()}>{save.busy === 'record' ? 'Saving…' : 'Save the check'}</button>
        <button type="button" className="linklike" onClick={onCancel}>Cancel</button>
      </div>
      <p className="caption">Once saved it cannot be changed.</p>
    </div>
  );
}
