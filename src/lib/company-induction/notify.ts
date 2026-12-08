import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { sendPush } from '@/lib/push/send';
import { siteUrl } from '@/lib/site-url';
import { LINK_DAYS, inductionToken, linkExpiry } from './link';

/**
 * Telling a person their induction is waiting (README R198): an email with one button, and a push to any phone
 * they have registered. Runs with the service role AFTER the assignment exists — written by `send_company_induction`
 * as the office, or by the database the moment a person is put on their first job — so it is handed user ids it
 * has already been shown belong to the company, and it only ever tells people whose induction is still waiting.
 *
 * Never fatal, and never the thing the induction depends on: someone held at the door is taken to it the next
 * time they open the app whether or not a note reached them. `notified_at` records that one did.
 */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** Resend takes two a second on the plan the app is on; a pause between sends keeps a whole company under it. */
const PAUSE_MS = 600;

async function sendInductionEmail(input: { email: string; name: string | null; company: string; userId: string; orgId: string }): Promise<boolean> {
  const key = process.env.SMTP_PASS?.trim();
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !secret) return false;
  const site = siteUrl();
  // The button signs them in (link.ts): a person just approved has no password to type at the login.
  const token = inductionToken({ userId: input.userId, orgId: input.orgId, expires: linkExpiry(Math.floor(Date.now() / 1000)) }, secret);
  const link = `${site}/auth/induction?t=${token}`;
  const send = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
      to: [input.email],
      subject: `Your induction — ${input.company}`,
      html:
        `<div style="font-family:Arial,sans-serif;max-width:560px;font-size:16px;line-height:1.5">` +
        `<p>${input.name ? `Hi ${esc(input.name)},` : 'Hi,'}</p>` +
        `<p>Your <b>${esc(input.company)}</b> induction is ready. It is a set of slides with a few questions after each section, done on your phone.</p>` +
        `<p><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#0e4f52;color:#fff;border-radius:6px;text-decoration:none;font-weight:600">Start the induction</a></p>` +
        `<p>You need every answer right to pass a section — if you miss one, look back through the slides and try again. You can stop and pick it up later; the sections you have passed are kept.</p>` +
        `<p>The button signs you in on the phone you open it on — there is no password to type. It works for ${LINK_DAYS} days, until you have passed. The rest of the app opens once you have.</p>` +
        `<p style="color:#666;font-size:14px">This link is yours alone — do not forward it. If it has run out, open ${esc(site.replace(/^https?:\/\//, ''))}, type this email address (${esc(input.email)}) and ask for a link by email.</p>` +
        `</div>`,
    }),
  }).catch(() => null);
  return Boolean(send && send.ok);
}

export interface NotifyResult { told: number; emailed: number; pushed: number }

/**
 * Tell these people. Only those whose induction is waiting are told; with `onlyNew`, only those never told before
 * (the path that runs when someone is added — it must not write to a person on every later job).
 */
export async function notifyInduction(admin: SupabaseClient, orgId: string, userIds: string[], opts: { onlyNew?: boolean } = {}): Promise<NotifyResult> {
  const out: NotifyResult = { told: 0, emailed: 0, pushed: 0 };
  try {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return out;
    let waiting = admin.from('company_induction_assignments').select('user_id').eq('org_id', orgId).eq('status', 'pending').in('user_id', ids);
    if (opts.onlyNew) waiting = waiting.is('notified_at', null);
    const [{ data: rows }, { data: live }, { data: org }] = await Promise.all([
      waiting,
      admin.from('company_inductions').select('id').eq('org_id', orgId).eq('status', 'issued').maybeSingle(),
      admin.from('organisations').select('name').eq('id', orgId).maybeSingle(),
    ]);
    const who = ((rows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);
    if (!live || who.length === 0) return out;
    const company = (org?.name as string | undefined) ?? 'the company';
    const [{ data: profiles }, { data: subs }] = await Promise.all([
      admin.from('profiles').select('id, email, full_name').in('id', who),
      admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', who),
    ]);
    const profileOf = new Map(((profiles ?? []) as Array<{ id: string; email: string | null; full_name: string | null }>).map((p) => [p.id, p]));
    for (const [i, userId] of who.entries()) {
      const p = profileOf.get(userId);
      let reached = false;
      if (p?.email) {
        if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
        if (await sendInductionEmail({ email: p.email, name: p.full_name, company, userId, orgId })) { out.emailed += 1; reached = true; }
      }
      for (const s of ((subs ?? []) as Array<{ id: string; user_id: string; endpoint: string; p256dh: string; auth: string }>).filter((x) => x.user_id === userId)) {
        const outcome = await sendPush(
          { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth },
          { title: 'Your induction is ready', body: `${company}: slides and a few questions. The app opens once you have passed.`, url: '/induction', tag: `induction-${orgId}` },
        ).catch(() => 'failed' as const);
        if (outcome === 'sent') { out.pushed += 1; reached = true; }
        if (outcome === 'gone') await admin.from('push_subscriptions').delete().eq('id', s.id);
      }
      if (reached) {
        out.told += 1;
        await admin.from('company_induction_assignments').update({ notified_at: new Date().toISOString() }).eq('org_id', orgId).eq('user_id', userId).eq('status', 'pending');
      }
    }
  } catch {
    // Best effort: the door takes them to it regardless.
  }
  return out;
}

/** The company a job belongs to — for the paths that add a person to a job and then tell them. */
export async function orgOfProject(admin: SupabaseClient, projectId: string): Promise<string | null> {
  const { data } = await admin.from('projects').select('org_id').eq('id', projectId).maybeSingle();
  return (data?.org_id as string | undefined) ?? null;
}
