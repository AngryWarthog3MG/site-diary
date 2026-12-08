import 'server-only';

import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { sees, seesMoney, type Screen } from '@/lib/roles';
import { createClient } from '@/lib/supabase/server';
import type { MemberRole, Profile } from '@/types/database';
import { needsName } from '@/lib/people/name';
import { JOB_COOKIE, preferJob, readJobCookie } from '@/lib/jobs';

export interface Membership {
  project_id: string;
  role: MemberRole;
  /** Exactly the screens ticked for this person on this job; null = the role's list. */
  screens: string[] | null;
  /** Money access on this job; null = the role's default (README R105). Read it through seesMoney. */
  finance: boolean | null;
  /** A PM who manages membership on this job (README R150). */
  manages_people?: boolean;
  project: {
    id: string;
    name: string;
    code: string;
    active: boolean;
    next_entry_seq: number;
    org: { id: string; name: string; code: string };
  };
}

export interface SessionContext {
  userId: string;
  email: string | null;
  profile: Profile | null;
  memberships: Membership[];
  /**
   * Whether this session has passed a second factor (README R106): `current` is what the session holds now,
   * `next` is what it could reach — 'aal2' when the person has an authenticator set up.
   */
  aal: Aal;
  /**
   * The company whose induction this person still has to pass (README R198), or null. Only ever non-null on the
   * two pages that ask to be opened by someone held at the door — everywhere else they have been sent to it.
   */
  inductionLock: string | null;
}

export interface Aal { current: 'aal1' | 'aal2'; next: 'aal1' | 'aal2' }

/**
 * What a screen shows of the money for this person on this job (README R105, R106): 'open' with a verified code;
 * 'needs_code' when they have an authenticator but signed in with the email link alone; 'needs_setup' when they are
 * entitled but have none yet; 'none' when the money is not theirs to see. The database enforces the same.
 */
export type MoneyState = 'open' | 'needs_code' | 'needs_setup' | 'none';
export function moneyState(member: Pick<Membership, 'role' | 'finance'> | null | undefined, aal: Aal): MoneyState {
  if (!seesMoney(member)) return 'none';
  if (aal.current === 'aal2') return 'open';
  return aal.next === 'aal2' ? 'needs_code' : 'needs_setup';
}

/** The session's assurance level, read from its own token; never throws — a failure reads as the email link alone. */
export async function readAal(supabase: Awaited<ReturnType<typeof createClient>>): Promise<Aal> {
  try {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    return { current: data?.currentLevel === 'aal2' ? 'aal2' : 'aal1', next: data?.nextLevel === 'aal2' ? 'aal2' : 'aal1' };
  } catch {
    return { current: 'aal1', next: 'aal1' };
  }
}

/**
 * Loads the caller and their project memberships, or sends them to /login.
 * Every server component behind the middleware should start here.
 *
 * It is also the door the company induction holds (README R198): someone who has been sent the induction and has
 * not passed it is taken to /induction from every screen. Two pages pass `{ induction: 'open' }` — the induction
 * itself and My details — and are the only ones such a person can open. A NEW page must not pass it without a
 * reason written beside the call.
 */
export async function requireUser(opts: { induction?: 'open' } = {}): Promise<SessionContext> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const [{ data: profile, error: profileError }, { data: memberships, error: membershipError }, { data: lock, error: lockError }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase
      .from('project_members')
      .select(
        'project_id, role, screens, finance, manages_people, project:projects!inner(id, name, code, active, next_entry_seq, org:organisations!inner(id, name, code))',
      )
      .eq('user_id', user.id)
      .order('project_id'),
    supabase.rpc('my_induction_lock'),
  ]);

  // A failed lookup must never masquerade as "you have no projects" — that
  // message tells a seated supervisor they have been removed, over a blip.
  if (membershipError) {
    throw new Error(`Could not load your projects: ${membershipError.message}`);
  }

  // Nor must a failed profile read pass for "no name" and send a named person to the name prompt (R78).
  if (profileError) {
    throw new Error(`Could not load your profile: ${profileError.message}`);
  }

  // A person's name goes on the sheets, never their email address: nobody reaches a
  // screen until they have given one (README R70).
  if (needsName(profile as { full_name: string | null } | null)) {
    redirect('/name');
  }

  // Held at the induction until it is passed (README R198). The database says who: sent it, not passed, the
  // company has one in force, and not an admin. A failed check lets them through — the induction must never be
  // the reason a supervisor cannot write up the day over a blip, and a database without the function yet has none.
  const inductionLock = !lockError && typeof lock === 'string' && lock ? lock : null;
  if (inductionLock && opts.induction !== 'open') {
    redirect('/induction');
  }

  // The job the person last chose comes first, so every screen that falls back
  // to "the first active job" opens on it (README R87). Only a job this account
  // holds ever moves; the cookie is a preference, not a credential.
  const jar = await cookies();
  const chosen = readJobCookie(jar.get(JOB_COOKIE)?.value);

  return {
    userId: user.id,
    email: user.email ?? null,
    profile: (profile as Profile | null) ?? null,
    memberships: preferJob((memberships ?? []) as unknown as Membership[], chosen),
    aal: await readAal(supabase),
    inductionLock,
  };
}

/**
 * The reference this project's next signed entry will take: {ORG}-{DATE}.
 * The date must be the DEVICE's local day — a Perth knock-off is already
 * tomorrow in UTC — so client components pass localDate() and server
 * components pass nothing and get only the prefix behaviour they can justify.
 */
export function provisionalEntryNo(membership: Membership, localDate: string): string {
  return `${membership.project.org.code}-${localDate}`;
}

export { canAuthorEntries, canRunTalks, canSignIn, canReport, canSee, sees, seesMoney } from '@/lib/roles';

/**
 * The page-level half of the role gate: a screen refused to this role on this
 * job goes Home. The middleware judges by the job the address names; this
 * judges by the job the page actually resolved, so a mixed-role account (a
 * labourer on one job, a supervisor on another) cannot reach a screen for the
 * job where their role does not have it. A null membership is left to the
 * page, which already says "not on a project".
 */
export function guardScreen(membership: Pick<Membership, 'role' | 'screens'> | null | undefined, screen: Screen): void {
  if (membership && !sees(membership, screen)) redirect('/');
}

/**
 * Resolves the project the caller is acting in, enforcing membership.
 * Returns null when they belong to no project at all — a real state for a
 * newly invited user who has not been seated yet.
 */
export function resolveProject(
  memberships: Membership[],
  projectId?: string,
): Membership | null {
  const active = memberships.filter((m) => m.project.active);
  if (projectId) {
    return active.find((m) => m.project_id === projectId) ?? null;
  }
  return active[0] ?? null;
}
