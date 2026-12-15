import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees } from '@/lib/roles';
import { Sections } from '@/components/sections';
import { BrandMark } from '@/components/brand-mark';
import { fmtDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { loadSafety } from '@/lib/safety/load';
import { VERDICT_LABEL, type Verdict } from '@/lib/subcontractors/model';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Safety dashboard · Kooboolong IMS' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One screen for the office: what is open, what is late, what is expiring, and the numbers a client asks for. */
export default async function SafetyPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'safety')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  const d = await loadSafety(supabase, current.project_id, current.project.org.id, perthToday());
  const q = `?project=${current.project_id}`;
  const tile = (label: string, value: string | number, tone?: 'bad' | 'ok', href?: string) => {
    const cls = `safety__tile${tone === 'bad' ? ' safety__tile--bad' : tone === 'ok' ? ' safety__tile--ok' : ''}`;
    const body = <><p className="label">{label}</p><p className="entries-summary__value mono">{value}</p></>;
    return href ? <Link className={cls} href={`${href}${q}`}>{body}</Link> : <div className={cls}>{body}</div>;
  };
  // An overdue risk control is already in the action register, so it is not added again.
  const late = d.actions.overdue + d.risks.reviewsOverdue + d.forms.overdue;
  const papers = d.tickets.expired.length + d.subcontractors.length + d.swms.length + d.documents.length;
  const maxMonth = Math.max(1, ...d.incidents.months.map((m) => m.total));
  return (
    <main className="sheet sheet--wide">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Safety dashboard</h1>
      <p className="page-subtitle">How the job is going on safety, read from the record today. Press a number to open what is behind it.</p>
      <div className="ls__bar"><a className="button button--quiet" href={`/api/safety/pdf?project=${current.project_id}`} target="_blank" rel="noopener">Monthly safety report (PDF)</a></div>

      <Sections
        label="Which part"
        tabs={[
          { key: 'today', label: 'Today', note: `${d.onSiteNow} on site` },
          { key: 'todo', label: 'To do', note: late > 0 ? `${late} overdue` : 'Nothing overdue', warn: late > 0 },
          { key: 'injuries', label: 'Injuries', note: 'Last 12 months' },
          { key: 'paperwork', label: 'Paperwork', note: papers > 0 ? `${papers} to chase` : 'Nothing to chase', warn: papers > 0 },
        ]}
      >
      <div>
      <div className="safety__tiles">
        {tile('On site now', d.onSiteNow, undefined, '/signin')}
        {tile('Prestart', d.prestartToday === 'done' ? 'Done' : d.prestartToday === 'open' ? 'Open' : 'None', d.prestartToday === 'done' ? 'ok' : d.prestartToday === 'none' ? 'bad' : undefined, '/prestart')}
        {tile('Permits live', d.permits.live, undefined, '/permits')}
        {tile('Permits past window', d.permits.expired, d.permits.expired > 0 ? 'bad' : undefined, '/permits')}
        {tile('Plant tagged out', d.taggedOut.length, undefined, '/plant')}
        {tile('Gate sign-ins, 7 days', d.signInsThisWeek, undefined, '/signin')}
      </div>
      {d.taggedOut.length > 0 && <p className="caption">Tagged out: {d.taggedOut.join(', ')}</p>}

      </div>
      <div>
      <div className="safety__tiles">
        {tile('Open', d.actions.open, undefined, '/actions')}
        {tile('Overdue', d.actions.overdue, d.actions.overdue > 0 ? 'bad' : 'ok', '/actions')}
        {tile('Reports open', d.incidents.open, undefined, '/incidents')}
        {tile('Inspections, 90 days', d.inspections.last90, undefined, '/inspections')}
        {tile('Hazards open', d.hazards.open, undefined, '/incidents')}
        {tile('Hazards uncontrolled', d.hazards.uncontrolled, d.hazards.uncontrolled > 0 ? 'bad' : 'ok', '/incidents')}
        {tile('Critical, uncontrolled', d.hazards.criticalUncontrolled, d.hazards.criticalUncontrolled > 0 ? 'bad' : 'ok', '/incidents')}
        {tile('Risks open', d.risks.open, undefined, '/risks')}
        {tile('Risks, no control in place', d.risks.uncontrolled, d.risks.uncontrolled > 0 ? 'bad' : 'ok', '/risks')}
        {tile('Risk controls overdue', d.risks.controlsOverdue, d.risks.controlsOverdue > 0 ? 'bad' : 'ok', '/risks')}
        {tile('Risk reviews overdue', d.risks.reviewsOverdue, d.risks.reviewsOverdue > 0 ? 'bad' : 'ok', '/risks')}
        {tile('Forms, 90 days', d.forms.completed90, undefined, '/forms')}
        {tile('Non-compliances open', d.forms.ncOpen, d.forms.ncOpen > 0 ? 'bad' : 'ok', '/forms/non-compliance')}
        {tile('Forms overdue', d.forms.overdue, d.forms.overdue > 0 ? 'bad' : 'ok', '/forms/calendar')}
      </div>
      {d.actions.list.length > 0 && (
        <table className="safety__table">
          <thead><tr><th>Due</th><th>Action</th><th>Owner</th><th>From</th></tr></thead>
          <tbody>
            {d.actions.list.map((a, i) => (
              <tr key={i} className={a.due_on && a.due_on < d.today ? 'safety__late' : ''}>
                <td className="mono">{a.due_on ? fmtDate(a.due_on) : '—'}</td>
                <td>{a.action}</td>
                <td>{a.owner ?? '—'}</td>
                <td><Link href={`${a.href}${q}`}>{a.ref}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {d.actions.open > d.actions.list.length && (
        <p className="caption">Showing the {d.actions.list.length} due soonest; {d.actions.open - d.actions.list.length} more open on the <Link href={`/actions${q}`}>Action register</Link>.</p>
      )}

      </div>
      <div>
      <div className="safety__tiles">
        {tile('Days since last injury (ever)', d.incidents.daysSinceInjury == null ? 'No injury recorded' : d.incidents.daysSinceInjury, d.incidents.daysSinceInjury == null ? 'ok' : undefined, '/incidents')}
        {tile('Medical treatment or worse', d.incidents.year.mti, d.incidents.year.mti > 0 ? 'bad' : 'ok', '/incidents')}
        {tile('First aid', d.incidents.year.fai, undefined, '/incidents')}
        {tile('Injuries, no treatment or not stated', d.incidents.year.untreated, undefined, '/incidents')}
        {tile('Near misses', d.incidents.year.nearMiss, undefined, '/incidents')}
        {tile('Hazards reported', d.incidents.year.hazards, undefined, '/incidents')}
        {tile('Notifiable', d.incidents.year.notifiable, d.incidents.year.notifiable > 0 ? 'bad' : undefined, '/incidents')}
        {tile('Hours worked (signed diaries)', d.incidents.year.hoursWorked.toLocaleString('en-AU'))}
        {tile('Injury rate / million hours', d.incidents.year.ratePerMillionHours == null ? '—' : d.incidents.year.ratePerMillionHours)}
      </div>
      <p className="caption">The rate is medical-treatment-or-worse injuries per million hours, hours being the labour on signed diaries. Lost-time days are not recorded yet, so this is not an LTIFR.</p>
      <div className="safety__months" aria-label="Reports by month">
        {d.incidents.months.map((m) => (
          <div key={m.month} className="safety__month">
            <div className="safety__bar" style={{ height: `${Math.round((m.total / maxMonth) * 100)}%` }} title={`${m.total} reports`} />
            <span className="mono caption">{m.total}</span>
            <span className="caption">{MONTHS[Number(m.month.slice(5, 7)) - 1]}</span>
          </div>
        ))}
      </div>

      </div>
      <div>
      <div className="item">
        <p className="label">Tickets</p>
        {d.tickets.expired.length === 0 && d.tickets.soon.length === 0 ? <p className="nil">Nothing expired or expiring within 30 days for this job&rsquo;s crew.</p> : (
          <>
            {d.tickets.expired.map((t, i) => <p key={`e${i}`} className="vr-missing">{t.person} — {t.label} expired {fmtDate(t.on)}</p>)}
            {d.tickets.soon.map((t, i) => <p key={`s${i}`}>{t.person} — {t.label} expires {fmtDate(t.on)}</p>)}
          </>
        )}
        <Link className="caption" href={`/training${q}`}>Training matrix</Link>
      </div>
      <div className="item">
        <p className="label">Subcontractors engaged here</p>
        {d.subcontractors.length === 0 ? <p className="nil">Everyone engaged is compliant, or nobody is engaged.</p> : d.subcontractors.map((s) => <p key={s.name} className="vr-missing">{s.name} — {VERDICT_LABEL[s.verdict as Verdict]}</p>)}
        <Link className="caption" href={`/subcontractors${q}`}>Subcontractors</Link>
      </div>
      <div className="item">
        <p className="label">SWMS in use, not yet signed by</p>
        {d.swms.length === 0 ? <p className="nil">Everyone on the crew list has signed every SWMS in use.</p> : d.swms.map((s) => <p key={s.title}>{s.title} v{s.version} — {s.unsigned.join(', ')}</p>)}
        <Link className="caption" href={`/swms${q}`}>SWMS &amp; JSA</Link>
      </div>
      <div className="item">
        <p className="label">Documents not yet read by</p>
        {d.documents.length === 0 ? <p className="nil">Everyone on the crew list has read every current document.</p> : d.documents.map((x) => <p key={x.title}>{x.title} v{x.version} — {x.unread.join(', ')}</p>)}
        <Link className="caption" href={`/procedures${q}`}>Policies &amp; procedures</Link>
      </div>
      </div>
      </Sections>
    </main>
  );
}
