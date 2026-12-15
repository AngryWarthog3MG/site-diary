import { HomeFoot } from '@/components/home-foot';
import { Suspense } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, canRunTalks, guardScreen } from '@/lib/auth';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { fmtDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { OutboxStatus } from '@/components/outbox-status';
import { LocalPrestarts } from './local-prestarts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Prestarts · Kooboolong IMS' };

/** Every prestart on the job, newest first; the unfinished ones flagged. */
export default async function PrestartListPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; ready?: string; kept?: string }>;
}) {
  const { memberships } = await requireUser();
  const { project, ready, kept } = await searchParams;
  const current = resolveProject(memberships, project);
  guardScreen(current, 'prestart');
  if (!current) {
    return (
      <main className="sheet">
        <Suspense fallback={null}>
          <HomeFoot at="top" />
        </Suspense>
        <p className="notice gap">You are not on an active project.</p>
      </main>
    );
  }

  const supabase = await createClient();
  const { data: rows } = await supabase
    .from('prestarts')
    .select('id, prestart_date, supervisor_name, completed_at, prestart_attendees(id, fit_for_work)')
    .eq('project_id', current.project_id)
    .order('prestart_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(60);

  const canRun = canRunTalks(current.role);
  const today = perthToday();
  const list: ListRow[] = (rows ?? []).map((row) => {
    const attendees = (row.prestart_attendees ?? []) as Array<{ fit_for_work: boolean }>;
    const notFit = attendees.filter((a) => !a.fit_for_work).length;
    const date = row.prestart_date as string;
    const future = date > today;
    const ready = !row.completed_at && attendees.length === 0 && date >= today;
    return {
      id: row.id as string, href: `/prestart/${row.id}`, title: date === today ? `Today, ${fmtDate(date)}` : fmtDate(date),
      sub: [`Run by ${row.supervisor_name}`, attendees.length === 0 ? (future ? 'Prepared ahead' : 'Nobody has signed on yet') : `${attendees.length} signed on`],
      alert: notFit > 0 ? `${notFit} not fit for work` : undefined,
      mark: row.completed_at ? { tone: 'ok', text: 'Done' } : ready ? { tone: 'none', text: future ? `Ready for ${fmtDate(date).slice(0, 5)}` : 'Ready' } : { tone: 'warn', text: 'Not finished' },
      // One made ready for today or later is waiting, not left undone.
      lists: row.completed_at || ready ? ['all'] : ['all', 'open'],
    };
  });

  return (
    <main className="sheet">
      <Suspense fallback={null}>
        <HomeFoot at="top" />
      </Suspense>
      <p className="label">
        <BrandMark size={18} /> {current.project.name}
      </p>
      <h1 className="page-title">Prestarts</h1>
      <p className="page-subtitle">Every morning before work starts: what is on, what could hurt someone, and who is here. The crew sign on the phone.</p>
      {canRun && (
        <div className="ls__bar"><Link className="button" href={`/prestart/new?project=${current.project_id}`}>Start a prestart</Link></div>
      )}
      {kept && /^\d{4}-\d{2}-\d{2}$/.test(kept) && (
        <p className="notice" style={{ marginBottom: '0.75rem' }}>
          Kept on this phone for {fmtDate(kept)} — no signal. It sends on its own when you are back in range.
        </p>
      )}
      <OutboxStatus />
      <LocalPrestarts projectId={current.project_id} />

      {ready && /^\d{4}-\d{2}-\d{2}$/.test(ready) && (
        <p className="notice" style={{ marginBottom: '0.75rem' }}>
          Saved and ready for {fmtDate(ready)}. It will be waiting on Today that morning; open it, read it out, and hand the phone around.
        </p>
      )}

      <Listing
        rows={list}
        find="Date or name"
        tabs={[
          { key: 'all', label: 'All prestarts', empty: 'No prestarts yet. The first one takes a couple of minutes: what is on today, the hazards, the checks, then hand the phone around.' },
          { key: 'open', label: 'Not finished', warn: true, empty: 'Every prestart is finished.' },
        ]}
      />
    </main>
  );
}
