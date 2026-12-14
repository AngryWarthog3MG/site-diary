import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { canRunTalks } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { perthToday } from '@/lib/push/decide';
import { loadDayPhotos } from '@/lib/photos/load';
import { DayPhotosBlock } from '../entries/day-photos-block';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Add photos · Kooboolong IMS' };

/**
 * Adding photographs to today's diary, for someone who has no Daily Diary to add them from (README R199): a labourer
 * the office has switched on for it (`project_members.adds_photos`). It is the same block the leading hand has inside
 * the diary (R172) — the same rows, the same folder, the same offline queue — drawn on a page of its own because a
 * labourer has no door into the diary and is not given one.
 *
 * No screen key and no menu item: the labourer's home draws the door when the database says they may add, and the
 * database is asked again here — and again by the policies when a photograph is written. Someone who runs the site
 * adds theirs inside the diary, so they are sent there; anyone else goes home.
 */
export default async function DayPhotosPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) redirect('/');
  if (canRunTalks(current.role)) redirect(`/entries?project=${current.project_id}`);

  const supabase = await createClient();
  const { data: may, error } = await supabase.rpc('can_add_day_photos', { p_project: current.project_id });
  if (error || may !== true) redirect('/');

  const today = perthToday();
  // Under their own read rule: the photographs they added, nobody else's.
  const { photos, dayState } = await loadDayPhotos(supabase, current.project_id, today);

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Add photos</h1>
      <p className="caption">Photographs of today’s work on {current.project.name}. They go to the supervisor, who puts them in the day’s diary.</p>
      <DayPhotosBlock projectId={current.project_id} date={today} photos={photos} dayState={dayState} own />
      <p className="caption" style={{ marginTop: '1rem' }}><Link href="/">Home</Link></p>
    </main>
  );
}
