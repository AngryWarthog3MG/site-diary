import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries, canRunTalks } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { fmtDate } from '@/lib/pdf/dates';
import { perthDayOf } from '@/lib/emergency/model';
import {
  itpRef, lotRef, ncrRef, LOT_STATUS_LABEL, NCR_STATUS_LABEL, ncrReportState,
  type LotStatus, type NcrStatus,
} from '@/lib/quality/model';
import { NewItpForm, OpenLotForm, RaiseNcrForm, NcrClockSetting } from './quality-forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Lots, hold points & NCRs · Kooboolong IMS' };

/**
 * The job's quality record: its inspection and test plans, the lots worked to
 * them, the non-conformances raised, and the calibration register behind the
 * measurements. What Main Roads WA Specification 201 and council
 * specifications ask a civil contractor to run, and ISO 9001 cl. 8.5–8.7 and
 * 7.1.5 to evidence.
 */
export default async function QualityPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'quality')) redirect(`/?project=${current.project_id}`);

  const supabase = await createClient();
  const q = `?project=${current.project_id}`;
  const [{ data: itpRows }, { data: lotRows }, { data: ncrRows }, { data: proj }] = await Promise.all([
    supabase.from('itps').select('id, code, title, revision, status, spec_reference, issued_at, itp_points(id)').eq('project_id', current.project_id).order('code').order('revision', { ascending: false }),
    supabase.from('lots').select('id, seq, description, location, status, itp_id, opened_at').eq('project_id', current.project_id).order('seq', { ascending: false }),
    supabase.from('ncrs').select('id, seq, observation, status, detected_at, reported_to_principal_at, lot_id').eq('project_id', current.project_id).order('seq', { ascending: false }),
    supabase.from('projects').select('ncr_report_hours').eq('id', current.project_id).single(),
  ]);
  const itps = (itpRows ?? []) as Array<{ id: string; code: string; title: string; revision: number; status: 'draft' | 'issued' | 'superseded'; spec_reference: string | null; issued_at: string | null; itp_points: Array<{ id: string }> }>;
  const lots = (lotRows ?? []) as Array<{ id: string; seq: number; description: string; location: string; status: LotStatus; itp_id: string; opened_at: string }>;
  const ncrs = (ncrRows ?? []) as Array<{ id: string; seq: number; observation: string; status: NcrStatus; detected_at: string; reported_to_principal_at: string | null; lot_id: string | null }>;
  const clock = (proj?.ncr_report_hours as number | null) ?? null;
  const now = new Date().toISOString();
  const issued = itps.filter((i) => i.status === 'issued');
  const lotById = new Map(lots.map((l) => [l.id, l]));
  const canManage = canAuthorEntries(current.role);
  const canRun = canRunTalks(current.role);

  const short = (t: string) => (t.length > 80 ? `${t.slice(0, 80)}…` : t);
  const list: ListRow[] = [
    ...ncrs.map((n): ListRow => {
      const due = ncrReportState(n.detected_at, n.reported_to_principal_at, clock, now).state;
      const lot = n.lot_id ? lotById.get(n.lot_id) : null;
      return {
        id: n.id, href: `/quality/ncr/${n.id}${q}`, title: short(n.observation),
        sub: [`${ncrRef(n.seq)}${lot ? ` · ${lotRef(lot.seq)}` : ''} · found ${fmtDate(perthDayOf(n.detected_at))}`],
        alert: due === 'overdue' ? 'Not reported to the principal in time' : due === 'due' ? 'Still to report to the principal' : null,
        mark: { tone: n.status === 'closed' ? 'ok' : due === 'overdue' ? 'bad' : 'warn', text: NCR_STATUS_LABEL[n.status] },
        lists: [n.status === 'closed' ? 'closed' : 'ncrs'], group: 'Non-conformances',
      };
    }),
    ...lots.map((l): ListRow => ({
      id: l.id, href: `/quality/lot/${l.id}${q}`, title: l.description, sub: [`${lotRef(l.seq)} · ${l.location}`],
      mark: { tone: l.status === 'nonconforming' ? 'bad' : l.status === 'conforming' ? 'ok' : 'none', text: LOT_STATUS_LABEL[l.status] },
      lists: [l.status === 'open' || l.status === 'nonconforming' ? 'lots' : 'closed'], group: 'Lots',
    })),
    ...itps.map((i): ListRow => ({
      id: i.id, href: `/quality/itp/${i.id}${q}`, title: i.title,
      sub: [`${itpRef(i.code, i.revision)} · ${i.itp_points.length} point${i.itp_points.length === 1 ? '' : 's'}`, i.spec_reference],
      mark: i.status === 'draft' ? { tone: 'warn', text: 'Draft' } : i.status === 'issued' ? { tone: 'ok', text: i.issued_at ? `Issued ${fmtDate(perthDayOf(i.issued_at))}` : 'Issued' } : { tone: 'none', text: 'Replaced' },
      lists: [i.status === 'superseded' ? 'closed' : 'itps'], group: 'Inspection and test plans',
    })),
  ];

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Lots, hold points &amp; NCRs</h1>
      <p className="page-subtitle">The work in lots, each checked against its plan, and anything that did not meet it.</p>
      <Listing
        rows={list}
        firstFilled
        find="Words, place or number"
        tabs={[
          { key: 'ncrs', label: 'NCRs open', warn: true, empty: 'No non-conformances open.' },
          { key: 'lots', label: 'Lots open', empty: 'No lots open.' },
          { key: 'itps', label: 'Test plans', empty: 'No inspection and test plans yet.' },
          { key: 'closed', label: 'Finished', empty: 'Nothing finished yet.' },
        ]}
      />
      {(canRun || canManage) && (
        <section className="ls__group ls__adds">
          <h2 className="label">Add one</h2>
          {canRun && <RaiseNcrForm projectId={current.project_id} />}
          {canRun && (issued.length > 0
            ? <OpenLotForm projectId={current.project_id} itps={issued.map((i) => ({ id: i.id, label: `${itpRef(i.code, i.revision)} — ${i.title}` }))} />
            : <p className="caption">To open a lot, issue an inspection and test plan first.</p>)}
          {canManage && <NewItpForm projectId={current.project_id} />}
        </section>
      )}
      <section className="ls__group">
        <h2 className="label">Reporting an NCR</h2>
        <p className="caption">
          {clock == null
            ? 'No deadline set for this job. Set one if the head contractor or subcontract has it — Main Roads WA Specification 201 asks for 24 hours.'
            : `This job's contract: tell the principal within ${clock} hours of finding it.`}
        </p>
        {current.role === 'admin' && <NcrClockSetting projectId={current.project_id} hours={clock} />}
        <p className="caption"><Link className="linklike" href={`/quality/equipment${q}`}>Calibration register</Link></p>
      </section>
    </main>
  );
}
