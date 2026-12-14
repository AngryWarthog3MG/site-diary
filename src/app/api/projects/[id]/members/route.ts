import { fail, ok, readJson, requireApiUser, isUuid } from '@/lib/api';
import { createAdminClient } from '@/lib/supabase/admin';
import { siteUrl } from '@/lib/site-url';
import type { MemberRole } from '@/types/database';
import { ROLE_LABEL, SCREENS, canRunTalks, grantableScreens, type Screen } from '@/lib/roles';
import { sendWelcome } from '@/lib/members/welcome';
import { closeAccountIfOrphaned, reopenAccount } from '@/lib/members/account';
import { cleanName } from '@/lib/people/name';
import { notifyInduction, orgOfProject } from '@/lib/company-induction/notify';

const ROLES = new Set<MemberRole>(['supervisor', 'leading_hand', 'labourer', 'pm', 'admin']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function requireProjectAdmin(projectId: string) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return { response };

  const { data, error } = await supabase
    .from('project_members')
    .select('role, manages_people')
    .eq('project_id', projectId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (error) return { response: fail('server_error', error.message, 500) };
  // An admin, or a PM who manages people on this job (README R150) — the database holds that PM's limits.
  const isAdmin = data?.role === 'admin';
  if (!isAdmin && !(data?.role === 'pm' && data?.manages_people)) {
    return { response: fail('forbidden', 'Only a project admin, or a project manager who manages people, can manage members.', 403) };
  }

  return { supabase, user, isAdmin, response: null as null };
}

async function findUserIdByEmail(email: string): Promise<string | null> {
  // One indexed query, not a walk of the whole auth user list: every account
  // this app creates has a profiles row carrying its email.
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('profiles')
    .select('id')
    .ilike('email', email)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.id ?? null;
}

async function adminCount(projectId: string): Promise<number> {
  const admin = createAdminClient();
  const { count, error } = await admin
    .from('project_members')
    .select('*', { count: 'exact', head: true })
    .eq('project_id', projectId)
    .eq('role', 'admin');
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await context.params;
  if (!isUuid(projectId)) return fail('bad_request', 'Bad project id.', 400);

  const auth = await requireProjectAdmin(projectId);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const name = String(body?.name ?? '').replace(/\s+/g, ' ').trim() || null;
  const role = body?.role;
  // A password given with the add (README R147) goes on the account — new or already there — and is never sent.
  const password = typeof body?.password === 'string' ? String(body.password) : '';
  if (!EMAIL_RE.test(email)) return fail('bad_request', 'Enter a valid email address.', 400);
  if (typeof role !== 'string' || !ROLES.has(role as MemberRole)) {
    return fail('bad_request', 'Pick a role.', 400);
  }
  if (password && password.length < 8) return fail('bad_request', 'A password is at least 8 characters.', 400);

  // An email is enough (README R88, R102). No account yet: one is made, confirmed;
  // they sign in with the address, by the link the login screen sends them. A name given here goes on the sheets
  // from the first day (R70); it fills a blank, never overwrites the person's own.
  let userId: string | null;
  let made = false;
  try {
    userId = await findUserIdByEmail(email);
    const admin = createAdminClient();
    if (!userId) {
      const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, email_confirm: true, ...(password ? { password } : {}), user_metadata: name ? { full_name: name } : {} });
      if (cErr || !created.user) throw new Error(cErr?.message ?? 'Could not create the account.');
      userId = created.user.id;
      await admin.from('profiles').upsert({ id: userId, email, full_name: name });
      made = true;
    } else {
      if (name) await admin.from('profiles').update({ full_name: name }).eq('id', userId).is('full_name', null);
      if (password) { const { error: pErr } = await admin.auth.admin.updateUserById(userId, { password }); if (pErr) throw new Error(pErr.message); }
      // Removed from their last job earlier, the account was closed (README R115); adding them again reopens it.
      await reopenAccount(admin, userId, { projectId, changedBy: auth.user.id, newRole: role });
    }
  } catch (error) {
    return fail('server_error', error instanceof Error ? error.message : 'Could not look up that account.', 500);
  }

  // Adding is adding, never a disguised role change. An upsert here would let
  // "add member" silently rewrite an existing membership — including demoting
  // the last admin (or yourself), which is exactly what the PATCH and DELETE
  // guards exist to prevent. Role changes must go through PATCH.
  const { data: existing } = await auth.supabase
    .from('project_members')
    .select('role')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .maybeSingle();
  if (existing) {
    return fail(
      'bad_request',
      `${email} is already on this project as ${existing.role}. Change their role from the member list instead.`,
      409,
    );
  }

  const { error } = await auth.supabase
    .from('project_members')
    .insert({ project_id: projectId, user_id: userId, role: role as MemberRole });
  if (error) return fail('server_error', error.message, 500);

  // Tell them (README R102): where the app is and what to type. The membership stands
  // whether or not the note goes; the message says which happened.
  const [{ data: project }, { data: me }] = await Promise.all([
    auth.supabase.from('projects').select('name').eq('id', projectId).maybeSingle(),
    auth.supabase.from('profiles').select('full_name').eq('id', auth.user.id).maybeSingle(),
  ]);
  const sent = await sendWelcome({ email, name, role: role as MemberRole, projectName: project?.name ?? 'the job', addedBy: me?.full_name ?? null });
  // New to the company with an induction in force: the database has put it in front of them (README R198); tell
  // them once. Never fatal — the door takes them to it whether or not the note goes.
  try {
    const admin = createAdminClient();
    const orgId = await orgOfProject(admin, projectId);
    if (orgId) await notifyInduction(admin, orgId, [userId], { onlyNew: true });
  } catch { /* the membership stands */ }
  const who = name ?? email;
  const pw = password ? ' Their password is set — tell them in person; the note does not carry it.' : '';
  return ok({
    message: sent
      ? `${who} is on the job as ${ROLE_LABEL[role as MemberRole]}. A note went to ${email} saying where to sign in.${pw}`
      : `${who} is on the job as ${ROLE_LABEL[role as MemberRole]}. The note did not send — tell them: open ${siteUrl().replace(/^https?:\/\//, '')} and type ${email}.${pw}`,
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await context.params;
  if (!isUuid(projectId)) return fail('bad_request', 'Bad project id.', 400);

  const auth = await requireProjectAdmin(projectId);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const userId = body?.userId;
  const role = body?.role;
  if (!isUuid(userId)) return fail('bad_request', 'Bad user id.', 400);

  // The name printed on the sheets. An admin sets it for someone on THIS job — the
  // person can change their own at /name. Profiles only let a person write their own
  // row, so the write is the service role's, after the admin and membership checks.
  if (body && typeof body === 'object' && 'name' in body) {
    const result = cleanName((body as { name: unknown }).name);
    if (!result.ok) return fail('bad_request', result.message, 400);
    const { data: member, error: mErr } = await auth.supabase.from('project_members').select('user_id').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
    if (mErr) return fail('server_error', mErr.message, 500);
    if (!member) return fail('not_found', 'That person is not on this job.', 404);
    const admin = createAdminClient();
    const { error } = await admin.from('profiles').update({ full_name: result.name }).eq('id', userId);
    if (error) return fail('server_error', error.message, 500);
    await admin.auth.admin.updateUserById(userId, { user_metadata: { full_name: result.name } }).catch(() => undefined);
    return ok({ message: `Name set: ${result.name}. New sheets will print it.` });
  }

  // A password, set by the office (README R146): the crew sign in with it at the gate instead of waiting for a mail.
  // The person can change it under Security. Never sent anywhere by the app — the office hands it over in person.
  if (body && typeof body === 'object' && 'password' in body) {
    const password = String((body as { password: unknown }).password ?? '');
    if (password.length < 8) return fail('bad_request', 'A password is at least 8 characters.', 400);
    const { data: member, error: mErr } = await auth.supabase.from('project_members').select('user_id').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
    if (mErr) return fail('server_error', mErr.message, 500);
    if (!member) return fail('not_found', 'That person is not on this job.', 404);
    const { error } = await createAdminClient().auth.admin.updateUserById(userId, { password });
    if (error) return fail('server_error', error.message, 500);
    return ok({ message: 'Password set. Tell them in person — the app never sends it.' });
  }

  // Who manages people on this job (README R150): an admin marks a PM. The database refuses it from anyone else.
  if (body && typeof body === 'object' && 'managesPeople' in body) {
    if (!auth.isAdmin) return fail('forbidden', 'Only an admin says who manages people.', 403);
    const on = Boolean((body as { managesPeople: unknown }).managesPeople);
    const { data: member, error: mErr } = await auth.supabase.from('project_members').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
    if (mErr) return fail('server_error', mErr.message, 500);
    if (!member) return fail('not_found', 'That person is not on this job.', 404);
    if (member.role !== 'pm') return fail('bad_request', 'Only a project manager can be marked as managing people — an admin already does, and the site roles do not.', 400);
    const { error } = await auth.supabase.from('project_members').update({ manages_people: on }).eq('project_id', projectId).eq('user_id', userId);
    if (error) return fail('server_error', error.message, 500);
    return ok({ message: on ? 'They manage people on this job: adding, removing and titles — never the money.' : 'They no longer manage people on this job.' });
  }

  // Adding photographs to the day (README R199): a person who does not run the site — a labourer — switched on for
  // it on this job, by whoever manages people here. A role that runs the site adds them anyway; there is nothing to set.
  if (body && typeof body === 'object' && 'addsPhotos' in body) {
    const raw = (body as { addsPhotos: unknown }).addsPhotos;
    if (typeof raw !== 'boolean') return fail('bad_request', 'Adding photos is on or off.', 400);
    const { data: member, error: mErr } = await auth.supabase.from('project_members').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
    if (mErr) return fail('server_error', mErr.message, 500);
    if (!member) return fail('not_found', 'That person is not on this job.', 404);
    if (raw && canRunTalks(member.role as MemberRole)) return fail('bad_request', `A ${ROLE_LABEL[member.role as MemberRole].toLowerCase()} already adds photos to the diary.`, 400);
    const { data: changed, error } = await auth.supabase.from('project_members').update({ adds_photos: raw }).eq('project_id', projectId).eq('user_id', userId).select('user_id');
    if (error) return fail('server_error', error.message, 500);
    if (!changed || changed.length === 0) return fail('forbidden', 'That did not save — your access on this job does not include changing it.', 403);
    return ok({ message: raw ? 'They can add photos to the day’s diary on this job. They see only the photos they add.' : 'They no longer add photos on this job. The ones already added are kept.' });
  }

  // Money access (README R105): on, off, or null for the role's default. Only a supervisor's or a PM's can be set:
  // an admin always sees the money and a leading hand or labourer never does — the database holds the same rule.
  if (body && typeof body === 'object' && 'finance' in body) {
    if (!auth.isAdmin) return fail('forbidden', 'The money switch is an admin’s to set.', 403);
    const raw = (body as { finance: unknown }).finance;
    if (raw !== null && typeof raw !== 'boolean') return fail('bad_request', 'Money access is on, off, or null for the role default.', 400);
    const { data: member, error: mErr } = await auth.supabase.from('project_members').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
    if (mErr) return fail('server_error', mErr.message, 500);
    if (!member) return fail('not_found', 'That person is not on this job.', 404);
    if (member.role === 'admin') return fail('bad_request', 'An admin always sees the money.', 400);
    if (member.role !== 'pm' && member.role !== 'supervisor') return fail('bad_request', `A ${ROLE_LABEL[member.role as MemberRole].toLowerCase()} never sees the money.`, 400);
    const { error } = await auth.supabase.from('project_members').update({ finance: raw as boolean | null }).eq('project_id', projectId).eq('user_id', userId);
    if (error) return fail('server_error', error.message, 500);
    const effective = raw === null ? false : raw;
    return ok({ message: effective ? 'They can see the money on this job.' : 'The money on this job is hidden from them.', finance: raw });
  }

  // Access by tick box: exactly these screens, or null for the role's own list. Checked
  // against the list of screens there are and this role's ceiling, so a stray name can
  // never be stored. An admin may set their own — `sees` keeps Settings open for them.
  if (body && typeof body === 'object' && 'screens' in body) {
    const raw = (body as { screens: unknown }).screens;
    if (raw !== null && !(Array.isArray(raw) && raw.every((s: unknown) => typeof s === 'string'))) {
      return fail('bad_request', 'Screens must be a list of screen names, or null for the role default.', 400);
    }
    const { data: member, error: mErr } = await auth.supabase.from('project_members').select('role').eq('project_id', projectId).eq('user_id', userId).maybeSingle();
    if (mErr) return fail('server_error', mErr.message, 500);
    if (!member) return fail('not_found', 'That person is not on this job.', 404);
    const allowed = new Set<string>(grantableScreens(member.role as MemberRole));
    if (raw !== null) {
      const unknown = (raw as string[]).filter((s) => !SCREENS.includes(s as Screen));
      if (unknown.length > 0) return fail('bad_request', `Not a screen: ${unknown.join(', ')}.`, 400);
      const over = (raw as string[]).filter((s) => !allowed.has(s));
      if (over.length > 0) return fail('bad_request', `A ${member.role} cannot hold: ${over.join(', ')}.`, 400);
    }
    const screens = raw === null ? null : Array.from(new Set(raw as string[]));
    const { error } = await auth.supabase.from('project_members').update({ screens }).eq('project_id', projectId).eq('user_id', userId);
    if (error) return fail('server_error', error.message, 500);
    return ok({ message: screens === null ? 'Back to the role’s own access.' : `Access set: ${screens.length} screen${screens.length === 1 ? '' : 's'}.`, screens });
  }

  if (typeof role !== 'string' || !ROLES.has(role as MemberRole)) {
    return fail('bad_request', 'Role must be supervisor, pm, or admin.', 400);
  }
  if (userId === auth.user.id) {
    return fail('bad_request', 'Ask another admin to change your role.', 400);
  }

  try {
    const [currentAdmins, { data: member }] = await Promise.all([
      adminCount(projectId),
      auth.supabase
        .from('project_members')
        .select('role')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .maybeSingle(),
    ]);
    if (member?.role === 'admin' && role !== 'admin' && currentAdmins <= 1) {
      return fail('bad_request', 'A project needs at least one admin.', 400);
    }
  } catch (error) {
    return fail('server_error', error instanceof Error ? error.message : 'Could not check admins.', 500);
  }

  // The ticks were made against the old role; a new role starts from its own list, and its own money default.
  const { error } = await auth.supabase
    .from('project_members')
    .update({ role: role as MemberRole, screens: null, finance: null })
    .eq('project_id', projectId)
    .eq('user_id', userId);
  if (error) return fail('server_error', error.message, 500);

  return ok({ message: 'Member role updated.' });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: projectId } = await context.params;
  if (!isUuid(projectId)) return fail('bad_request', 'Bad project id.', 400);

  const auth = await requireProjectAdmin(projectId);
  if (auth.response) return auth.response;

  const body = await readJson(request);
  const userId = body?.userId;
  if (!isUuid(userId)) return fail('bad_request', 'Bad user id.', 400);
  if (userId === auth.user.id) {
    return fail('bad_request', 'Ask another admin to remove you from the project.', 400);
  }

  try {
    const [currentAdmins, { data: member }] = await Promise.all([
      adminCount(projectId),
      auth.supabase
        .from('project_members')
        .select('role')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .maybeSingle(),
    ]);
    if (member?.role === 'admin' && currentAdmins <= 1) {
      return fail('bad_request', 'A project needs at least one admin.', 400);
    }
  } catch (error) {
    return fail('server_error', error instanceof Error ? error.message : 'Could not check admins.', 500);
  }

  const { data: gone, error } = await auth.supabase
    .from('project_members')
    .delete()
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .select('role');
  if (error) return fail('server_error', error.message, 500);

  // No job left anywhere: the account is closed, the record kept (README R115).
  try {
    const closed = await closeAccountIfOrphaned(createAdminClient(), userId, {
      projectId, changedBy: auth.user.id, wasRole: (gone?.[0]?.role as string | undefined) ?? null,
    });
    if (closed.outcome === 'closed') return ok({ message: 'Member removed. That was their last job, so their account is closed — adding them to a job again reopens it.' });
  } catch (e) {
    return ok({ message: `Member removed, but their account could not be closed: ${e instanceof Error ? e.message : 'unknown'}. Remove them again to retry.` });
  }
  return ok({ message: 'Member removed.' });
}
