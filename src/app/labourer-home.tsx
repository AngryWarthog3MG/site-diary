import Link from 'next/link';
import { SearchBox } from '@/components/search-box';
import { BrandMark } from '@/components/brand-mark';
import { SignOutButton } from '@/components/sign-out-button';
import { FirstRun } from '@/components/first-run';
import { createClient } from '@/lib/supabase/server';
import { perthToday } from '@/lib/push/decide';
import { fmtDate } from '@/lib/pdf/dates';
import { normaliseName } from '@/lib/crew/tickets';
import { eventClock, hoursOnSite, outClock, type SignInRow } from '@/lib/signin/register';
import type { Membership } from '@/lib/auth';
import { loadCurrentPlan } from '@/lib/emergency/load';
import { loadHeadContractorEmergencyPlan } from '@/lib/subcontract/load';
import { InboxNudge } from '@/components/inbox-nudge';
import { WaitingPanel } from '@/components/waiting-panel';
import { JobSwitcher, type SwitchableJob } from '@/components/job-switcher';
import { loadPlantOnJob } from '@/lib/plant/on-job';

/**
 * The labourer's opening page: are they signed in right now, and the two
 * buttons. No diary, no figures, no heading bar — the role has two doors and
 * this page is those two doors (README R57). The sign-in state is read from
 * today's register by name, so a supervisor signing them in at the gate shows
 * here too.
 */
export async function LabourerHome({ current, name, userId, jobs = [] }: { current: Membership; name: string; userId: string; /** Every job they are on (README R154): with more than one, the home carries the switcher. */ jobs?: SwitchableJob[] }) {
  const supabase = await createClient();
  const today = perthToday();
  const planPromise = loadCurrentPlan(supabase, current.project_id);
  const sitePlanPromise = loadHeadContractorEmergencyPlan(supabase, current.project_id);
  const { data: prestartRows } = await supabase
    .from('prestarts')
    .select('id, prestart_attendees(attendee_name)')
    .eq('project_id', current.project_id)
    .eq('prestart_date', today)
    .is('completed_at', null)
    .limit(1);
  const prestart = (prestartRows ?? [])[0] as { id: string; prestart_attendees: Array<{ attendee_name: string }> | null } | undefined;
  const signedPrestart = Boolean(prestart?.prestart_attendees?.some((a) => normaliseName(a.attendee_name) === normaliseName(name)));
  // The method statements in use on the job that this person has not signed on to (README R153): their own
  // sign-ons are theirs to read, an active SWMS is every member's.
  const { data: swmsRows } = await supabase.from('swms').select('id, title, version').eq('project_id', current.project_id).eq('status', 'active').order('title');
  const swmsIds = (swmsRows ?? []).map((r) => r.id as string);
  const { data: mySignons } = swmsIds.length ? await supabase.from('swms_signons').select('swms_id, attendee_name').in('swms_id', swmsIds) : { data: [] };
  const signedSwms = new Set(((mySignons ?? []) as Array<{ swms_id: string; attendee_name: string }>).filter((r) => normaliseName(r.attendee_name) === normaliseName(name)).map((r) => r.swms_id));
  const swmsToSign = ((swmsRows ?? []) as Array<{ id: string; title: string; version: number }>).filter((r) => !signedSwms.has(r.id));
  const { data } = await supabase
    .from('site_signins')
    .select('id, person_name, company, person_kind, inducted, signed_in_at, signed_in_on_device_at, signed_out_at, signed_out_on_device_at, signed_out_stated_at')
    .eq('project_id', current.project_id)
    .eq('signin_date', today)
    .order('signed_in_on_device_at');
  const mine = ((data ?? []) as SignInRow[]).filter((r) => normaliseName(r.person_name) === normaliseName(name));
  const open = mine.find((r) => r.signed_out_at == null) ?? null;
  const done = mine.filter((r) => r.signed_out_at != null);
  const q = `?project=${current.project_id}`;
  // The machines on this job and the ones they have checked today (README R162): their own checks are all a
  // labourer reads, which is exactly what this row needs.
  const [machines, { data: myChecks }] = await Promise.all([
    loadPlantOnJob(supabase, current.project_id),
    supabase.from('plant_prestarts').select('plant_id, fit_for_use').eq('project_id', current.project_id).eq('prestart_date', today).not('completed_at', 'is', null),
  ]);
  const checkedToday = new Set(((myChecks ?? []) as Array<{ plant_id: string }>).map((r) => r.plant_id));
  const unchecked = machines.filter((m) => !checkedToday.has(m.id));
  const [plan, sitePlan] = await Promise.all([planPromise, sitePlanPromise]);
  // The forms that name a labourer (README R180): the database returns only an issued form whose audience includes
  // their role, and only their own submissions.
  const [{ data: myForms }, { data: myOpenForms }] = await Promise.all([
    supabase.from('form_templates').select('id, title').eq('status', 'issued').order('title'),
    supabase.from('form_submissions').select('id, template_title').eq('project_id', current.project_id).eq('status', 'open').eq('started_by', userId),
  ]);
  // Photographs of the day (README R199): only for a labourer the office has switched on, on this job. Asked of the
  // database, and never allowed to fail the home — an error, or a database without the function yet, reads as no.
  const { data: mayAddPhotos, error: photosError } = await supabase.rpc('can_add_day_photos', { p_project: current.project_id });
  const addsPhotos = !photosError && mayAddPhotos === true;
  const { count: photosToday } = addsPhotos
    ? await supabase.from('day_photos').select('id', { count: 'exact', head: true }).eq('project_id', current.project_id).eq('taken_on', today)
    : { count: 0 };
  const formsToFill = ((myForms ?? []) as Array<{ id: string; title: string }>);
  const openForms = ((myOpenForms ?? []) as Array<{ id: string; template_title: string }>);

  return (
    <main className="app-shell home-shell dash labhome">
      <header className="dash-head">
        <div className="dash-head__brand">
          <BrandMark size={34} />
          <div>
            <p className="dash-head__app">Kooboolong IMS</p>
            <p className="dash-head__job">{current.project.name}</p>
          </div>
        </div>
        <div className="dash-head__who">
          <p className="dash-head__name">{name}</p>
          <div className="dash-head__tools"><SignOutButton /></div>
        </div>
      </header>
      <SearchBox projectId={current.project_id} />
      {jobs.length > 1 && (
        <section className="labhome__jobs">
          <p className="caption">You are on {jobs.length} jobs. Pick the one you are at today — the gate, the prestart and the SWMS below are that job’s.</p>
          <JobSwitcher jobs={jobs} currentId={current.project_id} compact />
        </section>
      )}
      <FirstRun role={current.role} />
      <InboxNudge userId={userId} />
      <WaitingPanel userId={userId} projectId={current.project_id} />

      {/* Your day on one card (README R153): the gate, the briefing, the method statements — each row says where you
          stand and takes you there. Nothing to go looking for. */}
      <section className="labhome__status labhome__day">
        <p className="label">{fmtDate(today)} · your day on {current.project.name}</p>
        <ul className="labhome__list">
          <li className={`labhome__row${open ? ' labhome__row--done' : done.length > 0 ? ' labhome__row--done' : ' labhome__row--todo'}`}>
            <span className="labhome__tick" aria-hidden>{open || done.length > 0 ? '✓' : '○'}</span>
            <span className="labhome__what">
              <b>Gate</b>
              {open
                ? <>Signed in since {eventClock(open.signed_in_on_device_at, open.signed_in_at)}</>
                : done.length > 0
                  ? <>Signed out at {outClock(done[done.length - 1])}{hoursOnSite(done[done.length - 1]) != null ? ` · ${hoursOnSite(done[done.length - 1])} h today` : ''}</>
                  : <>Not signed in yet today</>}
            </span>
            <Link className="labhome__go" href={`/signin${q}`}>{open ? 'Sign out' : done.length > 0 ? 'Sign in again' : 'Sign in'}</Link>
          </li>
          <li className={`labhome__row${signedPrestart ? ' labhome__row--done' : prestart ? ' labhome__row--todo' : ''}`}>
            <span className="labhome__tick" aria-hidden>{signedPrestart ? '✓' : prestart ? '○' : '–'}</span>
            <span className="labhome__what">
              <b>Prestart</b>
              {signedPrestart ? 'You have signed on to today’s briefing' : prestart ? 'Today’s briefing is open — read it and sign on' : 'No open briefing on this job right now'}
            </span>
            {prestart && !signedPrestart ? <Link className="labhome__go" href={`/prestart/sign${q}`}>Sign on</Link> : <Link className="labhome__go labhome__go--quiet" href={`/prestart/sign${q}`}>Look</Link>}
          </li>
          <li className={`labhome__row${swmsToSign.length === 0 ? (swmsIds.length ? ' labhome__row--done' : '') : ' labhome__row--todo'}`}>
            <span className="labhome__tick" aria-hidden>{swmsIds.length === 0 ? '–' : swmsToSign.length === 0 ? '✓' : '○'}</span>
            <span className="labhome__what">
              <b>SWMS</b>
              {swmsIds.length === 0
                ? 'No method statement in use on this job yet'
                : swmsToSign.length === 0
                  ? `Signed on to all ${swmsIds.length} in use`
                  : <>{swmsToSign.length} to sign on to: {swmsToSign.map((r) => r.title).join(', ')}</>}
            </span>
            {swmsToSign.length > 0 ? <Link className="labhome__go" href={`/swms/sign${q}`}>Sign on</Link> : swmsIds.length > 0 ? <Link className="labhome__go labhome__go--quiet" href={`/swms/sign${q}`}>Look</Link> : null}
          </li>
          {formsToFill.length > 0 && (
            <li className={`labhome__row${openForms.length > 0 ? ' labhome__row--todo' : ''}`}>
              <span className="labhome__tick" aria-hidden>{openForms.length > 0 ? '○' : '–'}</span>
              <span className="labhome__what">
                <b>Forms</b>
                {openForms.length > 0
                  ? <>{openForms.length} not finished: {openForms.map((f) => f.template_title).join(', ')}</>
                  : <>{formsToFill.length} you can fill: {formsToFill.map((f) => f.title).join(', ')}</>}
              </span>
              <Link className={openForms.length > 0 ? 'labhome__go' : 'labhome__go labhome__go--quiet'} href={openForms.length > 0 ? `/forms/fill/${openForms[0].id}${q}` : `/forms${q}`}>{openForms.length > 0 ? 'Finish it' : 'Fill one'}</Link>
            </li>
          )}
          {machines.length > 0 && (
            <li className={`labhome__row${checkedToday.size > 0 ? ' labhome__row--done' : ' labhome__row--todo'}`}>
              <span className="labhome__tick" aria-hidden>{checkedToday.size > 0 ? '✓' : '○'}</span>
              <span className="labhome__what">
                <b>Plant</b>
                {checkedToday.size > 0
                  ? <>You checked {checkedToday.size} machine{checkedToday.size === 1 ? '' : 's'} today{unchecked.length ? ` · ${unchecked.length} more on this job` : ''}</>
                  : <>{machines.length} machine{machines.length === 1 ? '' : 's'} on this job — check the one you operate before you use it</>}
              </span>
              <Link className={checkedToday.size > 0 ? 'labhome__go labhome__go--quiet' : 'labhome__go'} href={`/plant/check${q}`}>{checkedToday.size > 0 ? 'Check another' : 'Do the check'}</Link>
            </li>
          )}
          {addsPhotos && (
            <li className={`labhome__row${(photosToday ?? 0) > 0 ? ' labhome__row--done' : ''}`}>
              <span className="labhome__tick" aria-hidden>{(photosToday ?? 0) > 0 ? '✓' : '–'}</span>
              <span className="labhome__what">
                <b>Photos</b>
                {(photosToday ?? 0) > 0 ? <>You added {photosToday} photo{photosToday === 1 ? '' : 's'} to today’s diary</> : <>Take photos of today’s work for the diary</>}
              </span>
              <Link className={(photosToday ?? 0) > 0 ? 'labhome__go labhome__go--quiet' : 'labhome__go'} href={`/day-photos${q}`}>{(photosToday ?? 0) > 0 ? 'Add more' : 'Add photos'}</Link>
            </li>
          )}
        </ul>
      </section>

      <div className="labhome__btns">
        <Link className="labhome__btn" href={`/signin${q}`}>
          <span className="labhome__icon" aria-hidden>{open ? '⇤' : '⇥'}</span>
          <span>{open ? 'Sign out' : 'Sign in'}</span>
          <span className="labhome__hint">{open ? 'When you leave the site' : 'When you arrive at the site'}</span>
        </Link>
        <Link className="labhome__btn labhome__btn--warn" href={`/incidents/new${q}`}>
          <span className="labhome__icon" aria-hidden>⚠</span>
          <span>Report a hazard</span>
          <span className="labhome__hint">Something unsafe, a near miss, someone hurt</span>
        </Link>
      </div>
      <section className="labhome__emerg">
        <p className="label">In an emergency</p>
        <a className="emerg__call" href="tel:000">Call <strong>000</strong></a>
        {plan ? (
          <p className="labhome__muster">Muster at <strong>{plan.muster_point}</strong>{plan.nearest_hospital ? <><br /><span className="caption">Nearest hospital: {plan.nearest_hospital}</span></> : null}</p>
        ) : sitePlan ? (
          <p className="labhome__muster">
            The site&rsquo;s emergency plan is the head contractor&rsquo;s: {sitePlan.url ? <a href={sitePlan.url} target="_blank" rel="noopener"><strong>{sitePlan.title}{sitePlan.revision ? ` ${sitePlan.revision}` : ''}</strong></a> : <strong>{sitePlan.title}{sitePlan.revision ? ` ${sitePlan.revision}` : ''}</strong>}
            <br /><span className="caption">Muster point and who to call are in it. Ask your supervisor if you have not been shown.</span>
          </p>
        ) : (
          <p className="caption">No emergency plan recorded for this site yet — ask your supervisor where to muster.</p>
        )}
        <Link href={`/emergency${q}`}>The whole emergency plan</Link>
      </section>
      <p className="labhome__more"><Link href={`/swms/sign${q}`}>Sign on to a SWMS</Link> · <Link href={`/chemicals${q}`}>Chemicals on this site</Link> · <Link href={`/incidents${q}`}>Your hazard reports</Link> · <Link href="/my-details">My details and tickets</Link> · <Link href="/security">Change your password</Link></p>
    </main>
  );
}
