import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, canReport } from '@/lib/auth';
import { sees } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { OutboxStatus } from '@/components/outbox-status';
import { fmtPerthDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { KIND_LABEL, STATUS_LABEL, incidentRef, actionOverdue, type IncidentKind, type IncidentStatus } from '@/lib/incidents/model';
import { controlState, CONTROL_STATE_LABEL, type ControlFacts } from '@/lib/incidents/controls';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hazards & incidents · Kooboolong IMS' };

interface Row {
  id: string; seq: number; kind: IncidentKind; status: IncidentStatus; notifiable: boolean; occurred_at: string;
  location: string | null; description: string; injured_name: string | null; critical_risk: boolean;
  hazard_controls: ControlFacts[];
  incident_actions: Array<{ due_on: string | null; done_at: string | null }>;
  /** One per report, so PostgREST hands it back as an object, not a list. */
  incident_investigations: { status: string; due_on: string | null } | Array<{ status: string; due_on: string | null }> | null;
}

/** The register: open first, the oldest open at the top, closed below. */
export default async function IncidentsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships, userId } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) {
    return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  }
  if (!sees(current, 'incidents')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  // A labourer reads only their own reports — the database enforces it (README R75); the filter says so here too.
  const ownOnly = current.role === 'labourer';
  let query = supabase
    .from('incidents')
    .select('id, seq, kind, status, notifiable, occurred_at, location, description, injured_name, critical_risk, hazard_controls(level, status), incident_actions(due_on, done_at), incident_investigations(status, due_on)')
    .eq('project_id', current.project_id);
  if (ownOnly) query = query.eq('reported_by', userId);
  const { data } = await query.order('occurred_at', { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];
  const today = perthToday();
  const open = rows.filter((r) => r.status !== 'closed').sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
  const closed = rows.filter((r) => r.status === 'closed');
  const q = `?project=${current.project_id}`;

  const list: ListRow[] = [...open, ...closed].map((r) => {
    const openActions = r.incident_actions.filter((a) => a.done_at == null).length;
    const late = r.incident_actions.filter((a) => actionOverdue(a, today)).length;
    const inv = Array.isArray(r.incident_investigations) ? r.incident_investigations[0] ?? null : r.incident_investigations ?? null;
    const invLate = inv?.status === 'open' && inv.due_on != null && inv.due_on < today;
    const cs = r.kind === 'hazard' && r.status !== 'closed' ? controlState(r.hazard_controls ?? []) : null;
    const uncontrolled = cs === 'no_controls' || cs === 'control_pending';
    const isOpen = r.status !== 'closed';
    const flags = [r.notifiable ? 'NOTIFIABLE' : null, r.critical_risk && isOpen ? 'CRITICAL' : null].filter(Boolean).join(' · ');
    const todo = isOpen ? [
      late > 0 ? `${late} action${late === 1 ? '' : 's'} overdue` : openActions > 0 ? `${openActions} action${openActions === 1 ? '' : 's'} to do` : null,
      invLate ? 'investigation overdue' : inv?.status === 'finished' ? 'investigation waiting on sign-off' : inv?.status === 'open' ? 'under investigation' : null,
    ].filter(Boolean).join(' · ') : '';
    return {
      id: r.id, href: `/incidents/${r.id}`,
      title: `${KIND_LABEL[r.kind]}${r.location ? ` — ${r.location}` : ''}`,
      sub: [r.description.length > 90 ? `${r.description.slice(0, 90)}…` : r.description, `${incidentRef(r.seq)} · ${fmtPerthDate(r.occurred_at)}${flags ? ` · ${flags}` : ''}`],
      alert: todo || null,
      mark: !isOpen ? { tone: 'ok' as const, text: 'Closed' }
        : late > 0 || invLate ? { tone: 'bad' as const, text: 'Overdue' }
          : uncontrolled ? { tone: r.critical_risk ? 'bad' as const : 'warn' as const, text: CONTROL_STATE_LABEL[cs!] }
            : { tone: r.notifiable ? 'warn' as const : 'none' as const, text: cs ? CONTROL_STATE_LABEL[cs] : STATUS_LABEL[r.status] },
      lists: [isOpen ? 'open' : 'closed', ...(uncontrolled ? ['uncontrolled'] : []), ...(isOpen && (late > 0 || invLate) ? ['late'] : [])],
      find: [r.injured_name, r.description].filter(Boolean).join(' '),
    };
  });

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">{ownOnly ? 'Your hazard reports' : <>Hazards &amp; incidents</>}</h1>
      <p className="page-subtitle">
        {ownOnly
          ? 'See something unsafe, or someone hurt? Report it here with a photo. Your reports are below.'
          : 'Report it in a minute, with photos. It stays open until it is fixed and every action is done.'}
      </p>
      <OutboxStatus />
      {canReport(current.role) && (
        <div className="ls__bar">
          <Link className="button" href={`/incidents/new${q}`}>Report a hazard or incident</Link>
          {!ownOnly && <Link className="linklike" href={`/incidents/causes${q}`}>Edit the lists of causes</Link>}
        </div>
      )}
      <Listing
        rows={list}
        find="Place, words or number"
        tabs={[
          { key: 'open', label: 'Open', empty: ownOnly && rows.length === 0 ? 'You have not reported anything yet.' : 'Nothing open.' },
          ...(ownOnly ? [] : [{ key: 'uncontrolled', label: 'Hazards not controlled', warn: true, empty: 'Every open hazard has a control in place.' }]),
          { key: 'late', label: 'Overdue', warn: true, empty: 'Nothing is overdue.' },
          { key: 'closed', label: 'Closed', empty: 'Nothing closed yet.' },
        ]}
      />
    </main>
  );
}
