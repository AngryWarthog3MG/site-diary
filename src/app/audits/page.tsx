import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { perthToday } from '@/lib/push/decide';
import { fmtDate } from '@/lib/pdf/dates';
import { NewAuditForm, NewReviewForm } from './audit-forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Audits and reviews · Kooboolong IMS' };

/**
 * Internal audits and management reviews: the reports, their findings, and the
 * actions carried forward until they are closed out. ISO 9001, 45001 and 14001
 * cl. 9.2 and 9.3; Main Roads WA Specification 201 cl. 201.12.03 and 201.13.
 * When each is due is What's due's job; this is the evidence each happened.
 */
export default async function AuditsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'audits')) redirect(`/?project=${current.project_id}`);

  const supabase = await createClient();
  const q = `?project=${current.project_id}`;
  const org = current.project.org.id;
  const scope = `project_id.eq.${current.project_id},project_id.is.null`;
  const [{ data: audits }, { data: reviews }, { data: schedules }] = await Promise.all([
    supabase.from('audits').select('id, project_id, audit_date, scope, auditor_name, status, issued_on, audit_findings(id, kind, done_at, action)').eq('org_id', org).or(scope).order('audit_date', { ascending: false }),
    supabase.from('management_reviews').select('id, project_id, held_on, attendees, status, issued_on, review_actions(id, done_at)').eq('org_id', org).or(scope).order('held_on', { ascending: false }),
    supabase.from('obligations').select('id, project_id, kind, title').eq('org_id', org).or(scope).eq('active', true).in('kind', ['internal_audit', 'management_review']),
  ]);
  const canWrite = canAuthorEntries(current.role);
  const isAdmin = current.role === 'admin';
  const sched = (schedules ?? []) as Array<{ id: string; project_id: string | null; kind: string; title: string }>;

  const auditRows = (audits ?? []) as Array<{ id: string; project_id: string | null; audit_date: string; scope: string; auditor_name: string; status: string; issued_on: string | null; audit_findings: Array<{ id: string; kind: string; done_at: string | null; action: string | null }> }>;
  const reviewRows = (reviews ?? []) as Array<{ id: string; project_id: string | null; held_on: string; attendees: string; status: string; issued_on: string | null; review_actions: Array<{ id: string; done_at: string | null }> }>;
  const state = (draft: boolean, open: number): ListRow['mark'] => draft ? { tone: 'warn', text: 'Draft' } : open > 0 ? { tone: 'warn', text: `${open} action${open === 1 ? '' : 's'} to do` } : { tone: 'ok', text: 'Done' };
  const list: ListRow[] = [
    ...auditRows.map((a): ListRow => {
      const open = a.audit_findings.filter((f) => f.action && !f.done_at).length;
      const n = a.audit_findings.length;
      return {
        id: a.id, href: `/audits/audit/${a.id}${q}`, title: a.scope,
        sub: [`${fmtDate(a.audit_date)} · ${a.auditor_name}${a.project_id ? '' : ' · whole company'}`, `${n} finding${n === 1 ? '' : 's'}`],
        mark: state(a.status === 'draft', open), lists: ['audits', ...(a.status === 'draft' || open ? ['todo'] : [])], group: 'Internal audits',
      };
    }),
    ...reviewRows.map((r): ListRow => {
      const open = r.review_actions.filter((x) => !x.done_at).length;
      const n = r.review_actions.length;
      return {
        id: r.id, href: `/audits/review/${r.id}${q}`, title: `Management review, ${fmtDate(r.held_on)}`,
        sub: [`${r.attendees}${r.project_id ? '' : ' · whole company'}`, `${n} action${n === 1 ? '' : 's'}`],
        mark: state(r.status === 'draft', open), lists: ['reviews', ...(r.status === 'draft' || open ? ['todo'] : [])], group: 'Management reviews',
      };
    }),
  ];

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Audits and reviews</h1>
      <p className="page-subtitle">What was checked, what was found, and what still has to be done about it.</p>
      <Listing
        rows={list}
        firstFilled
        find="Subject, person or date"
        tabs={[
          { key: 'audits', label: 'Internal audits', empty: 'No audits recorded.' },
          { key: 'reviews', label: 'Management reviews', empty: 'No reviews recorded.' },
          { key: 'todo', label: 'Still to finish', empty: 'Every one is issued and its actions are done.' },
        ]}
      />
      {canWrite && (
        <section className="ls__group ls__adds">
          <h2 className="label">Add one</h2>
          <NewAuditForm orgId={org} projectId={current.project_id} today={perthToday()} isAdmin={isAdmin} schedules={sched.filter((s) => s.kind === 'internal_audit')} />
          <NewReviewForm orgId={org} projectId={current.project_id} today={perthToday()} isAdmin={isAdmin} schedules={sched.filter((s) => s.kind === 'management_review')} />
        </section>
      )}
    </main>
  );
}
