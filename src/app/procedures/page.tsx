import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, guardScreen } from '@/lib/auth';
import { canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { OutboxStatus } from '@/components/outbox-status';
import { fmtDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { DUE_LABEL, KIND_LABEL, audienceText, type ControlledKind } from '@/lib/documents-control/model';
import { loadDocumentsOverview } from '@/lib/documents-control/load';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Policies & procedures · Kooboolong IMS' };

/**
 * The company's documents (README R120): what is waiting on you first, then
 * the library. A manager sees who has signed each one and the doors to issue,
 * import and the compliance overview.
 */
export default async function ProceduresPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { userId, memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) redirect('/');
  guardScreen(current, 'procedures');
  const supabase = await createClient();
  const today = perthToday();
  const rows = await loadDocumentsOverview(supabase, current.project.org.id, userId, today);
  const canManage = canAuthorEntries(current.role);
  const q = `?project=${current.project_id}`;
  const list: ListRow[] = rows.map((r) => {
    const mine = r.mine && r.mine.status === 'pending' ? r.mine : null;
    const late = canManage && r.active && r.requires_acknowledgement ? r.summary.overdue : 0;
    return {
      id: r.id, href: `/procedures/${r.id}${q}`, title: r.title,
      sub: [
        [KIND_LABEL[r.kind as ControlledKind] ?? r.kind, r.doc_number, r.current ? `version ${r.current.version}` : 'no version issued'].filter(Boolean).join(' · '),
        canManage && r.current && r.requires_acknowledgement ? `${r.summary.signed} of ${r.summary.due} signed · ${audienceText(r.audience)}` : null,
        canManage && r.draft ? `Draft of version ${r.draft.version} waiting to be issued` : null,
      ],
      alert: mine ? `Read and sign by ${fmtDate(mine.due_on)}` : late ? `${late} ${late === 1 ? 'person is' : 'people are'} overdue to sign` : null,
      mark: !r.active ? { tone: 'none', text: 'Archived' }
        : mine ? { tone: mine.state === 'overdue' ? 'bad' : 'warn', text: mine.state === 'overdue' ? 'Overdue' : 'Sign it' }
          : late ? { tone: 'bad', text: 'Signatures overdue' }
            : !r.current ? { tone: 'warn', text: 'Not issued' }
              : r.mine ? { tone: r.mine.state === 'signed' ? 'ok' : 'none', text: DUE_LABEL[r.mine.state] } : { tone: 'none', text: 'Read it' },
      lists: [r.active ? 'library' : 'old', ...(mine ? ['mine'] : []), ...(late ? ['late'] : [])],
    };
  });

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.org.name}</p>
      <h1 className="page-title">Policies &amp; procedures</h1>
      <p className="page-subtitle">How the company does things. Press one to read it, then sign on your own phone that you have understood it.</p>
      <OutboxStatus />
      {canManage && (
        <div className="ls__bar">
          <Link className="button" href={`/procedures/new${q}`}>Issue a document</Link>
          <Link className="button button--quiet" href={`/procedures/compliance${q}`}>Who has signed</Link>
          <Link className="linklike" href={`/procedures/import${q}`}>Bring in PDFs</Link>
        </div>
      )}
      <Listing
        rows={list}
        firstFilled
        find="Title or number"
        tabs={[
          { key: 'mine', label: 'For you to sign', warn: true, empty: 'Nothing. You have signed everything asked of you.' },
          { key: 'library', label: 'All documents', empty: 'No documents issued yet.' },
          ...(canManage ? [{ key: 'late', label: 'Signatures overdue', warn: true, empty: 'Nobody is overdue.' }] : []),
          ...(rows.some((r) => !r.active) ? [{ key: 'old', label: 'Archived' }] : []),
        ]}
      />
    </main>
  );
}
