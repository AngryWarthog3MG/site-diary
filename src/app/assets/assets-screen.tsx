'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  ASSET_CLASSES, ASSET_OWNERSHIP, CLASS_HINT, CLASS_LABEL, OWNERSHIP_LABEL, assetMatches, categoryLabel, custodySays,
  type AssetClass, type AssetOwnership, type AssetVerdict,
} from '@/lib/assets/model';
import { boardRows, byType, countViews, inView, type BoardRow, type BoardView, type MachineFacts } from '@/lib/assets/board';
import { printHref } from '@/lib/registers/select';
import { Fold } from '@/components/fold';
import { AddPlantForm, type RegisterRow } from '../plant/plant-register';
import { Field, Messages, PickBox, PrintBar, blankToNull, usePick, useSave } from '../registers/shared';
import { CheckPill } from './check-pill';

interface Props {
  orgId: string; projectId: string; jobCode: string; today: string;
  verdicts: AssetVerdict[]; machines: Record<string, MachineFacts>; onJob: string[]; canManage: boolean;
  initialQuery: string; initialClass: string;
}

/**
 * The asset register on screen (README R186, simplified R202). Four lists to press — everything, this job's, what needs
 * a check, what is out with someone — then a finder, then the things themselves under a heading per type, each one line
 * you press to open. Printing and its tick boxes stay out of the way until asked for.
 */
export function AssetsScreen({ orgId, projectId, jobCode, today, verdicts, machines, onJob, canManage, initialQuery, initialClass }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [view, setView] = useState<BoardView>('all');
  const [cls, setCls] = useState<AssetClass | null>(ASSET_CLASSES.includes(initialClass as AssetClass) ? (initialClass as AssetClass) : null);
  const [showRetired, setShowRetired] = useState(false);
  const [adding, setAdding] = useState(false);
  const [printing, setPrinting] = useState(false);
  const rows = useMemo(() => boardRows(verdicts, machines, new Set(onJob), today), [verdicts, machines, onJob, today]);
  const counts = useMemo(() => countViews(rows), [rows]);
  const types = useMemo(() => ASSET_CLASSES.filter((c) => rows.some((r) => r.v.asset.active && r.v.asset.asset_class === c)), [rows]);
  const retired = useMemo(() => rows.filter((r) => !r.v.asset.active), [rows]);
  const shown = useMemo(() => rows.filter((r) => inView(r, view) && assetMatches(r.v, query, cls)), [rows, view, query, cls]);
  const all = useMemo(() => rows.filter((r) => r.v.asset.active).map((r) => r.v.asset.id), [rows]);
  const pick = usePick(all);
  const q = `?project=${projectId}`;

  const lists: Array<{ key: BoardView; label: string }> = [
    { key: 'all', label: 'Everything' },
    { key: 'job', label: `On ${jobCode}` },
    { key: 'check', label: 'Needs attention' },
    { key: 'out', label: 'Out with someone' },
  ];
  const empty = query.trim() || cls ? 'Nothing matches that.'
    : view === 'check' ? 'Nothing is overdue, due in the next 30 days, or late coming back.'
      : view === 'out' ? 'Nothing is out with anyone. Open a thing and press “Hand it to someone” to keep track of who has it.'
        : view === 'job' ? `Nothing is on ${jobCode} yet.`
          : 'Nothing is listed yet. Add the first thing above.';

  return (
    <div className="eq">
      <div className="eq__lists" role="group" aria-label="Which list">
        {lists.map((l) => (
          <button key={l.key} type="button" aria-pressed={view === l.key} className={`eq__list${view === l.key ? ' eq__list--on' : ''}${l.key === 'check' && counts.check > 0 ? ' eq__list--warn' : ''}`} onClick={() => setView(l.key)}>
            <b>{counts[l.key]}</b><span>{l.label}</span>
          </button>
        ))}
      </div>

      {adding
        ? <AddSomething orgId={orgId} projectId={projectId} today={today} onCancel={() => setAdding(false)} />
        : (
          <div className="eq__bar">
            {canManage && <button type="button" className="button" onClick={() => setAdding(true)}>Add equipment</button>}
            <button type="button" className="button button--quiet" aria-expanded={printing} onClick={() => { setPrinting(!printing); pick.clear(); }}>{printing ? 'Done printing' : 'Print or labels'}</button>
          </div>
        )}

      {printing && (
        <div className="eq__print">
          <PrintBar pdf="/api/assets/register/pdf" projectId={projectId} pick={pick} all={all} onJob={onJob} jobCode={jobCode} />
          {pick.list.length > 0
            ? <a className="button button--quiet" href={printHref('/api/assets/labels', projectId, { ids: pick.list })} target="_blank" rel="noreferrer">QR labels for the {pick.list.length} ticked</a>
            : <p className="caption">Tick some to print stickers for them. Scanning a sticker opens that thing&rsquo;s page.</p>}
        </div>
      )}

      <div className="eq__find">
        <input className="field" type="search" placeholder="Name or number" aria-label="Find equipment" value={query} onChange={(e) => setQuery(e.target.value)} />
        {types.length > 1 && (
          <select className="field" aria-label="Type" value={cls ?? ''} onChange={(e) => setCls((e.target.value || null) as AssetClass | null)}>
            <option value="">All types</option>
            {types.map((c) => <option key={c} value={c}>{CLASS_LABEL[c]}</option>)}
          </select>
        )}
      </div>

      {shown.length === 0 && <p className="notice" style={{ marginTop: '1rem' }}>{empty}</p>}
      {byType(shown).map((g) => (
        <section key={g.type} className="eq__group">
          <h2 className="label">{CLASS_LABEL[g.type]} · {g.rows.length}</h2>
          <ul className="eq__rows">{g.rows.map((r) => <Row key={r.v.asset.id} r={r} today={today} q={q} pick={printing ? pick : null} />)}</ul>
        </section>
      ))}

      {retired.length > 0 && (
        <div className="eq__group">
          <button type="button" className="linklike" aria-expanded={showRetired} onClick={() => setShowRetired(!showRetired)}>{showRetired ? 'Hide' : 'Show'} the {retired.length} no longer in use</button>
          {showRetired && <ul className="eq__rows">{retired.map((r) => <Row key={r.v.asset.id} r={r} today={today} q={q} pick={null} />)}</ul>}
        </div>
      )}
    </div>
  );
}

function Row({ r, today, q, pick }: { r: BoardRow; today: string; q: string; pick: ReturnType<typeof usePick> | null }) {
  const a = r.v.asset;
  const who = custodySays(r.v.custody, today);
  const what = [
    a.asset_no, categoryLabel(a),
    a.ownership === 'own' ? null : a.ownership === 'hired' ? `Hired${a.supplier ? ` from ${a.supplier}` : ''}` : `Belongs to ${a.supplier ?? 'a third party'}`,
  ].filter(Boolean).join(' · ');
  const where = [r.machine?.jobs.length ? `On ${r.machine.jobs.join(', ')}` : null, a.location ? `Kept at ${a.location}` : null].filter(Boolean).join(' · ');
  return (
    <li className={`eq__row${a.active ? '' : ' eq__row--retired'}`}>
      {pick && <PickBox id={a.id} pick={pick} label={a.name} />}
      <Link className="eq__open" href={`/assets/${a.id}${q}`}>
        <span className="eq__main">
          <b>{a.name}</b>
          {what && <span className="eq__sub">{what}</span>}
          {r.v.custody ? <span className={`eq__who${r.lateBack ? ' eq__who--late' : ''}`}>{who.text}{r.lateBack ? ' — late' : ''}</span> : where && <span className="eq__sub">{where}</span>}
          {!a.active && a.retired_reason && <span className="eq__sub">{a.retired_reason}</span>}
        </span>
        {a.active && <CheckPill check={r.check} />}
        <span className="eq__go" aria-hidden>›</span>
      </Link>
    </li>
  );
}

/** Adding anything: first what it is, then three or four questions. A machine goes onto the plant register and this job's list, as on the Plant page. */
function AddSomething({ orgId, projectId, today, onCancel }: { orgId: string; projectId: string; today: string; onCancel: () => void }) {
  const router = useRouter();
  const [cls, setCls] = useState<AssetClass | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function machineAdded(row: RegisterRow) {
    setError(null);
    const supabase = createClient();
    const { error: onJobError } = await supabase.from('project_plant').upsert({ project_id: projectId, plant_id: row.id, active: true }, { onConflict: 'project_id,plant_id' });
    if (onJobError) { setError(`${row.name} is on the plant register, but could not be put on this job: ${onJobError.message}`); router.refresh(); return; }
    const { data } = await supabase.from('assets').select('id').eq('plant_id', row.id).maybeSingle();
    if (data?.id) router.push(`/assets/${data.id as string}?project=${projectId}`);
    else { onCancel(); router.refresh(); }
  }

  return (
    <div className="eq__card eq__add">
      <div className="eq__add-head">
        <p className="label">{cls ? `Add · ${CLASS_LABEL[cls]}` : 'What are you adding?'}</p>
        <button type="button" className="linklike" onClick={cls ? () => setCls(null) : onCancel}>{cls ? 'Change type' : 'Cancel'}</button>
      </div>
      {!cls && (
        <div className="eq__types">
          {ASSET_CLASSES.map((c) => (
            <button key={c} type="button" className="eq__type" onClick={() => setCls(c)}><b>{CLASS_LABEL[c]}</b><span>{c === 'plant' ? 'Machines, trucks and trailers' : CLASS_HINT[c]}</span></button>
          ))}
        </div>
      )}
      {cls === 'plant' && <><AddPlantForm orgId={orgId} onAdded={(row) => void machineAdded(row)} /><p className="caption">It goes on this job&rsquo;s plant list too, so it can be prestarted.</p></>}
      {cls && cls !== 'plant' && <AddAssetForm key={cls} orgId={orgId} projectId={projectId} cls={cls} today={today} />}
      {error && <p className="alert" role="alert">{error}</p>}
      {cls && <button type="button" className="linklike" onClick={onCancel}>Cancel</button>}
    </div>
  );
}

const EXAMPLE: Partial<Record<AssetClass, string>> = {
  fire: '9 kg extinguisher — site office', first_aid: 'First-aid kit — ute 2', electrical: '15 m extension lead', lifting: '2 t chain sling',
  ppe: 'Harness 3', tool: 'Laser level', office: 'Site laptop',
};

function AddAssetForm({ orgId, projectId, cls, today }: { orgId: string; projectId: string; cls: AssetClass; today: string }) {
  const save = useSave();
  const router = useRouter();
  const [name, setName] = useState('');
  const [assetNo, setAssetNo] = useState('');
  const [barcode, setBarcode] = useState('');
  const [category, setCategory] = useState('');
  const [makeModel, setMakeModel] = useState('');
  const [serial, setSerial] = useState('');
  const [ownership, setOwnership] = useState<AssetOwnership>('own');
  const [supplier, setSupplier] = useState('');
  const [hireRef, setHireRef] = useState('');
  const [location, setLocation] = useState('');
  const [purchased, setPurchased] = useState('');
  const [notes, setNotes] = useState('');

  async function add() {
    if (!name.trim()) { save.setError('Give it a name.'); return; }
    let id: string | null = null;
    const ok = await save.run('add', async () => {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      const { data, error } = await supabase.from('assets').insert({
        org_id: orgId, asset_class: cls, name: name.trim(), asset_no: blankToNull(assetNo), barcode: blankToNull(barcode), category: blankToNull(category),
        make_model: blankToNull(makeModel), serial_no: blankToNull(serial), ownership, supplier: blankToNull(supplier), hire_ref: ownership === 'own' ? null : blankToNull(hireRef),
        location: blankToNull(location), purchased_on: purchased || null, notes: blankToNull(notes), created_by: auth.user?.id,
      }).select('id').single();
      if (error) throw new Error(error.message);
      id = data.id as string;
      return `${name.trim()} is added.`;
    });
    // On to its own page, where the checks it usually needs are one press away.
    if (ok && id) router.push(`/assets/${id}?project=${projectId}`);
  }

  return (
    <>
      <div className="regs__fields">
        <Field label="Name" wide><input className="field field--sm" value={name} autoFocus placeholder={EXAMPLE[cls] ?? 'What people call it'} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Where it is kept"><input className="field field--sm" value={location} placeholder="Site office, ute 2, the yard" onChange={(e) => setLocation(e.target.value)} /></Field>
        <Field label="Number on it"><input className="field field--sm" value={assetNo} placeholder="Optional" onChange={(e) => setAssetNo(e.target.value)} /></Field>
        <Field label="Whose is it">
          <select className="field field--sm" value={ownership} onChange={(e) => setOwnership(e.target.value as AssetOwnership)}>
            {ASSET_OWNERSHIP.map((o) => <option key={o} value={o}>{o === 'own' ? 'Ours' : OWNERSHIP_LABEL[o]}</option>)}
          </select>
        </Field>
        {ownership !== 'own' && <Field label={ownership === 'hired' ? 'Hired from' : 'Who owns it'}><input className="field field--sm" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>}
        {ownership !== 'own' && <Field label="Hire reference"><input className="field field--sm" value={hireRef} placeholder="Their docket or contract number" onChange={(e) => setHireRef(e.target.value)} /></Field>}
      </div>
      <Fold label="More details (optional)">
        <div className="regs__fields">
          <Field label="Kind"><input className="field field--sm" value={category} placeholder="Extension lead, power board…" onChange={(e) => setCategory(e.target.value)} /></Field>
          <Field label="Make and model"><input className="field field--sm" value={makeModel} onChange={(e) => setMakeModel(e.target.value)} /></Field>
          <Field label="Serial number"><input className="field field--sm" value={serial} onChange={(e) => setSerial(e.target.value)} /></Field>
          <Field label="Barcode or tag"><input className="field field--sm" value={barcode} onChange={(e) => setBarcode(e.target.value)} /></Field>
          {ownership === 'own' && <Field label="Bought from"><input className="field field--sm" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>}
          <Field label={ownership === 'own' ? 'Bought on' : 'On hire since'}><input className="field field--sm" type="date" value={purchased} max={today} onChange={(e) => setPurchased(e.target.value)} /></Field>
          <Field label="Notes" wide><input className="field field--sm" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </div>
      </Fold>
      <Messages error={save.error} notice={null} />
      <button type="button" className="button" disabled={save.busy !== null || !name.trim()} onClick={() => void add()}>{save.busy ? 'Adding…' : 'Add it'}</button>
    </>
  );
}
