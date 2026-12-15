import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { perthToday } from '@/lib/push/decide';
import { buildMatrix, competencies, mergePeople } from '@/lib/training/model';
import { bookingsByPerson } from '@/lib/training/courses';
import { loadTraining } from '@/lib/training/load';
import type { TicketFacts } from '@/lib/crew/tickets';
import { Matrix } from './matrix';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Training matrix · Kooboolong IMS' };

/** Who holds what, what each role needs, what is expiring — this job's crew, or the whole company. */
export default async function TrainingPage({ searchParams }: { searchParams: Promise<{ project?: string; scope?: string }> }) {
  const { userId, memberships } = await requireUser();
  const { project, scope } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'training')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  const orgId = current.project.org.id;
  const wholeCompany = scope === 'company';
  const crewQuery = supabase.from('crew').select('name, role, project:projects!inner(org_id)').eq('active', true);
  const [{ data: crew }, { data: tickets }, { data: reqs }, { data: custom }, { data: staff }, training] = await Promise.all([
    wholeCompany ? crewQuery.eq('project.org_id', orgId) : crewQuery.eq('project_id', current.project_id),
    supabase.from('crew_tickets').select('person_name, ticket_type, expires_on, active, issued_on').eq('org_id', orgId),
    supabase.from('competency_requirements').select('role, competency').eq('org_id', orgId),
    supabase.from('org_competencies').select('key, label, valid_months, active').eq('org_id', orgId).order('label'),
    // Whole company: the staff list too (README R123), so someone on no job yet still shows with what their role needs.
    wholeCompany ? supabase.from('staff').select('name, role').eq('org_id', orgId).eq('active', true) : Promise.resolve({ data: [] as Array<{ name: string; role: string | null }> }),
    // Classes people are booked on (README R188): shown beside a gap, never filling it.
    loadTraining(supabase, orgId),
  ]);
  const today = perthToday();
  const crewList = [...((crew ?? []) as Array<{ name: string; role: string | null }>), ...((staff ?? []) as Array<{ name: string; role: string | null }>)].map((c) => ({ name: c.name, role: c.role }));
  const ticketRows = ((tickets ?? []) as Array<TicketFacts & { person_name: string; issued_on: string | null }>);
  // On a job: its crew, with their tickets. Whole company: everyone with a ticket too.
  const people = mergePeople(crewList, wholeCompany ? ticketRows : ticketRows.filter((t) => crewList.some((c) => c.name.trim().toLowerCase().replace(/\s+/g, ' ') === t.person_name.trim().toLowerCase().replace(/\s+/g, ' '))));
  const comps = competencies((custom ?? []) as Array<{ key: string; label: string; valid_months: number | null; active: boolean }>);
  const { rows, columns } = buildMatrix(people, comps, (reqs ?? []) as Array<{ role: string; competency: string }>, today, bookingsByPerson(training.attendees, training.classes, training.courses, today));
  const q = `?project=${current.project_id}`;
  const canManage = canAuthorEntries(current.role);
  const gaps = rows.reduce((n, r) => n + r.gaps.length, 0);
  const expiring = rows.reduce((n, r) => n + r.expiring.length, 0);
  return (
    <main className="sheet sheet--wide">
      <p className="label"><BrandMark size={18} /> {wholeCompany ? current.project.org.name : current.project.name}</p>
      <h1 className="page-title">Training matrix</h1>
      <p className="page-subtitle">Who holds which ticket. Red is missing or expired, amber runs out within 30 days. Press a square to record one.</p>
      <div className="ls">
        <nav className="ls__tabs" aria-label="Whose training">
          <Link className={`ls__tab${wholeCompany ? '' : ' ls__tab--on'}`} href={`/training${q}`}><b>This job</b><span>The crew here</span></Link>
          <Link className={`ls__tab${wholeCompany ? ' ls__tab--on' : ''}`} href={`/training${q}&scope=company`}><b>Whole company</b><span>Everyone, on any job</span></Link>
        </nav>
        <dl className="ls__facts">
          <div><dt>People</dt><dd>{rows.length}</dd></div>
          <div><dt>Missing or expired</dt><dd className={gaps > 0 ? 'vr-missing' : undefined}>{gaps}</dd></div>
          <div><dt>Running out soon</dt><dd>{expiring}</dd></div>
        </dl>
      </div>
      {(reqs ?? []).length === 0 && canManage && <p className="notice">No role requirements set yet, so nothing shows as a gap. Set what each role must hold.</p>}
      <Matrix rows={rows} columns={columns} allCompetencies={comps} orgId={orgId} projectId={current.project_id} userId={userId} canManage={canManage} today={today} />
      <section className="ls__group">
        <h2 className="label">More</h2>
        <div className="ls__types">
          {canManage && <Link className="ls__type" href={`/training/requirements${q}`}><b>What each role needs</b><span>The tickets a role must hold</span></Link>}
          <Link className="ls__type" href={`/training/classes${q}`}><b>Training classes</b><span>Book people in, mark who came</span></Link>
          <Link className="ls__type" href={`/training/courses${q}`}><b>Courses</b><span>What is taught, and the ticket it gives</span></Link>
          <Link className="ls__type" href={`/training/report${q}`}><b>Training report</b><span>Hours and results, by person</span></Link>
        </div>
      </section>
    </main>
  );
}
