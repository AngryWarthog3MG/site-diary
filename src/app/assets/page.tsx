import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, guardScreen, canRunTalks } from '@/lib/auth';
import { BrandMark } from '@/components/brand-mark';
import { perthToday } from '@/lib/push/decide';
import { loadAssetRegister, loadMachineFacts } from '@/lib/assets/load';
import { AssetsScreen } from './assets-screen';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Assets & equipment · Kooboolong IMS' };

/**
 * Assets and equipment (README R186, R202): everything the company owns or hires — the machines on
 * the plant register and all the rest — what needs a check, and who has it.
 * Company-wide, read under the caller's RLS; the labourer has no door here.
 */
export default async function AssetsPage({ searchParams }: { searchParams: Promise<{ project?: string; q?: string; class?: string }> }) {
  const { memberships } = await requireUser();
  const { project, q, class: cls } = await searchParams;
  const current = resolveProject(memberships, project);
  guardScreen(current, 'assets');
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;

  const supabase = await createClient();
  const org = current.project.org;
  const today = perthToday();
  const [data, machines, { data: links }] = await Promise.all([
    loadAssetRegister(supabase, org.id, today),
    loadMachineFacts(supabase, org.id),
    supabase.from('project_plant').select('plant_id').eq('project_id', current.project_id).eq('active', true),
  ]);
  const onJobPlant = new Set((links ?? []).map((l) => l.plant_id as string));
  const onJob = data.verdicts.filter((v) => (v.asset.plant_id && onJobPlant.has(v.asset.plant_id)) || v.custody?.project_code === current.project.code).map((v) => v.asset.id);

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {org.name}</p>
      <h1 className="page-title">Assets &amp; equipment</h1>
      <p className="page-subtitle">
        Everything the company owns or hires: where it is, who has it, and what needs checking. Press one to open it.
      </p>
      <AssetsScreen
        orgId={org.id}
        projectId={current.project_id}
        jobCode={current.project.code}
        today={today}
        verdicts={data.verdicts}
        machines={machines}
        onJob={onJob}
        canManage={canRunTalks(current.role)}
        initialQuery={q ?? ''}
        initialClass={cls ?? ''}
      />
    </main>
  );
}
