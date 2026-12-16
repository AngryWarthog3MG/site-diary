import { redirect } from 'next/navigation';
import { requireUser, resolveProject } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { jobFeatures } from '@/lib/features';
import { viewerFor } from '@/lib/nav';
import { pagesFor } from '@/lib/search/pages';
import { BrandMark } from '@/components/brand-mark';
import { How } from '@/components/how';
import { SearchScreen } from './search-screen';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Search · Kooboolong IMS' };

/**
 * Search (README R204): every role, no screen key — it opens nothing by itself. The pages are worked out here from the
 * person's own menu and matched on the phone as they type; files and records come from `/api/search`, under their login.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ project?: string; q?: string | string[] }> }) {
  const { memberships } = await requireUser();
  const { project, q } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) redirect('/');
  const activeJobs = memberships.filter((m) => m.project.active).length;
  const pages = pagesFor({ ...viewerFor(current, activeJobs), features: await jobFeatures(await createClient(), current.project_id) });

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Search</h1>
      <p className="page-subtitle">Find a page, a file or a record on this job.</p>
      <SearchScreen key={current.project_id} projectId={current.project_id} pages={pages} initial={typeof q === 'string' ? q : ''} />
      <How>
        It looks on this job and in the company’s own lists, and only where your login already opens. Another job’s
        records are found from that job: switch to it first. Words inside a document are found once the document has been
        read in, on Job documents. Photographs are not searched by what is in them, and health monitoring, messages and
        dollar figures are never searched.
      </How>
    </main>
  );
}
