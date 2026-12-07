import { awstClock, LATE_SIGNOUT_PERTH } from './register.ts';

/**
 * The "still signed in" reminder (README R196), decided from facts alone so it can be tested
 * without a clock or a database. In four weeks on Curtin a third of sign-ins were signed out by
 * the person, and nothing ever told anyone they were still signed in.
 *
 * The cron fires at 16:00, 17:00 and 18:00 on site (08:00, 09:00, 10:00 UTC in vercel.json —
 * change both together). Each firing tells whoever is still signed in today, on their own
 * phone; the last one also gives gate duty the list, to sign out with the time each left.
 * Nothing here signs anyone out: an open row stays open until a person closes it.
 */
export const MAX_SIGNOUT_REMINDERS = 3;
/** A second firing inside this many minutes of the last is the same firing twice. */
export const SIGNOUT_REMINDER_GAP_MINS = 45;
/** Someone who has only just signed in is not told to sign out. */
export const MIN_ON_SITE_MINS = 120;

export interface OpenSignIn {
  id: string;
  project_id: string;
  person_name: string;
  signin_date: string;
  signed_in_on_device_at: string;
  signout_reminders: number;
  signout_reminded_at: string | null;
  signout_digest_at: string | null;
}

/** Whether this open row's own person is told now. Only today's rows: an earlier day's is gate duty's to close. */
export function personNudgeDue(row: OpenSignIn, now: Date, today: string): boolean {
  if (row.signin_date !== today) return false;
  if (row.signout_reminders >= MAX_SIGNOUT_REMINDERS) return false;
  const since = (now.getTime() - Date.parse(row.signed_in_on_device_at)) / 60000;
  if (!Number.isFinite(since) || since < MIN_ON_SITE_MINS) return false;
  if (row.signout_reminded_at) {
    const gap = (now.getTime() - Date.parse(row.signout_reminded_at)) / 60000;
    if (Number.isFinite(gap) && gap < SIGNOUT_REMINDER_GAP_MINS) return false;
  }
  return true;
}

/** What the person's phone says. The first is a prompt; the later ones say what to do if they have already gone. */
export function personNudge(row: OpenSignIn, jobName: string): { title: string; body: string } {
  const since = awstClock(row.signed_in_on_device_at);
  return {
    title: `Still signed in — ${jobName}`,
    body: row.signout_reminders === 0
      ? `In since ${since}. Tap to sign out when you leave.`
      : `In since ${since}. If you have left, sign out now — or ask your supervisor to sign you out with the time you left.`,
  };
}

/** Whether gate duty gets the evening list on this firing: from the hour a tap stops standing for the leaving time. */
export function digestDue(clockNow: string): boolean {
  return clockNow >= LATE_SIGNOUT_PERTH;
}

/** The rows gate duty has not been told about yet — today's, still open. */
export function digestRows<T extends OpenSignIn>(rows: readonly T[], today: string): T[] {
  return rows.filter((r) => r.signin_date === today && r.signout_digest_at == null);
}

/** The evening list for gate duty: who is still signed in, and what to do about it. */
export function gateDigest(names: readonly string[], jobCode: string): { title: string; body: string } {
  const shown = names.slice(0, 5);
  const more = names.length - shown.length;
  return {
    title: `${names.length} still signed in — ${jobCode}`,
    body: `${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}. Sign ${names.length === 1 ? 'them' : 'each'} out with the time they left.`,
  };
}
