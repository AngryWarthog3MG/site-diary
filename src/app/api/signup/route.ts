import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { perthToday } from '@/lib/push/decide';
import { isUuid, readJson } from '@/lib/api';
import { newKey, validateSignup } from '@/lib/signup/model';
import { sendConfirmEmail, ticketRows } from '@/lib/signup/server';

export const runtime = 'nodejs';

const bad = (message: string, status: number) => NextResponse.json({ error: { message } }, { status });

/**
 * A person signs up (README R197). No account and no session: the request is checked here, written by the
 * service role, and waits for the office. Nothing is put on the record and no login is made — that happens at
 * approval, by the same path as Add person. The database refuses it while the company's sign-ups are closed and
 * past forty an hour, so a flood ends at the table rather than in the office's list.
 *
 * The answer carries the request's id, an upload key for the ticket photographs that follow, and the ticket ids
 * in the order they were sent. The key opens nothing but those uploads.
 */
export async function POST(request: Request) {
  const body = await readJson(request);
  const orgId = body?.orgId;
  if (!isUuid(orgId)) return bad('Sign-ups are not open.', 404);
  const admin = createAdminClient();
  const { data: org } = await admin.from('organisations').select('id, name, signup_open').eq('id', orgId).maybeSingle();
  if (!org || !org.signup_open) return bad('Sign-ups are not open. Ask the office to add you.', 404);

  const checked = validateSignup(body, perthToday());
  if (!checked.ok) return bad(checked.reason, 400);
  const v = checked.value;

  const id = crypto.randomUUID();
  const { error } = await admin.from('person_requests').insert({
    id, org_id: org.id, kind: 'signup', full_name: v.name, email: v.email, phone: v.phone, employer: v.employer,
    emergency_contact: v.emergencyContact, date_of_birth: v.dateOfBirth, address: v.address, medical: v.medical,
  });
  if (error) {
    if (/signups busy/.test(error.message)) return bad('A lot of people are signing up right now. Try again in an hour, or ask the office to add you.', 429);
    if (/person_requests_one_pending_signup/.test(error.message)) return bad('You have already signed up with that email — the office has it. There is no need to submit it again.', 409);
    if (/Sign-ups are closed/.test(error.message)) return bad('Sign-ups are not open. Ask the office to add you.', 404);
    return bad('Your details could not be saved. Try again, or ask the office to add you.', 500);
  }

  const confirmToken = newKey();
  const uploadKey = newKey();
  const { error: keyErr } = await admin.from('person_request_keys').insert({ request_id: id, confirm_token: confirmToken, upload_key: uploadKey });

  // The tickets. The request is already in; a ticket that does not save is said, not hidden.
  const rows = ticketRows(id, org.id as string, v.tickets);
  let ticketIds: string[] = [];
  let ticketsSaved = true;
  if (rows.length) {
    const { error: tErr } = await admin.from('person_request_tickets').insert(rows);
    if (tErr) ticketsSaved = false; else ticketIds = rows.map((r) => r.id);
  }

  const emailed = keyErr ? false : await sendConfirmEmail({ email: v.email, name: v.name, company: org.name as string, requestId: id, token: confirmToken });
  return NextResponse.json({ id, uploadKey: keyErr ? null : uploadKey, tickets: ticketIds, ticketsSaved, emailed });
}
