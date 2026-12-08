import { NextResponse, type NextRequest } from 'next/server';
import { JOB_COOKIE, readJobCookie } from '@/lib/jobs';
import { createServerClient } from '@supabase/ssr';
import { sees, type Screen } from '@/lib/roles';
import type { MemberRole } from '@/types/database';

// Reachable without a session. Everything else requires a signed-in user.
const PUBLIC_PATHS = ['/login', '/auth/confirm', '/auth/induction', '/auth/signout', '/verify', '/gate', '/api/gate', '/signup', '/api/signup'];

/** Routes that carry their own authentication and must not be session-gated. */
const SELF_AUTHENTICATING = ['/api/ops'];

/**
 * Which screen each path belongs to, for the role gate below. Longest prefix
 * wins, so `/signin/gate` (gate administration — supervisors and admins, the
 * same people who hold Settings) is judged before `/signin` (every crew role).
 * Paths not listed are open to every signed-in member: Home, auth, the public
 * gate, and the APIs those screens call.
 */
const SCREEN_OF_PATH: Array<[prefix: string, screen: Screen]> = [
  ['/signin/gate', 'settings'], ['/api/gate/sign', 'settings'],
  ['/entries', 'entries'], ['/record', 'entries'], ['/api/entries', 'entries'], ['/api/deepgram', 'entries'],
  ['/portfolio', 'weekly'],
  ['/reports', 'weekly'], ['/api/reports', 'weekly'],
  ['/reports/company', 'company_weekly'], ['/api/reports/company', 'company_weekly'],
  ['/prestart', 'prestart'], ['/api/prestart', 'prestart'],
  ['/prestart/sign', 'prestart_sign'],
  ['/toolbox', 'toolbox'], ['/api/toolbox', 'toolbox'],
  ['/plant', 'plant'], ['/api/plant', 'plant'],
  ['/plant/check', 'plant_check'],
  ['/assets', 'assets'], ['/api/assets', 'assets'],
  ['/notices', 'notices'],
  ['/templates', 'templates'],
  ['/mobilisation', 'start_gate'], ['/start-gate', 'start_gate'],
  ['/programme', 'programme'],
  ['/swms', 'swms'], ['/api/swms', 'swms'],
  ['/swms/sign', 'swms_sign'],
  ['/risks', 'risks'], ['/api/risks', 'risks'],
  ['/incidents', 'incidents'], ['/api/incidents', 'incidents'],
  ['/inspections', 'inspections'], ['/api/inspections', 'inspections'],
  ['/forms', 'forms'], ['/api/forms', 'forms'],
  ['/forms/design', 'forms_design'],
  ['/permits', 'permits'], ['/api/permits', 'permits'],
  ['/chemicals', 'chemicals'], ['/api/chemicals', 'chemicals'],
  ['/due', 'obligations'],
  ['/emergency', 'emergency'],
  ['/construction', 'construction'],
  ['/quality', 'quality'], ['/api/quality', 'quality'],
  ['/qa', 'qa'],
  ['/audits', 'audits'],
  ['/asbestos', 'asbestos'],
  ['/health', 'health'],
  ['/environment', 'environment'],
  ['/orders', 'orders'], ['/api/orders', 'orders'],
  ['/deliveries', 'deliveries'],
  ['/watering', 'watering'], ['/api/watering', 'watering'],
  ['/signin', 'signin'], ['/api/signin', 'signin'],
  ['/procedures', 'procedures'],
  ['/subcontractors', 'subcontractors'],
  ['/training', 'training'], ['/api/training', 'training'],
  ['/staff', 'staff'],
  ['/inductions', 'inductions'],
  ['/timesheets', 'timesheets'], ['/api/timesheets', 'timesheets'],
  ['/registers', 'registers'],
  ['/api/procedures', 'procedures'],
  ['/messages', 'messages'], ['/api/messages', 'messages'], ['/inbox', 'inbox'],
  ['/safety', 'safety'], ['/api/safety', 'safety'],
  ['/actions', 'actions'], ['/api/actions', 'actions'],
  ['/claims', 'claims'], ['/dayworks', 'claims'], ['/api/dayworks', 'claims'], ['/variations', 'variations'], ['/rates', 'rates'], ['/progress', 'progress'],
  ['/ask', 'ask'], ['/api/ask', 'ask'],
  ['/documents', 'documents'], ['/api/documents', 'documents'],
  ['/settings', 'settings'],
];

function screenOf(pathname: string): Screen | null {
  let best: [string, Screen] | null = null;
  for (const entry of SCREEN_OF_PATH) {
    const [prefix] = entry;
    if ((pathname === prefix || pathname.startsWith(`${prefix}/`)) && (!best || prefix.length > best[0].length)) best = entry;
  }
  return best ? best[1] : null;
}

function isPublic(pathname: string) {
  return (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    SELF_AUTHENTICATING.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  );
}

/**
 * Refreshes the auth cookie on every request and gates the app behind a
 * session. Cookie handling follows the @supabase/ssr contract exactly: the
 * response object must be rebuilt when cookies are set, and returned as-is.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Must be getUser(), not getSession(): getUser() revalidates the token with
  // the auth server. Do not put any logic between createServerClient and here.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    // An API caller gets an answer it can act on. Redirecting a fetch() to an
    // HTML login page hands the offline queue a 200 full of markup, which it
    // has every reason to read as success — and the recording it is holding is
    // the one thing that must not be discarded on a misread.
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: { code: 'unauthenticated', message: 'Sign in again.' } },
        { status: 401 },
      );
    }

    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  // A link that names a job is a choice of job: remember it, so the next
  // screen that names none opens on the same one (README R87). Only a
  // well-formed id is kept, and requireUser honours it only for a job this
  // account actually holds.
  if (user) {
    const named = readJobCookie(request.nextUrl.searchParams.get('project'));
    if (named && request.cookies.get(JOB_COOKIE)?.value !== named) {
      response.cookies.set(JOB_COOKIE, named, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
    }
  }

  if (user && pathname === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.search = '';
    return NextResponse.redirect(url);
  }

  /**
   * The role gate, in one place. `canSee` is the table every menu and page
   * guard reads; here it stands in front of every path that belongs to a
   * screen, so a role that cannot see a screen cannot reach its pages or the
   * APIs behind them by typing the address — including the detail pages and
   * PDF routes that never had a guard of their own because, until the
   * labourer, every role could see every screen. Judged for the job in hand
   * when the address names one (`?project=`) and the account is on it; across
   * every membership otherwise — a person allowed on any of their jobs passes,
   * and the page's own guard decides for the job it resolves.
   */
  if (user) {
    const screen = screenOf(pathname);
    if (screen) {
      const { data } = await supabase.from('project_members').select('project_id, role, screens').eq('user_id', user.id);
      const memberships = (data ?? []) as Array<{ project_id: string; role: MemberRole; screens: string[] | null }>;
      const named = request.nextUrl.searchParams.get('project');
      const onNamed = named ? memberships.find((m) => m.project_id === named) : undefined;
      const judged = onNamed ? [onNamed] : memberships;
      if (judged.length > 0 && !judged.some((m) => sees(m, screen))) {
        if (pathname.startsWith('/api/')) {
          return NextResponse.json(
            { error: { code: 'forbidden', message: 'Your role on this job does not include that.' } },
            { status: 403 },
          );
        }
        const url = request.nextUrl.clone();
        url.pathname = '/';
        url.search = '';
        return NextResponse.redirect(url);
      }
    }
  }

  return response;
}
