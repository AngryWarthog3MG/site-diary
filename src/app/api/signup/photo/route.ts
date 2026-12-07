import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/api';
import { storeTicketPhoto } from '@/lib/signup/server';

export const runtime = 'nodejs';

const bad = (message: string, status: number) => NextResponse.json({ error: { message } }, { status });
const GENERIC = 'That photograph could not be saved. The office can add it when they approve you.';

/**
 * One ticket's photograph, for a sign-up still waiting (README R197). The upload key the sign-up was answered
 * with is the only thing that opens this; every refusal reads the same, so the route says nothing about which
 * requests exist. A ticket takes one photograph, once.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return bad('Bad request.', 400);
  const id = form.get('id'); const key = form.get('key'); const ticketId = form.get('ticket');
  if (!isUuid(id) || !isUuid(ticketId) || typeof key !== 'string' || !/^[a-z2-9]{32}$/.test(key)) return bad(GENERIC, 400);

  const admin = createAdminClient();
  const [{ data: keys }, { data: req }, { data: ticket }] = await Promise.all([
    admin.from('person_request_keys').select('upload_key').eq('request_id', id).maybeSingle(),
    admin.from('person_requests').select('id, kind, status').eq('id', id).maybeSingle(),
    admin.from('person_request_tickets').select('id, org_id, request_id, photo_path').eq('id', ticketId).maybeSingle(),
  ]);
  const stored = Buffer.from(String(keys?.upload_key ?? ''));
  const given = Buffer.from(key);
  if (stored.length !== given.length || !timingSafeEqual(stored, given)) return bad(GENERIC, 400);
  if (!req || req.kind !== 'signup' || req.status !== 'pending' || !ticket || ticket.request_id !== id) return bad(GENERIC, 400);

  const result = await storeTicketPhoto(admin, { id: ticket.id as string, org_id: ticket.org_id as string, photo_path: (ticket.photo_path as string | null) ?? null }, form.get('file'));
  if (!result.ok) return bad(result.reason, result.status);
  return NextResponse.json({ ok: true });
}
