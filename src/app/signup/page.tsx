import Link from 'next/link';
import { createAdminClient } from '@/lib/supabase/admin';
import { perthToday } from '@/lib/push/decide';
import { SignupForm } from './signup-form';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign up · Kooboolong IMS' };

/**
 * Signing up (README R197): a person fills in their own details and tickets and sends them to the office. No
 * account is made here and nothing goes on the record — the office approves first. The page is public, so it is
 * read with the service role and shows nothing but the names of the companies taking sign-ups.
 */
export default async function SignupPage() {
  const admin = createAdminClient();
  const { data } = await admin.from('organisations').select('id, name').eq('signup_open', true).order('name');
  const orgs = ((data ?? []) as Array<{ id: string; name: string }>);

  return (
    <main className="app-shell app-shell--narrow">
      <section className="sheet auth-card">
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand__frog" src="/brand/frog.png" alt="" width={34} height={38} />
          <span className="brand__name">Kooboolong IMS</span>
        </div>
        <h1 className="page-title">Sign up</h1>
        {orgs.length === 0 ? (
          <>
            <p className="page-subtitle">Sign-ups are not open at the moment. Ask the office to add you.</p>
            <p className="caption" style={{ marginTop: '1rem' }}><Link href="/login">Back to sign in</Link></p>
          </>
        ) : (
          <>
            <p className="page-subtitle">
              Fill in your details and your tickets. They go to the office, and once you are approved you get an
              email telling you how to sign in. It takes about five minutes — have your cards handy.
            </p>
            <hr className="rule" />
            <SignupForm orgs={orgs} today={perthToday()} />
          </>
        )}
      </section>
      <div className="brand__wave" aria-hidden />
    </main>
  );
}
