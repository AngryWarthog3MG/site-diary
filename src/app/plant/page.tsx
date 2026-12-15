import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, canRunTalks, guardScreen } from '@/lib/auth';
import { canExportReports } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { Fold } from '@/components/fold';
import { fmtDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { PLANT_KIND_LABEL, isPlantKind } from '@/lib/plant/checklist';
import { PlantRegister, type RegisterRow } from './plant-register';
import { DefectList, type DefectRow } from './defect-list';
import { OutboxStatus } from '@/components/outbox-status';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Plant prestarts · Kooboolong IMS' };

/**
 * Plant: which machines have been walked around this morning, what is
 * tagged out, what is still open from earlier days, and the fleet itself.
 */
export default async function PlantPage({ searchParams }: { searchParams: Promise<{ project?: string; kept?: string }> }) {
  const { memberships } = await requireUser();
  const { project, kept } = await searchParams;
  const current = resolveProject(memberships, project);
  guardScreen(current, 'plant');
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;

  const supabase = await createClient();
  const orgId = current.project.org.id;
  const today = perthToday();
  const canRun = canRunTalks(current.role);
  const q = `?project=${current.project_id}`;

  const [{ data: register }, { data: todays }, { data: open }, { data: recent }, { data: onJobRows }] = await Promise.all([
    supabase.from('plant_register').select('id, name, kind, make_model, plant_no, ownership, supplier, active, aliases, inspection_basis, inspection_interval_months, registration_required, registration_no, registration_expires_on').eq('org_id', orgId).order('active', { ascending: false }).order('name'),
    supabase.from('plant_prestarts').select('id, plant_id, operator_name, fit_for_use, completed_at').eq('project_id', current.project_id).eq('prestart_date', today).not('completed_at', 'is', null).order('completed_at', { ascending: false }),
    supabase.from('plant_defects').select('id, plant_id, item_label, note, raised_at, plant:plant_register!inner(name)').eq('project_id', current.project_id).is('closed_at', null).order('raised_at', { ascending: false }),
    supabase.from('plant_prestarts').select('id, prestart_date, operator_name, fit_for_use, completed_at, plant:plant_register!inner(name)').eq('project_id', current.project_id).not('completed_at', 'is', null).order('prestart_date', { ascending: false }).order('completed_at', { ascending: false }).limit(40),
    supabase.from('project_plant').select('plant_id, active, sort_order').eq('project_id', current.project_id),
  ]);
  const onJob = new Set((onJobRows ?? []).filter((r) => r.active).map((r) => r.plant_id as string));
  const order = new Map((onJobRows ?? []).map((r) => [r.plant_id as string, (r.sort_order as number) ?? 0]));

  const rows = (register ?? []) as RegisterRow[];
  // Today's list is the machines on this job; the fleet is further down.
  const active = rows.filter((r) => r.active && onJob.has(r.id)).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) || a.name.localeCompare(b.name));
  const byPlant = new Map<string, { id: string; fit: boolean; operator: string }>();
  for (const t of todays ?? []) if (!byPlant.has(t.plant_id as string)) byPlant.set(t.plant_id as string, { id: t.id as string, fit: Boolean(t.fit_for_use), operator: t.operator_name as string });
  const name = (v: unknown) => ((Array.isArray(v) ? v[0] : v) as { name?: string } | null)?.name ?? '—';
  const defects: DefectRow[] = (open ?? []).map((d) => ({ id: d.id as string, plant: name(d.plant), item: d.item_label as string, note: (d.note as string | null) ?? null, raised: d.raised_at as string }));
  const month = `${today.slice(0, 7)}-01`;
  const list: ListRow[] = [
    ...active.map((m): ListRow => {
      const t = byPlant.get(m.id);
      return {
        id: `m-${m.id}`, title: m.name,
        href: t ? `/plant/${t.id}` : canRun ? `/plant/new${q}&plant=${m.id}` : `/plant/machine/${m.id}${q}`,
        sub: [[m.plant_no, isPlantKind(m.kind) ? PLANT_KIND_LABEL[m.kind] : null].filter(Boolean).join(' · '), t ? `Checked by ${t.operator}` : null],
        mark: !t ? { tone: 'warn', text: canRun ? 'Check it' : 'Not checked' } : t.fit ? { tone: 'ok', text: 'Fit for use' } : { tone: 'bad', text: 'Not to be used' },
        lists: ['today', ...(t ? [] : ['todo'])],
      };
    }),
    ...(recent ?? []).map((r): ListRow => ({
      id: r.id as string, href: `/plant/${r.id}`, title: name(r.plant), sub: [`${fmtDate(r.prestart_date as string)} · ${r.operator_name as string}`],
      mark: r.fit_for_use ? { tone: 'ok', text: 'Fit for use' } : { tone: 'bad', text: 'Not to be used' }, lists: ['past'],
    })),
  ];

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Plant prestarts</h1>
      <p className="page-subtitle">Walk around every machine before it starts. Press a machine to check it; a defect tags it until someone closes it.</p>
      {kept === '1' && (
        <p className="notice" style={{ marginTop: '0.75rem' }}>
          Kept on this phone — no signal. It is signed and complete as far as the crew are concerned; it
          sends on its own when you are back in range and appears below then.
        </p>
      )}
      <OutboxStatus />
      {canRun && <div className="ls__bar"><Link className="button" href={`/plant/new${q}`}>Check a machine</Link></div>}
      <Listing
        rows={list}
        find="Machine, person or date"
        tabs={[
          { key: 'today', label: 'On this job today', empty: 'No machines on this job yet. Tick them in the list of machines at the bottom of this page, or add one.' },
          { key: 'todo', label: 'Not checked yet', empty: 'Every machine here has been checked today.' },
          { key: 'past', label: 'Past checks', empty: 'None signed yet.' },
        ]}
      />

      <section className="ls__group">
        <h2 className="label">Open defects · {defects.length}</h2>
        <DefectList projectId={current.project_id} initial={defects} canClose={canRun} />
      </section>

      <section className="ls__group">
        <h2 className="label">The company&rsquo;s machines</h2>
        <Fold label="Put a machine on this job, or add one" count={rows.filter((r) => r.active).length}>
          <p className="caption">One list for every job. Tick <b>On this job</b> for the machines here. One no longer around is retired, never deleted.</p>
          <PlantRegister orgId={orgId} projectId={current.project_id} initial={rows} onJob={[...onJob]} canEdit={canRun} />
        </Fold>
        <p className="regs__links">
          <a className="linklike" href={`/api/plant/register/pdf?project=${current.project_id}`} target="_blank" rel="noreferrer">Print the plant register</a>
          {canExportReports(current.role) && <a className="linklike" href={`/api/plant/export?project=${current.project_id}&from=${month}&to=${today}`}>This month&rsquo;s checks as a spreadsheet</a>}
        </p>
      </section>
    </main>
  );
}
