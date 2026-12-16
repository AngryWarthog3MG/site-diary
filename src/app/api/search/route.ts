import type { NextRequest } from 'next/server';
import { fail, isUuid, ok, requireApiUser } from '@/lib/api';
import { sees, type Screen } from '@/lib/roles';
import { readQuery, worthAsking } from '@/lib/search/query';
import { runSearch } from '@/lib/search/run';
import type { MemberRole } from '@/types/database';

export const dynamic = 'force-dynamic';

/**
 * GET /api/search?project=&q= — the records and files on a job the caller may already open (README R204). Their own
 * session throughout: RLS decides the rows, `sees` decides which screens' records are asked for at all. What was
 * typed is never stored and never logged.
 */
export async function GET(request: NextRequest) {
  const { supabase, user, response } = await requireApiUser();
  if (!user) return response;
  const project = request.nextUrl.searchParams.get('project');
  if (!isUuid(project)) return fail('bad_request', 'Which job?', 400);
  const q = readQuery(request.nextUrl.searchParams.get('q') ?? '');
  if (!worthAsking(q)) return ok({ groups: [], failed: [] });

  const { data, error } = await supabase.from('project_members').select('role, screens, finance, project:projects!inner(org_id, active)').eq('project_id', project).eq('user_id', user.id).maybeSingle();
  if (error) return fail('server_error', 'Could not check your role on this job. Try again.', 500);
  const job = (Array.isArray(data?.project) ? data?.project[0] : data?.project) as { org_id: string; active: boolean } | undefined;
  if (!data || !job?.active) return fail('forbidden', 'You are not on that job.', 403);
  const member = { role: data.role as MemberRole, screens: (data.screens as string[] | null) ?? null, finance: (data.finance as boolean | null) ?? null };

  const found = await runSearch(supabase, q, { projectId: project, orgId: job.org_id, role: member.role, opens: (s: Screen) => sees(member, s) });
  return ok(found);
}
