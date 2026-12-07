import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { sendPush } from '@/lib/push/send';
import { siteUrl } from '@/lib/site-url';
import type { TicketInput } from './model';

/**
 * The server's half of signing up and of keeping your own details (README R197): filing a ticket's photograph,
 * the note that confirms an email address, and telling the office something is waiting. Everything here runs
 * with the service role, so every function is handed a request it has ALREADY been shown the caller may touch —
 * by the sign-up's upload key, or by the session that owns the update.
 */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** JPEG, PNG or WebP by its first bytes — the name and the declared type are the sender's, the bytes are not. */
function imageKind(bytes: Buffer): { ext: 'jpg' | 'png' | 'webp'; contentType: string } | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ext: 'jpg', contentType: 'image/jpeg' };
  if (bytes.length > 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return { ext: 'png', contentType: 'image/png' };
  if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', contentType: 'image/webp' };
  return null;
}

export type PhotoResult = { ok: true; path: string } | { ok: false; reason: string; status: number };

/**
 * File one ticket's photograph: `crew-tickets/{org}/{ticket}.ext`, the path the ticket itself will carry once the
 * office accepts it, so the file is uploaded once and never copied. The row is named the moment the upload lands;
 * if naming it fails the file is ours to remove — nothing else references that exact path.
 */
export async function storeTicketPhoto(admin: SupabaseClient, ticket: { id: string; org_id: string; photo_path: string | null }, file: unknown): Promise<PhotoResult> {
  if (ticket.photo_path) return { ok: true, path: ticket.photo_path };
  if (!(file instanceof Blob) || file.size < 500 || file.size > 4_000_000) return { ok: false, reason: 'That photograph did not come through. Take it again.', status: 400 };
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = imageKind(bytes);
  if (!kind) return { ok: false, reason: 'That file is not a photograph.', status: 400 };
  const path = `${ticket.org_id}/${ticket.id}.${kind.ext}`;
  const { error: upErr } = await admin.storage.from('crew-tickets').upload(path, bytes, { contentType: kind.contentType, upsert: false });
  if (upErr) return { ok: false, reason: 'The photograph could not be saved. Try again.', status: 500 };
  const { data, error } = await admin.from('person_request_tickets').update({ photo_path: path }).eq('id', ticket.id).is('photo_path', null).select('id');
  if (error || !data?.length) {
    await admin.storage.from('crew-tickets').remove([path]).catch(() => undefined);
    return { ok: false, reason: 'The photograph could not be saved. Try again.', status: 500 };
  }
  return { ok: true, path };
}

/** The rows a list of tickets becomes on a request. */
export function ticketRows(requestId: string, orgId: string, tickets: TicketInput[]) {
  return tickets.map((t) => ({
    id: crypto.randomUUID(), request_id: requestId, org_id: orgId,
    ticket_type: t.type, ticket_no: t.number, issued_on: t.issuedOn, expires_on: t.expiresOn, notes: t.notes,
  }));
}

/** The note that proves the address is theirs: one link, opened on the phone the note arrived on. Never fatal. */
export async function sendConfirmEmail(input: { email: string; name: string; company: string; requestId: string; token: string }): Promise<boolean> {
  const key = process.env.SMTP_PASS?.trim();
  if (!key) return false;
  const link = `${siteUrl()}/signup/confirm?id=${input.requestId}&t=${input.token}`;
  const send = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Kooboolong IMS <${process.env.SMTP_SENDER ?? 'diary@kbsdailydiary.me'}>`,
      to: [input.email],
      subject: `Confirm your email — ${input.company}`,
      html:
        `<div style="font-family:Arial,sans-serif;max-width:560px;font-size:16px;line-height:1.5">` +
        `<p>Hi ${esc(input.name)},</p>` +
        `<p>Your details have reached <b>${esc(input.company)}</b>. Tap the button so we know this email address is yours:</p>` +
        `<p><a href="${esc(link)}" style="display:inline-block;padding:12px 20px;background:#0e4f52;color:#fff;border-radius:6px;text-decoration:none;font-weight:600">Confirm my email</a></p>` +
        `<p>Then there is nothing more to do. The office looks over what you sent, and once you are approved you get another email telling you how to sign in.</p>` +
        `<p style="color:#666;font-size:14px">If you did not fill in a sign-up form, ignore this — nothing happens without the office approving it.</p>` +
        `</div>`,
    }),
  }).catch(() => null);
  return Boolean(send && send.ok);
}

/**
 * Tell the office something is waiting: a push to each admin and project manager of the company who has a phone
 * registered. Best effort and never fatal — the Approvals page and the home nudge show it regardless.
 */
export async function notifyOffice(admin: SupabaseClient, orgId: string, message: { title: string; body: string; tag: string }): Promise<number> {
  try {
    const { data: members } = await admin
      .from('project_members')
      .select('user_id, role, project:projects!inner(org_id, active)')
      .in('role', ['admin', 'pm']);
    const ids = [...new Set(((members ?? []) as Array<{ user_id: string; project: { org_id: string; active: boolean } | Array<{ org_id: string; active: boolean }> }>)
      .filter((m) => { const p = Array.isArray(m.project) ? m.project[0] : m.project; return p?.org_id === orgId && p.active; })
      .map((m) => m.user_id))];
    if (ids.length === 0) return 0;
    const { data: subs } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').in('user_id', ids);
    let sent = 0;
    for (const s of subs ?? []) {
      const outcome = await sendPush(
        { endpoint: s.endpoint as string, p256dh: s.p256dh as string, auth: s.auth as string },
        { title: message.title, body: message.body, url: '/staff/approvals', tag: message.tag },
      );
      if (outcome === 'sent') sent += 1;
      if (outcome === 'gone') await admin.from('push_subscriptions').delete().eq('id', s.id);
    }
    return sent;
  } catch {
    return 0;
  }
}
