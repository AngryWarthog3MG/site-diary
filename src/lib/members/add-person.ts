import { createAdminClient } from '@/lib/supabase/admin';
import { ROLE_LABEL } from '@/lib/roles';
import type { MemberRole } from '@/types/database';
import { sendWelcome } from '@/lib/members/welcome';
import { notifyInduction } from '@/lib/company-induction/notify';
import { reopenAccount } from '@/lib/members/account';
import { normaliseName } from '@/lib/crew/tickets';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Adding a person, once (README R148, R197): the staff row, the crew rows, and — where an email is given — the
 * account, a membership per job and the welcome note. The People page's Add person and the approval of a sign-up
 * both come through here, so there is one rule for who may put whom on which job and one way an account is made.
 * Nothing is a copy: each step writes the record itself under the rule that table already has — crew and staff
 * under the caller's RLS, a membership only where the caller manages people on that job, money needing the caller's
 * code (R105/R106). Never fatal halfway: a login that does not go through is said, and the staff row stands.
 */
const first = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0];

/** The jobs where the caller manages people (README R150): an admin, or a PM marked as managing people. */
export async function adminOn(supabase: SupabaseClient, userId: string, projectIds: string[]): Promise<Set<string>> {
  if (projectIds.length === 0) return new Set();
  const { data } = await supabase.from('project_members').select('project_id, role, manages_people').in('project_id', projectIds).eq('user_id', userId);
  return new Set(((data ?? []) as Array<{ project_id: string; role: string; manages_people: boolean }>).filter((m) => m.role === 'admin' || (m.role === 'pm' && m.manages_people)).map((m) => m.project_id));
}

export async function findUserIdByEmail(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data } = await admin.from('profiles').select('id').ilike('email', email).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** The account that carries this name on the sheets, if one does. */
export async function findUserIdByName(admin: SupabaseClient, name: string): Promise<string | null> {
  const { data } = await admin.from('profiles').select('id, full_name').not('full_name', 'is', null);
  const key = normaliseName(name);
  const hit = ((data ?? []) as Array<{ id: string; full_name: string }>).find((p) => normaliseName(p.full_name) === key);
  return hit?.id ?? null;
}

/** A membership on this job, if absent; the money rule as the bulk add applies it (R106). */
export async function putOnJobAsMember(args: { supabase: SupabaseClient; admin: SupabaseClient; projectId: string; userId: string; role: MemberRole; byUserId: string; aal2: boolean }): Promise<'added' | 'already'> {
  const { admin, projectId, userId, role, aal2 } = args;
  const { data: existing } = await admin.from('project_members').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
  if (existing) return 'already';
  if ((role === 'pm' || role === 'admin') && !aal2) throw new Error('Making someone a PM or admin needs your two-factor code. Enter it under Security, then try again.');
  const { error } = await admin.from('project_members').insert({ project_id: projectId, user_id: userId, role });
  if (error) throw new Error(error.message);
  return 'added';
}

/** The crew row: add one, show a hidden one, or hide the live one — under the caller's own RLS. */
export async function setCrew(supabase: SupabaseClient, projectId: string, name: string, role: string | null, on: boolean): Promise<void> {
  const { data: rows, error } = await supabase.from('crew').select('id, name, active').eq('project_id', projectId);
  if (error) throw new Error(error.message);
  const key = normaliseName(name);
  const mine = ((rows ?? []) as Array<{ id: string; name: string; active: boolean }>).find((c) => normaliseName(c.name) === key) ?? null;
  if (on) {
    if (mine?.active) return;
    if (mine) {
      const { data, error: e } = await supabase.from('crew').update({ active: true }).eq('id', mine.id).select('id');
      if (e) throw new Error(e.message);
      if (!data?.length) throw new Error('Your role on that job does not keep its crew list.');
      return;
    }
    const { error: e } = await supabase.from('crew').insert({ project_id: projectId, name, role, sort_order: (rows?.length ?? 0) + 1 });
    if (e) throw new Error(/row-level security/i.test(e.message) ? 'Your role on that job does not keep its crew list.' : e.message);
    return;
  }
  if (!mine || !mine.active) return;
  const { data, error: e } = await supabase.from('crew').update({ active: false }).eq('id', mine.id).select('id');
  if (e) throw new Error(e.message);
  if (!data?.length) throw new Error('Your role on that job does not keep its crew list.');
}

export interface AddPersonInput {
  orgId: string;
  name: string;
  staffRole: string | null;
  phone: string | null;
  employer: string | null;
  emergency: string | null;
  /** Empty = no login asked for. */
  email: string;
  password: string;
  title: MemberRole;
  jobs: string[];
}

export type AddPersonResult =
  | { ok: true; staffId: string; staffExisted: boolean; userId: string | null; loginOk: boolean; message: string }
  | { ok: false; code: 'bad_request' | 'forbidden' | 'server_error'; message: string; status: number };

/** Add a person — or give one already on the list a login — in one go. The caller has checked the input's shape. */
export async function addPerson(supabase: SupabaseClient, user: { id: string }, input: AddPersonInput): Promise<AddPersonResult> {
  const { orgId, name, staffRole, phone, employer, emergency, email, password, title, jobs } = input;
  // Jobs must be the company's.
  const { data: jobRows } = jobs.length ? await supabase.from('projects').select('id, code, name, org_id').in('id', jobs) : { data: [] };
  const okJobs = ((jobRows ?? []) as Array<{ id: string; code: string; name: string; org_id: string }>).filter((j) => j.org_id === orgId);
  if (okJobs.length !== jobs.length) return { ok: false, code: 'bad_request', message: 'One of those jobs is not this company’s.', status: 400 };
  const admin = createAdminClient();
  const admins = email ? await adminOn(supabase, user.id, jobs) : new Set<string>();
  if (email && jobs.some((j) => !admins.has(j))) return { ok: false, code: 'forbidden', message: 'Only an admin of a job, or a project manager who manages people on it, puts someone on it with a login. Tick only the jobs you manage, or add them without an email.', status: 403 };

  // 1. The staff row — the person. Already there by name: reused, blanks filled.
  let staffId: string;
  const { data: had } = await supabase.from('staff').select('id, name, role, phone, employer, emergency_contact, active').eq('org_id', orgId);
  const same = ((had ?? []) as Array<{ id: string; name: string; active: boolean; role: string | null; phone: string | null; employer: string | null; emergency_contact: string | null }>).find((s) => normaliseName(s.name) === normaliseName(name)) ?? null;
  if (same) {
    staffId = same.id;
    const patch: Record<string, unknown> = {};
    if (!same.role && staffRole) patch.role = staffRole;
    if (!same.phone && phone) patch.phone = phone;
    if (!same.employer && employer) patch.employer = employer;
    if (!same.emergency_contact && emergency) patch.emergency_contact = emergency;
    if (!same.active) patch.active = true;
    if (Object.keys(patch).length) { const { error } = await supabase.from('staff').update(patch).eq('id', staffId); if (error) return { ok: false, code: 'server_error', message: error.message, status: 500 }; }
  } else {
    const { data: made, error } = await supabase.from('staff').insert({ org_id: orgId, name, role: staffRole, phone, employer, emergency_contact: emergency }).select('id').single();
    if (error) { const rls = /row-level security/i.test(error.message); return { ok: false, code: rls ? 'forbidden' : 'server_error', message: rls ? 'Your role does not keep the staff list.' : error.message, status: rls ? 403 : 500 }; }
    staffId = made.id as string;
  }

  // 2. The crew rows — what the diary, the prestart and the gate offer.
  const crewFailed: string[] = [];
  for (const j of okJobs) { try { await setCrew(supabase, j.id, name, staffRole, true); } catch (e) { crewFailed.push(`${j.code} (${first(e)})`); } }

  // 3. The login — account, password, a membership per job, one welcome.
  let loginNote = '';
  let loginOk = true;
  let userId: string | null = null;
  if (email) {
    try {
      userId = await findUserIdByEmail(admin, email);
      let madeAccount = false;
      if (!userId) {
        const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, email_confirm: true, ...(password ? { password } : {}), user_metadata: { full_name: name } });
        if (cErr || !created.user) throw new Error(cErr?.message ?? 'Could not create the account.');
        userId = created.user.id as string;
        await admin.from('profiles').upsert({ id: userId, email, full_name: name });
        madeAccount = true;
      } else {
        await admin.from('profiles').update({ full_name: name }).eq('id', userId).is('full_name', null);
        if (password) { const { error: pErr } = await admin.auth.admin.updateUserById(userId, { password }); if (pErr) throw new Error(pErr.message); }
        if (okJobs.length) await reopenAccount(admin, userId, { projectId: okJobs[0].id, changedBy: user.id, newRole: title });
      }
      const { data: level } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      const aal2 = level?.currentLevel === 'aal2';
      const joined: string[] = [];
      for (const j of okJobs) {
        const r = await putOnJobAsMember({ supabase, admin, projectId: j.id, userId, role: title, byUserId: user.id, aal2 });
        if (r === 'added') joined.push(j.code);
      }
      if (madeAccount || joined.length) {
        const { data: me } = await supabase.from('profiles').select('full_name').eq('id', user.id).maybeSingle();
        const sent = await sendWelcome({ email, name, role: title, projectName: okJobs.map((j) => j.name).join(', ') || 'the company', addedBy: (me?.full_name as string | null) ?? null });
        // New to the company with an induction in force: the database has already put it in front of them (the
        // first-job trigger, README R198). Tell them, once — only someone never told before is written to.
        const induction = joined.length ? await notifyInduction(admin, orgId, [userId], { onlyNew: true }) : { told: 0 };
        loginNote = ` Login ${madeAccount ? 'made' : 'kept'} as ${ROLE_LABEL[title]}${joined.length ? ` on ${joined.join(', ')}` : ''}${password ? '; password set — tell them in person' : ''}.${sent ? ` A note went to ${email}.` : ' The welcome note did not send.'}${induction.told ? ' The induction link went with it.' : ''}`;
      } else {
        loginNote = ` Login already on ${okJobs.map((j) => j.code).join(', ')}.${password ? ' Password set — tell them in person.' : ''}`;
      }
    } catch (e) {
      loginOk = false;
      loginNote = ` The login did not go through: ${first(e)}`;
    }
  }
  const on = okJobs.filter((j) => !crewFailed.some((f) => f.startsWith(j.code))).map((j) => j.code);
  return {
    ok: true, staffId, staffExisted: Boolean(same), userId, loginOk,
    message: `${name} ${same ? 'updated' : 'added'}${on.length ? ` and put on ${on.join(', ')}` : ''}.${crewFailed.length ? ` Not put on ${crewFailed.join('; ')}.` : ''}${loginNote}`,
  };
}

