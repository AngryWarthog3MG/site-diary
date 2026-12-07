import Link from 'next/link';
import { after } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/api';
import { notifyOffice } from '@/lib/signup/server';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Email confirmed · Kooboolong IMS' };

/**
 * The link in the confirmation email lands here (README R197). Opening it proves the address reaches a person,
 * which matters because the address becomes their login. The server records it once and tells the office a
 * sign-up is ready to look at; opening the link again changes nothing. Every wrong link reads the same.
 */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<{ id?: string; t?: string }> }) {
  const { id, t } = await searchParams;
  let state: 'confirmed' | 'bad' = 'bad';
  let company = 'the office';
  if (isUuid(id) && typeof t === 'string' && /^[a-z2-9]{32}$/.test(t)) {
    const admin = createAdminClient();
    const [{ data: keys }, { data: req }] = await Promise.all([
      admin.from('person_request_keys').select('confirm_token').eq('request_id', id).maybeSingle(),
      admin.from('person_requests').select('id, org_id, kind, status, full_name, email_confirmed_at, org:organisations!inner(name)').eq('id', id).maybeSingle(),
    ]);
    const stored = Buffer.from(String(keys?.confirm_token ?? ''));
    const given = Buffer.from(t);
    if (req && req.kind === 'signup' && stored.length === given.length && timingSafeEqual(stored, given)) {
      const org = (Array.isArray(req.org) ? req.org[0] : req.org) as { name: string } | null;
      company = org?.name ?? company;
      state = 'confirmed';
      if (!req.email_confirmed_at && req.status === 'pending') {
        const { data: done } = await admin.from('person_requests').update({ email_confirmed_at: new Date().toISOString() }).eq('id', id).is('email_confirmed_at', null).select('id');
        // Told after the page is out: the person's "Email confirmed" does not wait on a push to the office.
        if (done?.length) {
          const orgId = req.org_id as string; const who = req.full_name as string;
          after(() => notifyOffice(admin, orgId, { title: 'New sign-up to approve', body: `${who} has signed up and confirmed their email.`, tag: `signup-${id}` }));
        }
      }
    }
  }

  return (
    <main className="app-shell app-shell--narrow">
      <section className="sheet auth-card">
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand__frog" src="/brand/frog.png" alt="" width={34} height={38} />
          <span className="brand__name">Kooboolong IMS</span>
        </div>
        {state === 'confirmed' ? (
          <>
            <h1 className="page-title">Email confirmed</h1>
            <p className="page-subtitle">
              Thanks — {company} has your details. There is nothing more to do: once you are approved you get an
              email telling you how to sign in.
            </p>
          </>
        ) : (
          <>
            <h1 className="page-title">That link did not work</h1>
            <p className="page-subtitle">Open the newest confirmation email and tap the button again, or tell the office you have signed up.</p>
          </>
        )}
        <p className="caption" style={{ marginTop: '1rem' }}><Link href="/login">Back to sign in</Link></p>
      </section>
      <div className="brand__wave" aria-hidden />
    </main>
  );
}
