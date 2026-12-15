import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { fmtPerthDate } from '@/lib/pdf/dates';
import { OutboxStatus } from '@/components/outbox-status';
import { KIND_LABEL, type SwmsKind } from '@/lib/swms/model';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'SWMS & JSA · Kooboolong IMS' };

interface Row {
  id: string;
  kind: SwmsKind;
  title: string;
  version: number;
  status: 'draft' | 'active' | 'superseded' | 'archived';
  activated_at: string | null;
  updated_at: string;
  swms_signons: Array<{ id: string }>;
}

/** Every method statement on the job: in use first, then drafts, then the old ones. */
export default async function SwmsListPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) {
    return (
      <main className="sheet">
        <p className="notice gap">You are not on an active project.</p>
      </main>
    );
  }
  if (!sees(current, 'swms')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  const { data } = await supabase
    .from('swms')
    .select('id, kind, title, version, status, activated_at, updated_at, swms_signons(id)')
    .eq('project_id', current.project_id)
    .order('title')
    .order('version', { ascending: false });
  const rows = (data ?? []) as Row[];
  const canWrite = canAuthorEntries(current.role);
  const q = `?project=${current.project_id}`;

  const list: ListRow[] = rows.map((r) => ({
    id: r.id, href: `/swms/${r.id}`, title: r.title,
    sub: [`${KIND_LABEL[r.kind]} · version ${r.version}`, r.status === 'draft' ? `Last edited ${fmtPerthDate(r.updated_at)}` : `In use from ${fmtPerthDate(r.activated_at)}`, r.status === 'draft' ? null : `${r.swms_signons.length} signed on`],
    mark: r.status === 'active' ? { tone: 'ok', text: 'In use' } : r.status === 'draft' ? { tone: 'warn', text: 'Draft' } : { tone: 'none', text: r.status === 'superseded' ? 'Replaced' : 'Archived' },
    lists: [r.status === 'active' ? 'active' : r.status === 'draft' ? 'draft' : 'old'],
  }));

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">SWMS &amp; JSA</h1>
      <p className="page-subtitle">How each high-risk task is done safely. Write or file one, put it into use, and the crew sign on to it.</p>
      <OutboxStatus />
      {canWrite && (
        <div className="ls__bar">
          <Link className="button" href={`/swms/new${q}&kind=swms`}>New SWMS</Link>
          <Link className="button button--quiet" href={`/swms/new${q}&kind=jsa`}>New JSA</Link>
        </div>
      )}
      <Listing
        rows={list}
        firstFilled
        find="Task or name"
        tabs={[
          { key: 'active', label: 'In use', empty: 'Nothing in use yet.' },
          { key: 'draft', label: 'Drafts', empty: 'No drafts.' },
          { key: 'old', label: 'Old versions', empty: 'No old versions.' },
        ]}
      />
    </main>
  );
}
