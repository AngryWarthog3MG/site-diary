import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isClosed } from '@/lib/members/account';
import { readInductionToken } from '@/lib/company-induction/link';

export const dynamic = 'force-dynamic';

/**
 * The button in the induction email (README R198): it signs the person in and opens the induction.
 *
 * Someone just approved has no password, and found themselves at "Email and password" with nothing to type. So the
 * email carries the app's own signed token (`src/lib/company-induction/link.ts`) and this route honours it — only
 * for the person it names, only while their induction is still waiting, only until it lapses. It then mints an
 * ordinary sign-in link for that account with the admin API and spends it at once, on this request, so the session
 * cookie is set here and nothing single-use ever travels by email for a mail scanner to burn.
 *
 * Every refusal goes to the login page with the induction as the place to return to: the link is a convenience,
 * the login still works. Public path — the token is the credential. Under /auth, which the service worker never
 * caches and where the rail and top bar are not drawn.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const toLogin = (message: string) =>
    NextResponse.redirect(new URL(`/login?next=${encodeURIComponent('/induction')}&error=${encodeURIComponent(message)}`, url.origin));
  const toInduction = () => NextResponse.redirect(new URL('/induction', url.origin));

  const who = readInductionToken(url.searchParams.get('t'), process.env.SUPABASE_SERVICE_ROLE_KEY ?? '', Math.floor(Date.now() / 1000));
  if (!who) return toLogin('That induction link has run out. Sign in here, or ask the office to send it again.');

  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id === who.userId) return toInduction();

    const admin = createAdminClient();
    const { data: assignment } = await admin
      .from('company_induction_assignments').select('status').eq('org_id', who.orgId).eq('user_id', who.userId).maybeSingle();
    if (assignment?.status !== 'pending') {
      return toLogin(assignment?.status === 'passed' || assignment?.status === 'in_person'
        ? 'Your induction is already done, so that link is finished with. Sign in here.'
        : 'That induction link is no longer in use. Sign in here, or ask the office to send it again.');
    }
    const { data: account } = await admin.auth.admin.getUserById(who.userId);
    const email = account?.user?.email;
    if (!email || isClosed(account.user as { banned_until?: string | null })) {
      return toLogin('That link could not sign you in. Ask the office to check your login.');
    }
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) return toLogin('That link could not sign you in just now. Sign in here instead.');
    const { error } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
    if (error) return toLogin('That link could not sign you in just now. Sign in here instead.');
    return toInduction();
  } catch {
    return toLogin('That link could not sign you in just now. Sign in here instead.');
  }
}
