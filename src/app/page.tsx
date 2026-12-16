import Link from 'next/link';
import { Suspense } from 'react';
import { BrandMark } from '@/components/brand-mark';
import { RefreshButton } from '@/components/refresh-button';
import { SectionBar } from '@/components/section-bar';
import { SearchBox } from '@/components/search-box';
import {
  requireUser,
  resolveProject,
  canAuthorEntries,
  moneyState,
} from '@/lib/auth';
import { MoneyLock } from '@/components/money-lock';
import { ApprovalsNudge, InboxNudge } from '@/components/inbox-nudge';
import { WaitingPanel } from '@/components/waiting-panel';
import { canRunTalks, canReport, sees, ROLE_LABEL, type Screen } from '@/lib/roles';
import { navFor, viewerFor } from '@/lib/nav';
import { jobFeatures } from '@/lib/features';
import { createClient } from '@/lib/supabase/server';
import { SignOutButton } from '@/components/sign-out-button';
import { TodayPanel } from './today-panel';
import { DashboardCards, DashboardSkeleton } from './dashboard-cards';
import { FirstRun } from '@/components/first-run';
import { LabourerHome } from './labourer-home';

export const dynamic = 'force-dynamic';

/**
 * The opening page, laid out the way the office's compliance systems lay
 * theirs out: the company and the person across the top, a bar of section
 * headings under that (each opens a panel of what is in it), a row of the
 * things you raise most, then the cards — today's diary first, and beside it
 * every figure the office looks for, read from the record. The headings are
 * the same list the drawer and the rail draw (`src/lib/nav.ts`), filtered by
 * the role the server already knows.
 */
export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const { userId, email, profile, memberships, aal } = await requireUser();
  const { project: projectParam } = await searchParams;
  // A job named in the URL that is no longer this account's (a remembered id after access
  // changed, an old link) falls back to the account's own default rather than a dead end.
  const current = resolveProject(memberships, projectParam) ?? (projectParam ? resolveProject(memberships, undefined) : null);

  if (!current) {
    return (
      <main className="app-shell app-shell--narrow">
        <section className="sheet">
        <p className="label"><BrandMark size={20} withName /></p>
        <hr className="rule" />
        <p className="notice gap">
          You are signed in as <strong>{email}</strong>, and that account is not on a
          project yet. If that is the wrong address, sign out and use the right one; if it
          is right, your site admin needs to add you.
        </p>
        <hr className="rule" />
        <SignOutButton />
        </section>
      </main>
    );
  }

  if (current.role === 'labourer') {
    // On more than one job, they choose which (README R154): the switcher writes the job cookie and the page re-reads.
    const jobs = memberships.filter((m) => m.project.active).map((m) => ({ id: m.project_id, name: m.project.name, code: m.project.code, org: { name: m.project.org.name, code: m.project.org.code } }));
    return <LabourerHome current={current} name={profile?.full_name ?? email ?? 'You'} userId={userId} jobs={jobs} />;
  }

  const activeJobs = memberships.filter((m) => m.project.active).length;
  const q = `?project=${current.project_id}`;
  const groups = navFor({ ...viewerFor(current, activeJobs), features: await jobFeatures(await createClient(), current.project_id) });
  const talks = canRunTalks(current.role);
  const reports = canReport(current.role);
  const authors = canAuthorEntries(current.role);
  // A quick button is a door like any other: the role must allow it AND the screen must be ticked for this person (README R57).
  const opens = (screen: Screen) => sees(current, screen);

  return (
    <main className="app-shell home-shell dash">
      <header className="dash-head">
        <div className="dash-head__title">
          <p className="label">{new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Perth' }).format(new Date())}</p>
          <h1 className="dash-title"><BrandMark size={26} /> {current.project.name}</h1>
          <p className="caption dash-head__sub">
            <span className="mono">{current.project.org.code}_{current.project.code}</span><span className="dash-head__org"> · {current.project.org.name}</span> · {profile?.full_name ?? email}, {ROLE_LABEL[current.role].toLowerCase()}
          </p>
        </div>
        <div className="dash-head__tools">
          <RefreshButton />
          <SignOutButton />
        </div>
      </header>
      <ProjectSwitcher memberships={memberships} currentId={current.project_id} />
      {/* Anyone who sees the money and has not set up, or not entered, their code is told so here first (README R106). */}
      <MoneyLock state={moneyState(current, aal)} next={`/${q}`} />
      <InboxNudge userId={userId} />
      {(current.role === 'admin' || current.role === 'pm') && <ApprovalsNudge orgId={current.project.org.id} projectId={current.project_id} />}
      <WaitingPanel userId={userId} projectId={current.project_id} />

      <SearchBox projectId={current.project_id} />
      <SectionBar groups={groups} q={q} jobId={current.project_id} orgName={current.project.org.name} />
      <FirstRun role={current.role} />

      {((reports && opens('incidents')) || (!talks && reports && opens('signin')) || (talks && (opens('inspections') || opens('prestart') || opens('orders'))) || (authors && opens('permits'))) && (
        <section className="dash-quick" aria-label="Quick actions">
        <p className="label">Quick actions</p>
        <div className="dash-actions">
          {reports && opens('incidents') && <Link className="dash-action" href={`/incidents/new${q}`}><span aria-hidden>⚠</span> New hazard</Link>}
          {!talks && reports && opens('signin') && <Link className="dash-action" href={`/signin${q}`}><span aria-hidden>⇥</span> Sign in / out</Link>}
          {talks && opens('inspections') && <Link className="dash-action" href={`/inspections/new${q}`}><span aria-hidden>☑</span> New inspection</Link>}
          {opens('forms') && <Link className="dash-action" href={`/forms${q}`}><span aria-hidden>▦</span> Fill a form</Link>}
          {authors && opens('permits') && <Link className="dash-action" href={`/permits/new${q}`}><span aria-hidden>▤</span> New permit</Link>}
          {talks && opens('prestart') && <Link className="dash-action" href={`/prestart/new${q}`}><span aria-hidden>☀</span> New prestart</Link>}
          {talks && opens('orders') && <Link className="dash-action" href={`/orders${q}#raise`}><span aria-hidden>▣</span> Order / plant issue</Link>}
        </div>
        </section>
      )}

      <div className="dash-body">
        <section className="dash-card dash-card--diary">
          <TodayPanel
            projectId={current.project_id}
            canRecord={authors}
            addsPhotos={!authors && canRunTalks(current.role)}
            canPrestart={talks}
            doors={{ prestart: opens('prestart'), permits: opens('permits'), incidents: opens('incidents'), signin: opens('signin'), plant: opens('plant'), entries: opens('entries'), weekly: opens('weekly') }}
            roleLabel={ROLE_LABEL[current.role].toLowerCase() === 'project manager' ? 'the project manager' : `the ${ROLE_LABEL[current.role].toLowerCase()}`}
          />
        </section>
        <div className="dash-side">
          <p className="label dash-side__label">At a glance</p>
          <div className="dash-grid">
            <Suspense fallback={<DashboardSkeleton />}>
              <DashboardCards projectId={current.project_id} orgId={current.project.org.id} member={current} userId={userId} />
            </Suspense>
          </div>
        </div>
      </div>
    </main>
  );
}

/**
 * One person, several sites. Shown only when there is actually a choice —
 * a single-project supervisor never sees it.
 */
function ProjectSwitcher({
  memberships,
  currentId,
}: {
  memberships: Awaited<ReturnType<typeof requireUser>>['memberships'];
  currentId: string;
}) {
  const active = memberships.filter((m) => m.project.active);
  if (active.length < 2) return null;

  return (
    <ul className="chips home-switcher">
      {active.map((m) => (
        <li key={m.project_id}>
          <Link
            className={`chip chip--link${m.project_id === currentId ? ' chip--on' : ''}`}
            href={`/?project=${m.project_id}`}
          >
            {m.project.org.code}-{m.project.code}
          </Link>
        </li>
      ))}
    </ul>
  );
}
