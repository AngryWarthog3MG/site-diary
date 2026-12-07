import { after } from 'next/server';
import { fail, ok, readJson, requireApiUser } from '@/lib/api';
import { createAdminClient } from '@/lib/supabase/admin';
import { perthToday } from '@/lib/push/decide';
import { changes, updateIsEmpty, validateUpdate, type PersonDetails } from '@/lib/signup/model';
import { notifyOffice, ticketRows } from '@/lib/signup/server';

export const runtime = 'nodejs';

/**
 * A member asks to change their own details or add a ticket (README R197). The request is written as the caller,
 * under RLS — the database checks the staff row is their own and fixes the name, the login email and the
 * employer, which are not theirs to change. Nothing on the record moves until the office approves it.
 */
export async function POST(request: Request) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const body = await readJson(request);
  const checked = validateUpdate(body, perthToday());
  if (!checked.ok) return fail('bad_request', checked.reason, 400);
  const asked = checked.value;

  const { data: mine, error: mineErr } = await supabase.rpc('my_details');
  if (mineErr) return fail('server_error', 'Your details could not be read. Try again.', 500);
  const me = ((mine ?? []) as Array<{ org_id: string; staff_id: string; name: string; phone: string | null; emergency_contact: string | null; date_of_birth: string | null; address: string | null; medical: string | null }>)[0];
  if (!me) return fail('not_found', 'The office has not put you on the staff list yet — ask them to, then come back.', 404);
  const current: PersonDetails = { phone: me.phone, emergencyContact: me.emergency_contact, dateOfBirth: me.date_of_birth, address: me.address, medical: me.medical };
  if (updateIsEmpty(current, asked)) return fail('bad_request', 'Nothing has changed, and there is no new ticket to submit.', 400);

  const id = crypto.randomUUID();
  const { error } = await supabase.from('person_requests').insert({
    id, org_id: me.org_id, kind: 'update', user_id: user.id, staff_id: me.staff_id, full_name: me.name,
    phone: asked.phone, emergency_contact: asked.emergencyContact, date_of_birth: asked.dateOfBirth, address: asked.address, medical: asked.medical,
  });
  if (error) {
    if (/person_requests_one_pending_update/.test(error.message)) return fail('bad_request', 'You already have a change waiting for the office. Withdraw it first, or wait for their answer.', 409);
    return fail('server_error', error.message.split('\n')[0], 500);
  }

  const rows = ticketRows(id, me.org_id, asked.tickets);
  let ticketsSaved = true;
  if (rows.length) {
    const { error: tErr } = await supabase.from('person_request_tickets').insert(rows);
    if (tErr) ticketsSaved = false;
  }

  const changed = changes(current, asked).length;
  const what = [changed ? `${changed} detail${changed === 1 ? '' : 's'}` : '', rows.length ? `${rows.length} ticket${rows.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
  // The office is told once the person has their answer: the request is already in, and a push to someone else's
  // phone is not something their send should wait on. Approvals and the home nudge show it regardless.
  const orgId = me.org_id; const who = me.name;
  after(() => notifyOffice(createAdminClient(), orgId, { title: 'A change to approve', body: `${who} has sent ${what} for approval.`, tag: `update-${id}` }));
  return ok({ id, tickets: ticketsSaved ? rows.map((r) => r.id) : [], ticketsSaved });
}
