import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, canRunTalks } from '@/lib/auth';
import { sees, canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { OutboxStatus } from '@/components/outbox-status';
import { fmtDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { KIND_LABEL, readItems, findings, actionOverdue, type InspectionKind } from '@/lib/inspections/model';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Inspections · Kooboolong IMS' };

interface Row {
  id: string; template_name: string; kind: InspectionKind; inspection_date: string; area: string | null; inspector_name: string;
  items: unknown; completed_at: string | null;
  inspection_actions: Array<{ due_on: string | null; done_at: string | null }>;
}

export default async function InspectionsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'inspections')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  const { data } = await supabase
    .from('inspections')
    .select('id, template_name, kind, inspection_date, area, inspector_name, items, completed_at, inspection_actions(due_on, done_at)')
    .eq('project_id', current.project_id)
    .order('inspection_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(100);
  const rows = (data ?? []) as Row[];
  const today = perthToday();
  const q = `?project=${current.project_id}`;
  const list: ListRow[] = rows.map((r) => {
    const issues = findings(readItems(r.items)).length;
    const late = r.inspection_actions.filter((a) => actionOverdue(a, today)).length;
    const todo = r.inspection_actions.filter((a) => a.done_at == null).length;
    return {
      id: r.id, href: `/inspections/${r.id}`, title: r.template_name,
      sub: [`${fmtDate(r.inspection_date)} · ${r.inspector_name}${r.area ? ` · ${r.area}` : ''}`, r.completed_at ? (issues === 0 ? 'No issues found' : `${issues} issue${issues === 1 ? '' : 's'} found`) : null],
      alert: late > 0 ? `${late} action${late === 1 ? '' : 's'} overdue` : todo > 0 ? `${todo} action${todo === 1 ? '' : 's'} to do` : null,
      mark: !r.completed_at ? { tone: 'warn', text: 'Not signed' } : late > 0 ? { tone: 'bad', text: 'Overdue' } : todo > 0 ? { tone: 'warn', text: 'Actions to do' } : { tone: 'ok', text: 'Done' },
      lists: ['all', ...(todo > 0 || !r.completed_at ? ['todo'] : []), ...(late > 0 ? ['late'] : [])],
      find: KIND_LABEL[r.kind],
    };
  });

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Inspections</h1>
      <p className="page-subtitle">Walk the checklist on the phone, photograph anything wrong, and sign it. Anything wrong becomes an action.</p>
      <OutboxStatus />
      {canRunTalks(current.role) && (
        <div className="ls__bar">
          <Link className="button" href={`/inspections/new${q}`}>Start an inspection</Link>
          {canAuthorEntries(current.role) && <Link className="button button--quiet" href={`/inspections/templates${q}`}>Edit the checklists</Link>}
        </div>
      )}
      <Listing
        rows={list}
        find="Checklist, area or person"
        tabs={[
          { key: 'all', label: 'All', empty: 'No inspections yet.' },
          { key: 'todo', label: 'Still to do', empty: 'Every inspection is signed and its actions are done.' },
          { key: 'late', label: 'Overdue', warn: true, empty: 'Nothing is overdue.' },
        ]}
      />
    </main>
  );
}
