import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { fmtDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { compliance, VERDICT_LABEL, DOC_LABEL, type DocFacts } from '@/lib/subcontractors/model';
import { AddSubcontractor } from './add-subcontractor';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Subcontractors · Kooboolong IMS' };

interface Row { id: string; name: string; trade: string | null; active: boolean; subcontractor_documents: DocFacts[]; project_subcontractors: Array<{ project_id: string }> }

export default async function SubcontractorsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { userId, memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'subcontractors')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  const { data } = await supabase
    .from('subcontractors')
    .select('id, name, trade, active, subcontractor_documents(kind, expires_on, active), project_subcontractors(project_id)')
    .eq('org_id', current.project.org.id)
    .order('name');
  const rows = (data ?? []) as Row[];
  const today = perthToday();
  const canManage = canAuthorEntries(current.role);
  const q = `?project=${current.project_id}`;
  const list: ListRow[] = rows.map((r) => {
    const c = compliance(r.subcontractor_documents ?? [], today);
    const here = r.active && r.project_subcontractors.some((p) => p.project_id === current.project_id);
    const bad = c.verdict === 'lapsed' || c.verdict === 'missing' || c.verdict === 'none_recorded';
    const detail = [...c.lapsed.map((k) => `${DOC_LABEL[k]} lapsed`), ...c.missing.map((k) => `${DOC_LABEL[k]} missing`), ...c.expiring.map((e) => `${DOC_LABEL[e.kind]} expires ${fmtDate(e.expires_on)}`)].join(' · ');
    return {
      id: r.id, href: `/subcontractors/${r.id}${q}`, title: r.name,
      sub: [[r.trade, here ? 'on this job' : 'not on this job'].filter(Boolean).join(' · ')],
      alert: r.active ? detail || null : null,
      mark: !r.active ? { tone: 'none', text: 'Retired' } : { tone: bad ? 'bad' : c.verdict === 'expiring' ? 'warn' : 'ok', text: VERDICT_LABEL[c.verdict] },
      lists: !r.active ? ['old'] : ['all', ...(here ? ['here'] : []), ...(c.verdict === 'compliant' ? [] : ['check'])],
    };
  });
  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.org.name}</p>
      <h1 className="page-title">Subcontractors</h1>
      <p className="page-subtitle">Each company once, with its insurances, SWMS and licences. The office is emailed before anything expires.</p>
      {canManage && <AddSubcontractor orgId={current.project.org.id} projectId={current.project_id} userId={userId} />}
      <Listing
        rows={list}
        firstFilled
        find="Company or trade"
        tabs={[
          { key: 'here', label: 'On this job', empty: 'None on this job yet. Open one and put it on.' },
          { key: 'check', label: 'Needs attention', warn: true, empty: 'Every company is up to date.' },
          { key: 'all', label: 'All companies', empty: 'None recorded yet.' },
          ...(rows.some((r) => !r.active) ? [{ key: 'old', label: 'Retired' }] : []),
        ]}
      />
    </main>
  );
}
