import { createAdminClient } from '@/lib/supabase/admin';
import { sendPush, PushConfigError } from '@/lib/push/send';
import { perthToday } from '@/lib/push/decide';
import { perthClock } from '@/lib/home/shift';
import { normaliseName } from './labour';
import { personNudgeDue, personNudge, digestDue, digestRows, gateDigest, type OpenSignIn } from './remind';

/**
 * The "still signed in" sweep (README R196), `?signout=1` on the ops check — 16:00, 17:00 and 18:00 on site.
 *
 * For every sign-in still open today on an active job: the person it names is told on their own phone, when an
 * account on the job carries that name and has reminders on. From 18:00 the people who run the gate on the job
 * (supervisor, leading hand; the office when none of them has reminders on) get the list once, to sign each out
 * with the time they left. The only thing written is the server's marks on the open row — nobody is signed out
 * here, and no time is ever filled in. Service role: the subscriptions and the names are other people's.
 */

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };
type Member = { project_id: string; user_id: string; role: string };

export async function signOutReminderSweep(now: Date = new Date()): Promise<Record<string, unknown>> {
  const admin = createAdminClient();
  const today = perthToday(now);
  const { data: openRows, error } = await admin
    .from('site_signins')
    .select('id, project_id, person_name, signin_date, signed_in_on_device_at, signout_reminders, signout_reminded_at, signout_digest_at')
    .eq('signin_date', today)
    .is('signed_out_at', null);
  if (error) return { error: error.message };
  const open = (openRows ?? []) as OpenSignIn[];
  if (open.length === 0) return { open: 0, told: 0, digests: 0 };

  const projectIds = [...new Set(open.map((r) => r.project_id))];
  const [{ data: projectRows }, { data: memberRows }] = await Promise.all([
    admin.from('projects').select('id, name, code, active').in('id', projectIds),
    admin.from('project_members').select('project_id, user_id, role').in('project_id', projectIds),
  ]);
  const projects = new Map(((projectRows ?? []) as Array<{ id: string; name: string; code: string; active: boolean }>).filter((p) => p.active).map((p) => [p.id, p]));
  const members = ((memberRows ?? []) as Member[]).filter((m) => projects.has(m.project_id));
  const userIds = [...new Set(members.map((m) => m.user_id))];
  if (userIds.length === 0) return { open: open.length, told: 0, digests: 0 };
  const [{ data: profileRows }, { data: subRows }] = await Promise.all([
    admin.from('profiles').select('id, full_name, email').in('id', userIds),
    admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', userIds),
  ]);
  const subsOf = new Map<string, Sub[]>();
  for (const s of (subRows ?? []) as Sub[]) subsOf.set(s.user_id, [...(subsOf.get(s.user_id) ?? []), s]);
  // "Their own row" is judged by name, as the gate judges it: the profile's name, or its email when unnamed.
  const nameOf = new Map<string, string>();
  for (const p of (profileRows ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>) {
    const name = (p.full_name ?? '').trim() || (p.email ?? '').trim();
    if (name) nameOf.set(p.id, normaliseName(name));
  }

  let configured = true;
  async function push(userId: string, message: { title: string; body: string }, url: string, tag: string): Promise<number> {
    let sent = 0;
    for (const s of subsOf.get(userId) ?? []) {
      if (!configured) return sent;
      try {
        const outcome = await sendPush({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, { ...message, url, tag });
        if (outcome === 'sent') sent += 1;
        if (outcome === 'gone') await admin.from('push_subscriptions').delete().eq('id', s.id);
      } catch (err) {
        if (err instanceof PushConfigError) configured = false;
      }
    }
    return sent;
  }

  let told = 0; let noPhone = 0; let digests = 0;
  const stamp = now.toISOString();
  for (const [projectId, project] of projects) {
    const rows = open.filter((r) => r.project_id === projectId);
    const onJob = members.filter((m) => m.project_id === projectId);
    const url = `/signin?project=${projectId}`;

    for (const row of rows) {
      if (!personNudgeDue(row, now, today)) continue;
      const key = normaliseName(row.person_name);
      const theirs = onJob.filter((m) => nameOf.get(m.user_id) === key);
      let sent = 0;
      for (const m of theirs) sent += await push(m.user_id, personNudge(row, project.name), url, `signout-${projectId}`);
      if (sent === 0) { noPhone += 1; continue; }
      told += 1;
      await admin.from('site_signins').update({ signout_reminders: row.signout_reminders + 1, signout_reminded_at: stamp }).eq('id', row.id).is('signed_out_at', null);
    }

    if (!digestDue(perthClock(now))) continue;
    const fresh = digestRows(rows, today);
    if (fresh.length === 0) continue;
    const gate = onJob.filter((m) => m.role === 'supervisor' || m.role === 'leading_hand');
    const office = onJob.filter((m) => m.role === 'admin' || m.role === 'pm');
    const listeners = gate.some((m) => (subsOf.get(m.user_id) ?? []).length > 0) ? gate : office;
    const message = gateDigest(rows.map((r) => r.person_name), project.code);
    let sent = 0;
    for (const m of listeners) sent += await push(m.user_id, message, url, `signout-list-${projectId}`);
    if (sent === 0) continue;
    digests += 1;
    await admin.from('site_signins').update({ signout_digest_at: stamp }).in('id', fresh.map((r) => r.id)).is('signed_out_at', null);
  }
  return { open: open.length, told, noPhone, digests, ...(configured ? {} : { error: 'VAPID keys are not configured.' }) };
}
