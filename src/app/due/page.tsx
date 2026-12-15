import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { perthToday } from '@/lib/push/decide';
import { fmtDate } from '@/lib/pdf/dates';
import { loadObligations } from '@/lib/obligations/load';
import { STATUS_LABEL, type ObligationItem } from '@/lib/obligations/model';
import { AddSchedule } from './add-schedule';

export const dynamic = 'force-dynamic';
export const metadata = { title: "What's due · Kooboolong IMS" };

const SOURCE_LABEL: Record<ObligationItem['source'], string> = {
  scheduled: 'Schedule',
  sds: 'Chemicals',
  ticket: 'Tickets',
  incident: 'WorkSafe',
  emergency: 'Emergency plan',
  plant: 'Plant',
  assets: 'Assets',
  risks: 'Risk register',
  construction: 'Construction',
  quality: 'Quality',
  audits: 'Audits and reviews',
  asbestos: 'Asbestos',
  health: 'Health monitoring',
  environment: 'Environment',
  head_contractor: 'Head contractor',
  forms: 'Forms',
};

/**
 * Everything that falls due on this job, in the order it needs doing: audits,
 * reviews and drills on their schedules, safety data sheets coming up for
 * review, tickets about to lapse. The question a surveillance auditor asks of
 * every module, answered in one place: here is the schedule, and here is the
 * evidence each one happened on time.
 */
export default async function DuePage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships, userId } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'obligations')) redirect(`/?project=${current.project_id}`);

  const supabase = await createClient();
  const today = perthToday();
  const data = await loadObligations(supabase, current.project_id, current.project.org.id, today);
  const GROUP: Record<string, string> = { overdue: 'Overdue', due_soon: 'In the next 30 days', upcoming: 'Later' };
  const list: ListRow[] = ['overdue', 'due_soon', 'upcoming'].flatMap((st) => data.items.filter((i) => i.status === st)).map((item) => ({
    id: item.key, href: item.href ?? null, title: item.title,
    sub: [SOURCE_LABEL[item.source], item.basis],
    alert: item.lateCount ? `${item.lateCount} of ${item.completed} done late` : null,
    mark: { tone: item.status === 'overdue' ? 'bad' : item.status === 'due_soon' ? 'warn' : 'ok', label: item.dueOn ? (item.status === 'overdue' ? 'Was due' : 'Due') : null, text: item.dueOn ? fmtDate(item.dueOn) : STATUS_LABEL[item.status] },
    lists: ['all', item.status], group: GROUP[item.status],
  }));

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">What&rsquo;s due</h1>
      <p className="page-subtitle">Everything with a date on it, in the order it needs doing. Press one to open it.</p>
      <Listing
        rows={list}
        find="What, or which section"
        tabs={[
          { key: 'all', label: 'Everything', empty: 'Nothing scheduled and nothing coming due. Start with the internal audit and the emergency drill below — they are the two a certification auditor asks for first.' },
          { key: 'overdue', label: 'Overdue', warn: true, empty: 'Nothing is overdue.' },
          { key: 'due_soon', label: 'In 30 days', empty: 'Nothing is due in the next 30 days.' },
          { key: 'upcoming', label: 'Later', empty: 'Nothing later.' },
        ]}
      />

      {canAuthorEntries(current.role) && (
        <AddSchedule orgId={current.project.org.id} projectId={current.project_id} userId={userId} today={today} isAdmin={current.role === 'admin'} />
      )}
      <p className="caption" style={{ marginTop: '1.25rem' }}>
        Tickets appear once they are within 30 days of expiring. The company&rsquo;s own schedules show on every job.
      </p>
    </main>
  );
}
