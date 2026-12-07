import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { requireUser, resolveProject, guardScreen } from '@/lib/auth';
import { BrandMark } from '@/components/brand-mark';
import { perthToday } from '@/lib/push/decide';
import { siteUrl } from '@/lib/site-url';
import { normaliseName } from '@/lib/crew/tickets';
import type { PersonDetails, RequestStatus } from '@/lib/signup/model';
import { ApprovalsScreen, type ApprovalRequest, type DecidedRequest } from './approvals-screen';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Approvals · Kooboolong IMS' };

/**
 * What is waiting for the office (README R197): people who have signed up, and members who have asked to change
 * their own details or add a ticket. Nothing here is on the record yet — approving is what puts it there. The
 * office's page (pm/admin, the People screen); putting someone on a job with a login still needs an admin of that
 * job or a project manager who manages people on it, exactly as on the People page.
 */
export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) redirect('/');
  guardScreen(current, 'staff');
  const org = current.project.org;
  const mine = memberships.filter((m) => m.project.org.id === org.id);
  const jobs = mine
    .filter((m) => m.project.active && (m.role === 'admin' || (m.role === 'pm' && Boolean(m.manages_people))))
    .map((m) => ({ id: m.project_id, code: m.project.code, name: m.project.name }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const isAdmin = mine.some((m) => m.role === 'admin');
  const supabase = await createClient();

  const [{ data: orgRow }, { data: pendingRows }, { data: decidedRows }, { data: staffRows }, { data: detailRows }] = await Promise.all([
    supabase.from('organisations').select('signup_open').eq('id', org.id).maybeSingle(),
    supabase.from('person_requests').select('id, kind, status, user_id, staff_id, full_name, email, phone, employer, emergency_contact, date_of_birth, address, medical, email_confirmed_at, created_at').eq('org_id', org.id).eq('status', 'pending').order('created_at'),
    supabase.from('person_requests').select('id, kind, status, full_name, approved_name, decline_reason, decided_by, decided_at').eq('org_id', org.id).neq('status', 'pending').order('decided_at', { ascending: false }).limit(20),
    supabase.from('staff').select('id, name, phone, emergency_contact, active').eq('org_id', org.id),
    supabase.from('staff_details').select('staff_id, date_of_birth, address, medical').eq('org_id', org.id),
  ]);
  type Pending = { id: string; kind: 'signup' | 'update'; user_id: string | null; staff_id: string | null; full_name: string; email: string | null; phone: string | null; employer: string | null; emergency_contact: string | null; date_of_birth: string | null; address: string | null; medical: string | null; email_confirmed_at: string | null; created_at: string };
  const pending = (pendingRows ?? []) as Pending[];
  const staff = (staffRows ?? []) as Array<{ id: string; name: string; phone: string | null; emergency_contact: string | null; active: boolean }>;
  const details = new Map(((detailRows ?? []) as Array<{ staff_id: string; date_of_birth: string | null; address: string | null; medical: string | null }>).map((d) => [d.staff_id, d]));

  const ids = pending.map((p) => p.id);
  const { data: ticketRows } = ids.length
    ? await supabase.from('person_request_tickets').select('id, request_id, ticket_type, ticket_no, issued_on, expires_on, notes, photo_path').in('request_id', ids).order('created_at')
    : { data: [] };
  const tickets = (ticketRows ?? []) as Array<{ id: string; request_id: string; ticket_type: string; ticket_no: string | null; issued_on: string | null; expires_on: string | null; notes: string | null; photo_path: string | null }>;
  const paths = tickets.map((t) => t.photo_path).filter((p): p is string => Boolean(p));
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage.from('crew-tickets').createSignedUrls(paths, 3600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  // Whether a sign-up's email already carries a login, and who decided the last ones: both need names the caller's
  // own reads do not always reach, so the service role reads exactly those rows and nothing else.
  const emails = pending.filter((p) => p.kind === 'signup' && p.email).map((p) => p.email as string);
  const deciders = [...new Set(((decidedRows ?? []) as Array<{ decided_by: string | null }>).map((d) => d.decided_by).filter((d): d is string => Boolean(d)))];
  const hasLogin = new Map<string, string>();
  const names = new Map<string, string>();
  try {
    const admin = createAdminClient();
    if (emails.length) {
      const { data } = await admin.from('profiles').select('email, full_name').in('email', emails);
      for (const p of data ?? []) if (p.email) hasLogin.set(String(p.email).toLowerCase(), (p.full_name as string | null) ?? 'someone');
    }
    if (deciders.length) {
      const { data } = await admin.from('profiles').select('id, full_name').in('id', deciders);
      for (const p of data ?? []) names.set(p.id as string, (p.full_name as string | null) ?? 'the office');
    }
  } catch { /* the page still draws; the two notes just say less */ }

  const requests: ApprovalRequest[] = pending.map((p) => {
    const onList = p.kind === 'signup' ? staff.find((s) => normaliseName(s.name) === normaliseName(p.full_name)) ?? null : staff.find((s) => s.id === p.staff_id) ?? null;
    const d = onList ? details.get(onList.id) : undefined;
    const currentDetails: PersonDetails | null = p.kind === 'update' && onList
      ? { phone: onList.phone, emergencyContact: onList.emergency_contact, dateOfBirth: d?.date_of_birth ?? null, address: d?.address ?? null, medical: d?.medical ?? null }
      : null;
    return {
      id: p.id, kind: p.kind, name: p.full_name, email: p.email, employer: p.employer, createdAt: p.created_at,
      emailConfirmed: Boolean(p.email_confirmed_at),
      asked: { phone: p.phone, emergencyContact: p.emergency_contact, dateOfBirth: p.date_of_birth, address: p.address, medical: p.medical },
      current: currentDetails,
      alreadyOnList: p.kind === 'signup' && onList ? onList.name : null,
      existingLogin: p.email ? hasLogin.get(p.email.toLowerCase()) ?? null : null,
      tickets: tickets.filter((t) => t.request_id === p.id).map((t) => ({ id: t.id, type: t.ticket_type, number: t.ticket_no, issuedOn: t.issued_on, expiresOn: t.expires_on, notes: t.notes, photoUrl: t.photo_path ? urls.get(t.photo_path) ?? null : null })),
    };
  });
  const decided: DecidedRequest[] = ((decidedRows ?? []) as Array<{ id: string; kind: 'signup' | 'update'; status: RequestStatus; full_name: string; approved_name: string | null; decline_reason: string | null; decided_by: string | null; decided_at: string | null }>)
    .map((d) => ({ id: d.id, kind: d.kind, status: d.status, name: d.approved_name ?? d.full_name, reason: d.decline_reason, by: d.decided_by ? names.get(d.decided_by) ?? null : null, at: d.decided_at }));
  const q = `?project=${current.project_id}`;

  return (
    <main className="sheet sheet--wide">
      <p className="label"><BrandMark size={18} /> {org.name}</p>
      <h1 className="page-title">Approvals</h1>
      <p className="page-subtitle">
        People who have signed up, and changes people have asked for to their own details. Nothing here counts until
        you approve it — approving a sign-up makes their login and puts them on the jobs you tick.
      </p>
      <ApprovalsScreen
        orgId={org.id} orgName={org.name} today={perthToday()} requests={requests} decided={decided} jobs={jobs}
        signupOpen={Boolean(orgRow?.signup_open)} isAdmin={isAdmin} signupUrl={`${siteUrl()}/signup`}
      />
      <p className="caption" style={{ marginTop: '1.25rem' }}>Everyone already approved is on <Link href={`/staff${q}`}>People</Link>.</p>
    </main>
  );
}
