import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays } from '@/lib/timesheets/model';
import { leftAt } from './register';
import { normaliseName } from './labour';
import { buildGateWeek, type DiaryDay, type GateFact, type GateWeek } from './report';

/**
 * The week at the gate for the Timesheets page (README R196), under the caller's RLS: every crew and subcontractor
 * sign-in on the given jobs, with how each was closed. "Signed out by the person" is judged the way the gate judges
 * it — the account that signed them out carries their name — after both names are read the way the timesheet reads
 * names, so a person is on one row here and there.
 */
export async function loadGateWeek(
  supabase: SupabaseClient,
  monday: string,
  options: { projects: ReadonlyArray<{ id: string; code: string }>; today: string; resolve: (name: string, projectId: string) => string; diaryDays: readonly DiaryDay[] },
): Promise<GateWeek> {
  const ids = options.projects.map((p) => p.id);
  if (ids.length === 0) return buildGateWeek([], [], options.today);
  const codeOf = new Map(options.projects.map((p) => [p.id, p.code]));
  const { data, error } = await supabase
    .from('site_signins')
    .select('project_id, signin_date, person_name, signed_in_on_device_at, signed_in_at, signed_out_at, signed_out_on_device_at, signed_out_stated_at, signed_out_by')
    .in('project_id', ids)
    .in('person_kind', ['crew', 'subcontractor'])
    .gte('signin_date', monday)
    .lte('signin_date', addDays(monday, 6));
  if (error) throw new Error(error.message);
  type R = { project_id: string; signin_date: string; person_name: string; signed_in_on_device_at: string | null; signed_in_at: string; signed_out_at: string | null; signed_out_on_device_at: string | null; signed_out_stated_at: string | null; signed_out_by: string | null };
  const rows = (data ?? []) as R[];
  const outBy = [...new Set(rows.map((r) => r.signed_out_by).filter((v): v is string => Boolean(v)))];
  const { data: profiles } = outBy.length ? await supabase.from('profiles').select('id, full_name, email').in('id', outBy) : { data: [] };
  const nameOf = new Map<string, string>();
  for (const p of (profiles ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>) {
    const name = (p.full_name ?? '').trim() || (p.email ?? '').trim();
    if (name) nameOf.set(p.id, name);
  }
  const facts: GateFact[] = rows.map((r) => {
    const person = options.resolve(r.person_name ?? '', r.project_id);
    const by = r.signed_out_by ? nameOf.get(r.signed_out_by) : undefined;
    return {
      projectId: r.project_id, projectCode: codeOf.get(r.project_id) ?? '', date: r.signin_date, personName: person,
      signedInAt: r.signed_in_on_device_at ?? r.signed_in_at,
      leftAt: leftAt(r),
      stated: Boolean(r.signed_out_at && r.signed_out_stated_at),
      outBySelf: !r.signed_out_at ? null : by == null ? null : normaliseName(options.resolve(by, r.project_id)) === normaliseName(person),
    };
  });
  const onJobs = new Set(ids);
  return buildGateWeek(facts, options.diaryDays.filter((d) => onJobs.has(d.projectId)), options.today);
}
