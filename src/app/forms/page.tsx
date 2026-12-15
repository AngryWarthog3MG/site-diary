import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, guardScreen } from '@/lib/auth';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { OutboxStatus } from '@/components/outbox-status';
import { fmtPerthDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { loadTemplates, loadSubmissions, loadNonCompliances, namesFor, loadSchedules, fillHref } from '@/lib/forms/load';
import { fmtDate } from '@/lib/pdf/dates';
import { describeEvery } from '@/lib/forms/schedule';
import { summariseForms, CATEGORY_LABEL } from '@/lib/forms/model';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Forms & checklists · Kooboolong IMS' };

/**
 * Forms (README R180): the ones this person may fill, the ones they have open, and the job's completed-forms
 * register. The database decides which forms name them; this page draws what comes back.
 */
export default async function FormsPage({ searchParams }: { searchParams: Promise<{ project?: string; month?: string }> }) {
  const { memberships, userId } = await requireUser();
  const { project, month } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  guardScreen(current, 'forms');
  const supabase = await createClient();
  const today = perthToday();
  const q = `?project=${current.project_id}`;
  const [templates, subs, ncs, schedules] = await Promise.all([
    loadTemplates(supabase, current.project.org.id),
    loadSubmissions(supabase, current.project_id, { month: month ?? null }),
    loadNonCompliances(supabase, { projectId: current.project_id }),
    loadSchedules(supabase, current.project.org.id, current.project_id, today),
  ]);
  // Scheduled forms due within three days or gone by (README R181); the calendar holds the rest.
  const due = schedules.filter((sc) => sc.active && sc.template && (sc.state === 'overdue' || sc.state === 'due_soon'));
  const fillable = templates.filter((t) => t.status === 'issued');
  const nameOf = await namesFor(supabase, subs.map((s) => s.completed_by ?? s.started_by));
  const mine = subs.filter((s) => s.status === 'open' && s.started_by === userId);
  const completed = subs.filter((s) => s.status !== 'open');
  const sum = summariseForms(subs, ncs, today);
  const isOffice = current.role === 'pm' || current.role === 'admin';
  const labourer = current.role === 'labourer';

  const list: ListRow[] = [
    ...due.map((sc): ListRow => ({
      id: `due-${sc.id}`, href: fillHref(sc, current.project_id) ?? `/forms/calendar${q}`, title: sc.template!.title,
      sub: [[sc.about, sc.assignee].filter(Boolean).join(' · '), `${describeEvery(sc.every, sc.unit)} · ${sc.lastDoneOn ? `last done ${fmtDate(sc.lastDoneOn)}` : 'not done yet'}`],
      mark: { tone: sc.state === 'overdue' ? 'bad' : 'warn', label: sc.state === 'overdue' ? 'Overdue' : 'Due', text: fmtDate(sc.nextDue) }, lists: ['todo'], group: 'Due',
    })),
    ...mine.map((s): ListRow => ({
      id: s.id, href: `/forms/fill/${s.id}${q}`, title: s.template_title, sub: [s.subject_person, `Started ${fmtPerthDate(s.started_at)}`],
      mark: { tone: 'warn', text: 'Finish it' }, lists: ['todo'], group: 'You started',
    })),
    ...fillable.map((t): ListRow => ({
      id: `form-${t.id}`, href: `/forms/fill/new${q}&template=${t.id}`, title: t.title, sub: [CATEGORY_LABEL[t.category]], find: [t.code, t.basis].filter(Boolean).join(' '),
      mark: { tone: 'none', text: 'Start' }, lists: ['fill'],
    })),
    ...completed.map((s): ListRow => ({
      id: s.id, href: `/forms/${s.id}${q}`, title: s.template_title,
      sub: [`${fmtPerthDate(s.completed_at)} · ${nameOf.get(s.completed_by ?? s.started_by) ?? 'someone'}`, s.subject_person], find: s.template_code,
      mark: s.status === 'voided' ? { tone: 'none', text: 'Voided' } : { tone: s.outcome === 'fail' ? 'bad' : 'ok', text: `${s.outcome === 'fail' ? 'Fail' : 'Pass'}${s.score != null ? ` · ${s.score}%` : ''}` },
      lists: ['done'],
    })),
  ];

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Forms &amp; checklists</h1>
      <p className="page-subtitle">Pick one and fill it on the phone. It saves as you go, and counts once you complete it.</p>
      <OutboxStatus />
      <Listing
        rows={list}
        find="Form, person or date"
        tabs={[
          { key: 'fill', label: 'Fill a form', empty: 'No forms issued for you yet.' },
          { key: 'todo', label: 'Due or unfinished', warn: due.some((sc) => sc.state === 'overdue'), empty: 'Nothing due in the next three days and nothing half done.' },
          { key: 'done', label: labourer ? 'Your completed' : 'Completed', empty: month ? 'None that month.' : 'None yet.' },
        ]}
      />
      {!labourer && (
        <section className="ls__group ls__doors">
          <h2 className="label">More</h2>
          <div className="ls__types">
            <Link className="ls__type" href={`/forms/non-compliance${q}`}><b>Non-compliance register</b><span>{sum.ncOpen > 0 ? `${sum.ncOpen} open` : 'Nothing open'} — what failed on a form</span></Link>
            <Link className="ls__type" href={`/forms/calendar${q}`}><b>Forms calendar</b><span>What is due, and how often</span></Link>
            {isOffice && <Link className="ls__type" href={`/forms/design${q}`}><b>Form designer</b><span>Write and issue forms</span></Link>}
          </div>
          <form method="get" className="ls__bar">
            <input type="hidden" name="project" value={current.project_id} />
            <input type="hidden" name="show" value="done" />
            <label className="fieldcell fieldcell--narrow" style={{ margin: 0 }}><span className="label">Completed in</span><input className="field field--sm" type="month" name="month" defaultValue={month ?? ''} /></label>
            <button type="submit" className="button button--quiet" style={{ flex: '0 0 auto' }}>Show that month</button>
            {month && <Link className="linklike" href={`/forms${q}&show=done`}>All months</Link>}
          </form>
        </section>
      )}
    </main>
  );
}
