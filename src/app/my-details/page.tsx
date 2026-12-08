import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth';
import { BrandMark } from '@/components/brand-mark';
import { perthToday } from '@/lib/push/decide';
import { normaliseName } from '@/lib/crew/tickets';
import { MyDetailsScreen, type MyRequest, type MyTicket } from './my-details-screen';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'My details · Kooboolong IMS' };

/**
 * What the company holds about you, on your own phone (README R197): your contact details, who to call, your
 * date of birth and address, your medical notes, and your tickets — and the way to ask for any of it to be
 * changed. Open to every signed-in person, the labourer included: it reads nothing but the caller's own rows
 * (my_details(), their own tickets, their own requests), so there is no screen to tick and no job to resolve.
 * A change is a request; the office approves it before the record moves.
 */
export default async function MyDetailsPage() {
  // Open to someone held at the company induction (README R198): their own details are theirs to see and correct
  // before they have passed it.
  const { userId, profile, inductionLock } = await requireUser({ induction: 'open' });
  const supabase = await createClient();
  const { data: mine } = await supabase.rpc('my_details');
  const me = ((mine ?? []) as Array<{ org_id: string; staff_id: string; name: string; role: string | null; phone: string | null; employer: string | null; emergency_contact: string | null; date_of_birth: string | null; address: string | null; medical: string | null }>)[0] ?? null;

  if (!me) {
    return (
      <main className="sheet">
        <p className="label"><BrandMark size={18} /> Kooboolong IMS</p>
        <h1 className="page-title">My details</h1>
        <p className="page-subtitle">
          The office has not put {profile?.full_name ? <b>{profile.full_name}</b> : 'you'} on the staff list yet, so
          there is nothing to show. Ask them to add you on the Staff page — your details and tickets appear here
          once they have.
        </p>
        <p className="caption" style={{ marginTop: '1rem' }}>{inductionLock ? <Link href="/induction">Back to the induction</Link> : <Link href="/">Home</Link>}</p>
      </main>
    );
  }

  const [{ data: ticketRows }, { data: requestRows }, { data: org }] = await Promise.all([
    supabase.from('crew_tickets').select('id, person_name, ticket_type, ticket_no, issued_on, expires_on, photo_path, notes, active').eq('org_id', me.org_id).eq('active', true),
    supabase.from('person_requests').select('id, status, phone, emergency_contact, date_of_birth, address, medical, decline_reason, decided_at, created_at').eq('user_id', userId).eq('kind', 'update').eq('org_id', me.org_id).order('created_at', { ascending: false }).limit(3),
    supabase.from('organisations').select('name').eq('id', me.org_id).maybeSingle(),
  ]);
  const key = normaliseName(me.name);
  const own = ((ticketRows ?? []) as Array<{ id: string; person_name: string; ticket_type: string; ticket_no: string | null; issued_on: string | null; expires_on: string | null; photo_path: string | null; notes: string | null }>)
    .filter((t) => normaliseName(t.person_name) === key);
  const paths = own.map((t) => t.photo_path).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage.from('crew-tickets').createSignedUrls(paths, 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  const tickets: MyTicket[] = own
    .map((t) => ({ id: t.id, type: t.ticket_type, number: t.ticket_no, issuedOn: t.issued_on, expiresOn: t.expires_on, notes: t.notes, photoUrl: t.photo_path ? urls.get(t.photo_path) ?? null : null, hasPhoto: Boolean(t.photo_path) }))
    .sort((a, b) => a.type.localeCompare(b.type));

  const reqs = ((requestRows ?? []) as Array<{ id: string; status: MyRequest['status']; phone: string | null; emergency_contact: string | null; date_of_birth: string | null; address: string | null; medical: string | null; decline_reason: string | null; decided_at: string | null; created_at: string }>);
  const latest = reqs[0] ?? null;
  let request: MyRequest | null = null;
  if (latest) {
    const { data: rt } = await supabase.from('person_request_tickets').select('id, ticket_type, ticket_no, expires_on, notes, photo_path, accepted').eq('request_id', latest.id).order('created_at');
    request = {
      id: latest.id, status: latest.status, createdAt: latest.created_at, decidedAt: latest.decided_at, declineReason: latest.decline_reason,
      asked: { phone: latest.phone, emergencyContact: latest.emergency_contact, dateOfBirth: latest.date_of_birth, address: latest.address, medical: latest.medical },
      tickets: ((rt ?? []) as Array<{ id: string; ticket_type: string; ticket_no: string | null; expires_on: string | null; notes: string | null; photo_path: string | null; accepted: boolean | null }>)
        .map((t) => ({ id: t.id, type: t.ticket_type, number: t.ticket_no, expiresOn: t.expires_on, notes: t.notes, hasPhoto: Boolean(t.photo_path), accepted: t.accepted })),
    };
  }

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {(org?.name as string | undefined) ?? 'Kooboolong IMS'}</p>
      <h1 className="page-title">My details</h1>
      <p className="page-subtitle">What the company holds about you. If something is wrong or out of date, submit the change — the office checks it before it counts.</p>
      {inductionLock && <p className="notice">Your induction is waiting — the rest of the app opens once you have passed it. <Link href="/induction">Back to the induction</Link></p>}
      <MyDetailsScreen
        today={perthToday()}
        me={{ name: me.name, role: me.role, employer: me.employer, email: profile?.email ?? null }}
        current={{ phone: me.phone, emergencyContact: me.emergency_contact, dateOfBirth: me.date_of_birth, address: me.address, medical: me.medical }}
        tickets={tickets}
        request={request}
      />
    </main>
  );
}
