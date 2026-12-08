import { after } from 'next/server';
import { fail, isUuid, ok, readJson, requireApiUser } from '@/lib/api';
import { createAdminClient } from '@/lib/supabase/admin';
import { notifyInduction } from '@/lib/company-induction/notify';

export const dynamic = 'force-dynamic';

/**
 * Send the company induction (README R198): to one person, or to everyone with a login who has not been sent it.
 *
 * `send_company_induction` runs as the caller, so the database decides who may send (the office) and to whom (a
 * login on the company's jobs); this route only exists because the email and the push need the server. With
 * `again`, nothing new is assigned — a person whose induction is already waiting is told once more.
 *
 * The notes go out after the answer (`after()`), one at a time: a whole company is thirty emails, and the office
 * must not sit watching a spinner for them. The list shows who was told the next time it is opened.
 */
export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const body = await readJson(request);
  const orgId = body?.orgId;
  const userId = body?.userId ?? null;
  const again = body?.again === true;
  if (!isUuid(orgId)) return fail('bad_request', 'Bad company id.', 400);
  if (userId !== null && !isUuid(userId)) return fail('bad_request', 'Bad person id.', 400);

  let toTell: string[] = [];
  if (again) {
    if (!userId) return fail('bad_request', 'Say who to send it to again.', 400);
    // The office's own list is the check: it refuses anyone who is not the office, and it says who is waiting.
    const { data, error } = await auth.supabase.rpc('company_induction_people', { p_org: orgId });
    if (error) return fail('forbidden', error.message, 403);
    const row = ((data ?? []) as Array<{ user_id: string; status: string | null }>).find((p) => p.user_id === userId);
    if (!row || row.status !== 'pending') return fail('bad_request', 'Nothing is waiting for that person.', 400);
    toTell = [userId];
  } else {
    const { data, error } = await auth.supabase.rpc('send_company_induction', { p_org: orgId, p_user: userId });
    if (error) return fail('bad_request', error.message, 400);
    toTell = ((data ?? []) as unknown[]).map((v) => (typeof v === 'string' ? v : (v as { send_company_induction?: string })?.send_company_induction ?? '')).filter(isUuid);
  }

  if (toTell.length) {
    after(async () => {
      try { await notifyInduction(createAdminClient(), orgId, toTell); } catch { /* the door takes them to it regardless */ }
    });
  }
  const n = toTell.length;
  return ok({
    sent: n,
    message: again
      ? 'Sent again — an email and a note on their phone are on the way.'
      : n === 0
        ? 'Nobody new to send it to — everyone has it already.'
        : `Sent to ${n} ${n === 1 ? 'person' : 'people'}. Each gets an email with the link; the app opens for them once they pass.`,
  });
}
