import { fail, ok, readJson, requireApiUser, isUuid } from '@/lib/api';
import { createAdminClient } from '@/lib/supabase/admin';
import { ROLE_LABEL } from '@/lib/roles';
import type { MemberRole } from '@/types/database';
import { closeAccountIfOrphaned, reopenAccount } from '@/lib/members/account';
import { addPerson, adminOn, findUserIdByName, putOnJobAsMember, setCrew } from '@/lib/members/add-person';

/**
 * The People page's writes (README R148): one person, added once with their login, their title and their jobs; a
 * job tick that puts them on the crew list AND on the job as a member; leaving, which takes them off every list and
 * closes the login. Nothing here is a copy — each step writes the record itself (staff, crew, project_members, the
 * account) under the rule that table already has: crew and staff under the caller's RLS (pm/admin keep them), a
 * membership only where the caller is an ADMIN of that job, money needing the caller's code (R105/R106).
 */
const ROLES = new Set<MemberRole>(['supervisor', 'leading_hand', 'labourer', 'pm', 'admin']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const first = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0];

/** Add a person — or give one already on the list a login — in one go. */
export async function POST(request: Request) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const body = await readJson(request);
  const orgId = body?.orgId;
  if (!isUuid(orgId)) return fail('bad_request', 'Bad company id.', 400);
  const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return fail('bad_request', 'Give the person’s name as it goes on the sheets.', 400);
  const staffRole = String(body?.role ?? '').replace(/\s+/g, ' ').trim() || null;
  const phone = String(body?.phone ?? '').trim() || null;
  const employer = String(body?.employer ?? '').trim() || null;
  const emergency = String(body?.emergencyContact ?? '').trim() || null;
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = typeof body?.password === 'string' ? String(body.password) : '';
  const title = String(body?.title ?? 'labourer') as MemberRole;
  const jobs: string[] = Array.isArray(body?.jobs) ? (body.jobs as unknown[]).filter((j): j is string => typeof j === 'string' && isUuid(j)) : [];
  if (email && !EMAIL_RE.test(email)) return fail('bad_request', 'Enter a valid email address.', 400);
  if (email && !ROLES.has(title)) return fail('bad_request', 'Pick a title.', 400);
  if (password && password.length < 8) return fail('bad_request', 'A password is at least 8 characters.', 400);
  if (password && !email) return fail('bad_request', 'A password goes with an email.', 400);

  const result = await addPerson(supabase, user, { orgId, name, staffRole, phone, employer, emergency, email, password, title, jobs });
  if (!result.ok) return fail(result.code, result.message, result.status);
  return ok({ staffId: result.staffId, message: result.message });
}

/** One job tick: the crew list and, where a login carries the name, the membership too. */
export async function PUT(request: Request) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const body = await readJson(request);
  const staffId = body?.staffId; const projectId = body?.projectId; const on = Boolean(body?.on);
  const title = String(body?.title ?? 'labourer') as MemberRole;
  if (!isUuid(staffId) || !isUuid(projectId)) return fail('bad_request', 'Bad ids.', 400);
  if (!ROLES.has(title)) return fail('bad_request', 'Pick a title.', 400);
  const { data: s } = await supabase.from('staff').select('id, org_id, name, role, active').eq('id', staffId).maybeSingle();
  if (!s) return fail('not_found', 'That person is not on the staff list.', 404);
  const { data: job } = await supabase.from('projects').select('id, code, org_id').eq('id', projectId).maybeSingle();
  if (!job || job.org_id !== s.org_id) return fail('bad_request', 'That job is not this company’s.', 400);
  if (on && !s.active) return fail('bad_request', `${s.name} is marked as no longer with the company — bring them back first.`, 400);

  try { await setCrew(supabase, projectId, s.name as string, (s.role as string | null) ?? null, on); } catch (e) { return fail('forbidden', first(e), 403); }

  const admin = createAdminClient();
  const userId = await findUserIdByName(admin, s.name as string);
  let loginNote = '';
  if (userId) {
    const admins = await adminOn(supabase, user.id, [projectId]);
    if (!admins.has(projectId)) loginNote = ` Their login was not changed on ${job.code} — only an admin of that job, or a project manager who manages people on it, does that.`;
    else if (on) {
      try {
        const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        const r = await putOnJobAsMember({ supabase, admin, projectId, userId, role: title, byUserId: user.id, aal2: level?.currentLevel === 'aal2' });
        if (r === 'added') { await reopenAccount(admin, userId, { projectId, changedBy: user.id, newRole: title }); loginNote = ` Their login is on ${job.code} as ${ROLE_LABEL[title]}.`; }
      } catch (e) { loginNote = ` Their login was not put on ${job.code}: ${first(e)}`; }
    } else {
      if (userId === user.id) loginNote = ' Your own login stays on the job.';
      else {
        const { data: gone, error } = await admin.from('project_members').delete().eq('project_id', projectId).eq('user_id', userId).select('role');
        if (error) loginNote = ` Their login was not taken off ${job.code}: ${first(error)}`;
        else if (gone?.length) {
          const closed = await closeAccountIfOrphaned(admin, userId, { projectId, changedBy: user.id, wasRole: (gone[0].role as string) ?? null }).catch(() => ({ outcome: 'left_open' as const }));
          loginNote = closed.outcome === 'closed' ? ' That was their last job, so their login is closed — ticking a job again reopens it.' : ` Their login is off ${job.code}.`;
        }
      }
    }
  }
  return ok({ message: on ? `${s.name} is on ${job.code}’s crew list.${loginNote}` : `${s.name} is off ${job.code}’s crew list. Days already recorded are unchanged.${loginNote}` });
}

/** Leaving the company: off every crew list (the staff trigger), off every job as a member, the login closed. */
export async function DELETE(request: Request) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const body = await readJson(request);
  const staffId = body?.staffId;
  if (!isUuid(staffId)) return fail('bad_request', 'Bad id.', 400);
  const { data: s } = await supabase.from('staff').select('id, org_id, name, active').eq('id', staffId).maybeSingle();
  if (!s) return fail('not_found', 'That person is not on the staff list.', 404);
  const { data: upd, error } = await supabase.from('staff').update({ active: false }).eq('id', staffId).select('id');
  if (error) return fail('server_error', error.message, 500);
  if (!upd?.length) return fail('forbidden', 'Your role does not keep the staff list.', 403);

  const admin = createAdminClient();
  const userId = await findUserIdByName(admin, s.name as string);
  if (!userId) return ok({ message: `${s.name} is marked as no longer with the company and is off every crew list. They had no login.` });
  if (userId === user.id) return ok({ message: `${s.name} is off every crew list. Your own login stays — ask another admin to close it.` });
  const { data: mems } = await admin.from('project_members').select('project_id, role, project:projects!inner(org_id, code)').eq('user_id', userId);
  const rows = ((mems ?? []) as Array<{ project_id: string; role: string; project: { org_id: string; code: string } | Array<{ org_id: string; code: string }> }>)
    .map((m) => ({ ...m, project: Array.isArray(m.project) ? m.project[0] : m.project })).filter((m) => m.project.org_id === s.org_id);
  const admins = await adminOn(supabase, user.id, rows.map((m) => m.project_id));
  const kept: string[] = []; let last: { projectId: string; role: string } | null = null;
  for (const m of rows) {
    if (!admins.has(m.project_id)) { kept.push(m.project.code); continue; }
    const { error: dErr } = await admin.from('project_members').delete().eq('project_id', m.project_id).eq('user_id', userId);
    if (dErr) kept.push(m.project.code); else last = { projectId: m.project_id, role: m.role };
  }
  let note = '';
  if (last) {
    const closed = await closeAccountIfOrphaned(admin, userId, { projectId: last.projectId, changedBy: user.id, wasRole: last.role }).catch(() => ({ outcome: 'left_open' as const }));
    note = closed.outcome === 'closed' ? ' Their login is closed.' : ` Their login stays open on ${kept.join(', ')}.`;
  }
  return ok({ message: `${s.name} is marked as no longer with the company and is off every crew list.${note}${kept.length && !last ? ` Their login on ${kept.join(', ')} was left — you are not an admin there.` : ''}` });
}
