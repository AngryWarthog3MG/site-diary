import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { requireUser } from '@/lib/auth';
import { BrandMark } from '@/components/brand-mark';
import { SignOutButton } from '@/components/sign-out-button';
import { fmtPerthDate } from '@/lib/pdf/dates';
import { loadMyInduction } from '@/lib/company-induction/load';
import { InductionScreen } from './induction-screen';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Induction · Kooboolong IMS' };

/**
 * The company induction, for the person sitting it (README R198). Open to every signed-in person — it reads only
 * the caller's own assignment and tries, and the issued slides and questions their company shows all its people —
 * so there is no screen to tick and no job to resolve. It is one of the two pages someone held at the door can
 * open (My details is the other); `requireUser({ induction: 'open' })` is what lets them in.
 *
 * `?preview=1` is the office looking through the version in force: nothing is marked or recorded.
 */
export default async function InductionPage({ searchParams }: { searchParams: Promise<{ preview?: string }> }) {
  const { userId, profile, memberships, inductionLock } = await requireUser({ induction: 'open' });
  const { preview } = await searchParams;
  const orgs = [...new Map(memberships.map((m) => [m.project.org.id, { id: m.project.org.id, name: m.project.org.name }])).values()];
  const supabase = await createClient();
  const mine = await loadMyInduction(supabase, userId, orgs);
  const office = Boolean(mine && memberships.some((m) => m.project.org.id === mine.orgId && (m.role === 'admin' || m.role === 'pm')));
  const sitting = Boolean(mine && mine.status === 'pending' && mine.induction);
  const previewing = !sitting && office && preview === '1' && Boolean(mine?.induction);

  if (mine?.induction && (sitting || previewing)) {
    return (
      <main className="sheet ind__sheet">
        <InductionScreen
          orgId={mine.orgId} orgName={mine.orgName} name={profile?.full_name ?? null}
          title={mine.induction.title} inductionId={mine.induction.id} pageUrls={mine.induction.pageUrls}
          sections={mine.induction.sections} passed={mine.passed} preview={previewing}
        />
        <div className="ind__out">
          {previewing ? <Link className="button button--quiet" href="/inductions">Back to Inductions</Link> : <SignOutButton />}
        </div>
      </main>
    );
  }

  const done = mine?.status === 'passed' || mine?.status === 'in_person';
  return (
    <main className="sheet ind__sheet">
      <p className="label"><BrandMark size={18} /> {mine?.orgName ?? 'Kooboolong IMS'}</p>
      <h1 className="page-title">Induction</h1>
      {done && mine?.status === 'passed' && (
        <p className="page-subtitle">You passed the {mine.orgName} induction on <b>{fmtPerthDate(mine.passedAt)}</b>. There is nothing more to do — you will not be asked to do it again.</p>
      )}
      {done && mine?.status === 'in_person' && (
        <p className="page-subtitle">Your {mine.orgName} induction is on record as done in person, <b>{fmtPerthDate(mine.decidedAt)}</b>. There is nothing more to do.</p>
      )}
      {!done && mine?.status === 'pending' && (
        <p className="page-subtitle">Your induction is being updated by the office, so there is nothing to sit right now. You can use the app as usual; it will be here when it is ready.</p>
      )}
      {!done && mine?.status !== 'pending' && (
        <p className="page-subtitle">
          {mine?.induction ? `The ${mine.orgName} induction has not been sent to you. The office sends it — you get an email when they do.` : 'There is no company induction for you at the moment.'}
        </p>
      )}
      {office && mine?.induction && <p style={{ marginTop: '1rem' }}><Link className="button button--quiet" href="/induction?preview=1">Look through it</Link></p>}
      <p className="caption" style={{ marginTop: '1rem' }}>
        {inductionLock ? <Link href="/my-details">My details</Link> : <><Link href="/">Home</Link> · <Link href="/my-details">My details</Link></>}
      </p>
    </main>
  );
}
