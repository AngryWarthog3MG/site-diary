import { fail, ok, isUuid, requireApiUser } from '@/lib/api';
import { createAdminClient } from '@/lib/supabase/admin';
import { storeTicketPhoto } from '@/lib/signup/server';

export const runtime = 'nodejs';

/**
 * One ticket's photograph on the caller's own waiting request (README R197). The request and the ticket are read
 * under the caller's RLS first — only their own are there to be found — and only then is the file handed to the
 * service role, which is the one thing allowed to name a photograph on a request.
 */
export async function POST(request: Request) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const form = await request.formData().catch(() => null);
  if (!form) return fail('bad_request', 'Bad request.', 400);
  const id = form.get('id'); const ticketId = form.get('ticket');
  if (!isUuid(id) || !isUuid(ticketId)) return fail('bad_request', 'Bad ids.', 400);
  const [{ data: req }, { data: ticket }] = await Promise.all([
    supabase.from('person_requests').select('id, kind, status, user_id').eq('id', id).maybeSingle(),
    supabase.from('person_request_tickets').select('id, org_id, request_id, photo_path').eq('id', ticketId).maybeSingle(),
  ]);
  if (!req || req.user_id !== user.id || req.kind !== 'update' || req.status !== 'pending' || !ticket || ticket.request_id !== id) {
    return fail('not_found', 'That request is not waiting any more.', 404);
  }
  const result = await storeTicketPhoto(createAdminClient(), { id: ticket.id as string, org_id: ticket.org_id as string, photo_path: (ticket.photo_path as string | null) ?? null }, form.get('file'));
  if (!result.ok) return fail(result.status === 400 ? 'bad_request' : 'server_error', result.reason, result.status);
  return ok({ ok: true });
}
