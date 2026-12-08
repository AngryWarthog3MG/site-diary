/**
 * The link in the induction email signs the person in (README R198).
 *
 * A new person has no password, and the app's own sign-in link lasts an hour and is spent by the first thing that
 * opens it — a mail scanner, as often as not. So the email carries the app's own token instead: who it is for,
 * which company, and when it lapses, signed with a key only the server holds. Nothing is stored. The route that
 * takes it (`/auth/induction`) honours it only while that person's induction is still WAITING — the moment they
 * pass, or the office takes it back, the link is dead whatever its date — and then signs them in by minting an
 * ordinary sign-in link and spending it on the spot.
 *
 * It gives nothing the mailbox did not already give: anyone who can read that inbox can already ask the login page
 * for a link. Pure and node-tested; the secret is handed in, never read here.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const LINK_DAYS = 14;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sign = (payload: string, secret: string) =>
  createHmac('sha256', `kbl-induction-link:v1:${secret}`).update(payload).digest('base64url');

/** The token for one person's induction. `expires` is seconds since the epoch. */
export function inductionToken(input: { userId: string; orgId: string; expires: number }, secret: string): string {
  const payload = Buffer.from(`${input.userId}.${input.orgId}.${Math.floor(input.expires)}`, 'utf8').toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

/** Who a token is for — or null when it is not ours, has been altered, or has lapsed. */
export function readInductionToken(token: unknown, secret: string, nowSeconds: number): { userId: string; orgId: string } | null {
  if (typeof token !== 'string' || token.length > 400 || !secret) return null;
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const want = Buffer.from(sign(payload, secret));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const [userId, orgId, exp] = Buffer.from(payload, 'base64url').toString('utf8').split('.');
  if (!UUID.test(userId ?? '') || !UUID.test(orgId ?? '') || !/^\d{9,11}$/.test(exp ?? '')) return null;
  if (Number(exp) < nowSeconds) return null;
  return { userId, orgId };
}

export const linkExpiry = (nowSeconds: number) => nowSeconds + LINK_DAYS * 24 * 3600;
