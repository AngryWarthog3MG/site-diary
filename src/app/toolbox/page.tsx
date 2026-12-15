import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, canRunTalks, guardScreen } from '@/lib/auth';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { fmtDate } from '@/lib/pdf/dates';
import { OutboxStatus } from '@/components/outbox-status';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Toolbox talks · Kooboolong IMS' };

/** The weekly safety talk register: newest first, open talks flagged. */
export default async function ToolboxPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  guardScreen(current, 'toolbox');
  if (!current) {
    return (
      <main className="sheet">
        <p className="notice gap">You are not on an active project.</p>
      </main>
    );
  }

  const supabase = await createClient();
  const { data: talks } = await supabase
    .from('toolbox_talks')
    .select('id, talk_date, topic, presenter_name, completed_at, toolbox_attendees(id)')
    .eq('project_id', current.project_id)
    .order('talk_date', { ascending: false })
    .limit(50);

  const canRun = canRunTalks(current.role);
  const list: ListRow[] = (talks ?? []).map((t) => {
    const n = ((t.toolbox_attendees ?? []) as unknown[]).length;
    return {
      id: t.id as string, href: `/toolbox/${t.id}`, title: t.topic as string,
      sub: [`${fmtDate(t.talk_date as string)} · ${t.presenter_name}`, n === 0 ? 'Nobody has signed on yet' : `${n} signed on`],
      mark: t.completed_at ? { tone: 'ok', text: 'Done' } : { tone: 'warn', text: 'Not finished' },
      lists: t.completed_at ? ['all'] : ['all', 'open'],
    };
  });

  return (
    <main className="sheet">
      <p className="label">
        <BrandMark size={18} /> {current.project.name}
      </p>
      <h1 className="page-title">Toolbox talks</h1>
      <p className="page-subtitle">One a week. Read it out, get everyone to sign on the phone, then finish it.</p>
      <OutboxStatus />
      {canRun && <div className="ls__bar"><Link className="button" href={`/toolbox/new?project=${current.project_id}`}>New toolbox talk</Link></div>}
      <Listing
        rows={list}
        find="Topic, person or date"
        tabs={[
          { key: 'all', label: 'All talks', empty: 'No talks yet. The first one takes about two minutes to set up.' },
          { key: 'open', label: 'Not finished', warn: true, empty: 'Every talk is finished.' },
        ]}
      />
    </main>
  );
}
