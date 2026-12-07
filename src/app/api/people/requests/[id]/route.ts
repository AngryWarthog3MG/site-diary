import { fail, ok, readJson, requireApiUser, isUuid } from '@/lib/api';
import type { MemberRole } from '@/types/database';
import { addPerson } from '@/lib/members/add-person';
import { changes, type PersonDetails } from '@/lib/signup/model';
import type { SupabaseClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

const ROLES = new Set<MemberRole>(['supervisor', 'leading_hand', 'labourer', 'pm', 'admin']);
const first = (e: { message: string } | null | undefined) => (e?.message ?? 'It did not save.').split('\n')[0];

interface RequestRow {
  id: string; org_id: string; kind: 'signup' | 'update'; status: string; user_id: string | null; staff_id: string | null;
  full_name: string; email: string | null; phone: string | null; employer: string | null; emergency_contact: string | null;
  date_of_birth: string | null; address: string | null; medical: string | null;
}
interface TicketRow { id: string; ticket_type: string; ticket_no: string | null; issued_on: string | null; expires_on: string | null; notes: string | null; photo_path: string | null }

/** Take or leave each ticket, and record the taken ones as the person's — under the ticket's own id, so twice is once. */
async function recordTickets(supabase: SupabaseClient, userId: string, orgId: string, personName: string, tickets: TicketRow[], accepted: Set<string>): Promise<{ recorded: number; problem: string | null }> {
  let recorded = 0;
  for (const t of tickets) {
    const take = accepted.has(t.id);
    const { error: aErr } = await supabase.from('person_request_tickets').update({ accepted: take }).eq('id', t.id);
    if (aErr) return { recorded, problem: first(aErr) };
    if (!take) continue;
    const { error } = await supabase.from('crew_tickets').insert({
      id: t.id, org_id: orgId, person_name: personName, ticket_type: t.ticket_type, ticket_no: t.ticket_no,
      issued_on: t.issued_on, expires_on: t.expires_on, photo_path: t.photo_path, notes: t.notes, created_by: userId,
    });
    // Already there under this id: an approval that was interrupted and is being finished.
    if (error && error.code !== '23505') return { recorded, problem: first(error) };
    recorded += 1;
  }
  return { recorded, problem: null };
}

/** Date of birth, address and medical notes onto the person's private details — only what was actually given. */
async function writeDetails(supabase: SupabaseClient, staffId: string, orgId: string, asked: Pick<PersonDetails, 'dateOfBirth' | 'address' | 'medical'>): Promise<string | null> {
  if (!asked.dateOfBirth && !asked.address && !asked.medical) return null;
  const { data: had } = await supabase.from('staff_details').select('date_of_birth, address, medical').eq('staff_id', staffId).maybeSingle();
  const row = {
    staff_id: staffId, org_id: orgId,
    date_of_birth: asked.dateOfBirth ?? (had?.date_of_birth as string | null | undefined) ?? null,
    address: asked.address ?? (had?.address as string | null | undefined) ?? null,
    medical: asked.medical ?? (had?.medical as string | null | undefined) ?? null,
  };
  const { error } = await supabase.from('staff_details').upsert(row, { onConflict: 'staff_id' });
  return error ? first(error) : null;
}

/**
 * The office decides a request (README R197). Approving a sign-up IS adding a person — the same `addPerson` the
 * People page uses, so the same rules about who may put whom on which job, and the same welcome note — plus
 * their private details and the tickets the office takes. Approving an update writes exactly what changed.
 * The record is written first and the request closed last; every step is safe to repeat, so an approval that
 * stops halfway is finished by approving again. Everything is written as the caller, under their own RLS.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const { id } = await context.params;
  if (!isUuid(id)) return fail('bad_request', 'Bad id.', 400);
  const body = await readJson(request);
  const action = body?.action;
  if (action !== 'approve' && action !== 'decline') return fail('bad_request', 'Approve or decline.', 400);

  const { data: reqRow } = await supabase.from('person_requests')
    .select('id, org_id, kind, status, user_id, staff_id, full_name, email, phone, employer, emergency_contact, date_of_birth, address, medical')
    .eq('id', id).maybeSingle();
  const req = reqRow as RequestRow | null;
  if (!req) return fail('not_found', 'That request is not there.', 404);
  // The owner of an update reads their own request too; deciding it is the office's.
  const { data: seats } = await supabase.from('project_members').select('role, project:projects!inner(org_id)').eq('user_id', user.id).in('role', ['pm', 'admin']);
  const office = ((seats ?? []) as Array<{ project: { org_id: string } | Array<{ org_id: string }> }>).some((s) => (Array.isArray(s.project) ? s.project[0] : s.project)?.org_id === req.org_id);
  if (!office) return fail('forbidden', 'Requests are approved by the office.', 403);
  if (req.status !== 'pending') return fail('bad_request', 'That request has already been decided.', 409);

  if (action === 'decline') {
    const reason = String(body?.reason ?? '').trim();
    if (!reason) return fail('bad_request', 'Say why it is declined.', 400);
    const { data, error } = await supabase.from('person_requests').update({ status: 'declined', decline_reason: reason }).eq('id', id).eq('status', 'pending').select('id');
    if (error || !data?.length) return fail('server_error', first(error), 500);
    return ok({ message: `Declined. Nothing was added.` });
  }

  const { data: ticketRows } = await supabase.from('person_request_tickets').select('id, ticket_type, ticket_no, issued_on, expires_on, notes, photo_path').eq('request_id', id).order('created_at');
  const tickets = (ticketRows ?? []) as TicketRow[];
  const wanted: string[] = Array.isArray(body?.tickets) ? (body.tickets as unknown[]).filter((t): t is string => typeof t === 'string') : tickets.map((t) => t.id);
  const accepted = new Set(wanted.filter((t) => tickets.some((x) => x.id === t)));

  if (req.kind === 'signup') {
    const name = String(body?.name ?? req.full_name).replace(/\s+/g, ' ').trim();
    if (name.length < 3) return fail('bad_request', 'Give the name as it goes on the sheets.', 400);
    const title = String(body?.title ?? 'labourer') as MemberRole;
    if (!ROLES.has(title)) return fail('bad_request', 'Pick a title.', 400);
    const jobs: string[] = Array.isArray(body?.jobs) ? (body.jobs as unknown[]).filter((j): j is string => typeof j === 'string' && isUuid(j)) : [];
    if (jobs.length === 0) return fail('bad_request', 'Tick at least one job — that is what their login opens.', 400);
    const staffRole = String(body?.staffRole ?? '').replace(/\s+/g, ' ').trim() || null;
    const employer = typeof body?.employer === 'string' ? body.employer.replace(/\s+/g, ' ').trim() || null : req.employer;

    const added = await addPerson(supabase, user, {
      orgId: req.org_id, name, staffRole, phone: req.phone, employer, emergency: req.emergency_contact,
      email: req.email ?? '', password: '', title, jobs,
    });
    if (!added.ok) return fail(added.code, added.message, added.status);
    if (!added.loginOk) return fail('server_error', `${added.message} They are on the staff list, but the sign-up is still waiting — sort that out and approve again.`, 500);

    const { data: staff } = await supabase.from('staff').select('name').eq('id', added.staffId).maybeSingle();
    const onSheets = (staff?.name as string | undefined) ?? name;
    const detailsProblem = await writeDetails(supabase, added.staffId, req.org_id, { dateOfBirth: req.date_of_birth, address: req.address, medical: req.medical });
    if (detailsProblem) return fail('server_error', `${added.message} Their date of birth, address and medical notes did not save (${detailsProblem}) — approve again.`, 500);
    const t = await recordTickets(supabase, user.id, req.org_id, onSheets, tickets, accepted);
    if (t.problem) return fail('server_error', `${added.message} A ticket did not save (${t.problem}) — approve again.`, 500);

    const { data: closed, error } = await supabase.from('person_requests').update({ status: 'approved', staff_id: added.staffId, user_id: added.userId }).eq('id', id).eq('status', 'pending').select('id');
    if (error || !closed?.length) return fail('server_error', `${added.message} The sign-up could not be marked approved (${first(error)}) — approve again.`, 500);
    return ok({ message: `${added.message}${t.recorded ? ` ${t.recorded} ticket${t.recorded === 1 ? '' : 's'} recorded.` : ''}` });
  }

  // An update: write exactly what changed.
  if (!req.staff_id) return fail('server_error', 'That request names nobody.', 500);
  const [{ data: staff }, { data: had }] = await Promise.all([
    supabase.from('staff').select('id, name, phone, emergency_contact').eq('id', req.staff_id).maybeSingle(),
    supabase.from('staff_details').select('date_of_birth, address, medical').eq('staff_id', req.staff_id).maybeSingle(),
  ]);
  if (!staff) return fail('not_found', 'That person is not on the staff list any more.', 404);
  const current: PersonDetails = {
    phone: (staff.phone as string | null) ?? null, emergencyContact: (staff.emergency_contact as string | null) ?? null,
    dateOfBirth: (had?.date_of_birth as string | null | undefined) ?? null, address: (had?.address as string | null | undefined) ?? null, medical: (had?.medical as string | null | undefined) ?? null,
  };
  const asked: PersonDetails = { phone: req.phone, emergencyContact: req.emergency_contact, dateOfBirth: req.date_of_birth, address: req.address, medical: req.medical };
  const changed = changes(current, asked);
  const patch: Record<string, string> = {};
  for (const c of changed) { if (c.field === 'phone') patch.phone = c.now; if (c.field === 'emergencyContact') patch.emergency_contact = c.now; }
  if (Object.keys(patch).length) {
    const { data, error } = await supabase.from('staff').update(patch).eq('id', req.staff_id).select('id');
    if (error || !data?.length) return fail('server_error', `Their contact details did not save (${first(error)}).`, 500);
  }
  const pick = (f: 'dateOfBirth' | 'address' | 'medical') => changed.find((c) => c.field === f)?.now ?? null;
  const detailsProblem = await writeDetails(supabase, req.staff_id, req.org_id, { dateOfBirth: pick('dateOfBirth'), address: pick('address'), medical: pick('medical') });
  if (detailsProblem) return fail('server_error', `Their details did not save (${detailsProblem}) — approve again.`, 500);
  const t = await recordTickets(supabase, user.id, req.org_id, staff.name as string, tickets, accepted);
  if (t.problem) return fail('server_error', `A ticket did not save (${t.problem}) — approve again.`, 500);
  const { data: closed, error } = await supabase.from('person_requests').update({ status: 'approved' }).eq('id', id).eq('status', 'pending').select('id');
  if (error || !closed?.length) return fail('server_error', `The request could not be marked approved (${first(error)}) — approve again.`, 500);
  return ok({ message: `${staff.name}: ${changed.length} detail${changed.length === 1 ? '' : 's'} changed${t.recorded ? `, ${t.recorded} ticket${t.recorded === 1 ? '' : 's'} recorded` : ''}.` });
}
