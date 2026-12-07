import { TICKET_LABEL, TICKET_TYPES, type TicketType } from '../crew/tickets.ts';

/**
 * Signing up, and keeping your own details (README R197), as facts: what a person is asked for, what is refused
 * before anything reaches the database, and what an update actually changes. Pure and node-tested — the public
 * route, the signed-in route, the forms and the office's approval card all read these. The database has the last
 * word (migration 20261209100000); this is the half that answers on the screen.
 *
 * Two rules worth saying out loud:
 *   - "Nothing medical" is an answer, not a blank. The form asks, and a No is kept as NONE_DECLARED, so the
 *     supervisor reading it in an emergency can tell "said there is nothing" from "was never asked".
 *   - A blank in an update never clears what the record holds. A person changes a detail by giving the new one.
 */
export const MAX_TICKETS = 12;
export const NONE_DECLARED = 'None declared';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface TicketInput {
  type: TicketType;
  number: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  /** For "Other": what the ticket is. */
  notes: string | null;
}

export interface PersonDetails {
  phone: string | null;
  emergencyContact: string | null;
  dateOfBirth: string | null;
  address: string | null;
  medical: string | null;
}

export interface SignupInput extends PersonDetails {
  name: string;
  email: string;
  phone: string;
  /** Who employs them when it is not the company itself; null = the company's own. */
  employer: string | null;
  tickets: TicketInput[];
}

export interface UpdateInput extends PersonDetails { tickets: TicketInput[] }

type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').trim().slice(0, max) : '');
const line = (v: unknown, max: number): string => str(v, max).replace(/\s+/g, ' ');
const orNull = (s: string): string | null => (s ? s : null);

/** A real calendar day, written YYYY-MM-DD. */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Whole years between a date of birth and a day. */
export function ageOn(dateOfBirth: string, today: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Enough digits to be a phone number; spaces, brackets and a leading + are fine. */
export function phoneProblem(phone: string): string | null {
  if (!phone) return 'Your mobile number, please.';
  if (!/^[+\d][\d\s()-]*$/.test(phone) || phone.replace(/\D/g, '').length < 8) return 'That mobile number does not look right.';
  return null;
}

export function ticketLabel(type: string, notes?: string | null): string {
  if (type === 'other') return notes ? `Other — ${notes}` : 'Other';
  return TICKET_LABEL[type as TicketType] ?? type;
}

export function cleanTickets(raw: unknown, today: string): Checked<TicketInput[]> {
  if (raw == null) return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, reason: 'The tickets did not come through. Try again.' };
  if (raw.length > MAX_TICKETS) return { ok: false, reason: `${MAX_TICKETS} tickets is the most one form carries — the office can add the rest.` };
  const out: TicketInput[] = [];
  for (const item of raw) {
    const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const type = (TICKET_TYPES as readonly string[]).includes(r.type as string) ? (r.type as TicketType) : null;
    if (!type) return { ok: false, reason: 'Pick which ticket each one is.' };
    const notes = orNull(line(r.notes, 120));
    const label = ticketLabel(type, notes);
    if (type === 'other' && !notes) return { ok: false, reason: 'Say what the "Other" ticket is.' };
    const issuedOn = r.issuedOn ? (isDay(r.issuedOn) ? r.issuedOn : '') : null;
    const expiresOn = r.expiresOn ? (isDay(r.expiresOn) ? r.expiresOn : '') : null;
    if (issuedOn === '' || expiresOn === '') return { ok: false, reason: `${label}: that date does not look right.` };
    if (issuedOn && issuedOn > today) return { ok: false, reason: `${label}: the issue date is in the future.` };
    if (issuedOn && expiresOn && expiresOn < issuedOn) return { ok: false, reason: `${label}: it expires before it was issued.` };
    out.push({ type, number: orNull(line(r.number, 60)), issuedOn, expiresOn, notes });
  }
  return { ok: true, value: out };
}

/** The details every form carries. `needAll` is the sign-up: date of birth and address are asked for there. */
function cleanDetails(r: Record<string, unknown>, today: string, needAll: boolean): Checked<PersonDetails> {
  const phone = line(r.phone, 40);
  const phoneBad = phoneProblem(phone);
  if (phoneBad) return { ok: false, reason: phoneBad };
  const emergencyContact = line(r.emergencyContact, 160);
  if (emergencyContact.length < 5) return { ok: false, reason: 'Who should we call in an emergency? Their name and number.' };
  if (emergencyContact.replace(/\D/g, '').length < 8) return { ok: false, reason: 'Add a phone number for your emergency contact.' };
  const dob = r.dateOfBirth ? (isDay(r.dateOfBirth) ? r.dateOfBirth : '') : null;
  if (dob === '') return { ok: false, reason: 'That date of birth does not look right.' };
  if (needAll && !dob) return { ok: false, reason: 'Your date of birth, please.' };
  if (dob) {
    const age = ageOn(dob, today);
    if (dob > today || age < 14 || age > 100) return { ok: false, reason: 'That date of birth does not look right.' };
  }
  const address = str(r.address, 300).replace(/\n{2,}/g, '\n');
  if (needAll && address.length < 6) return { ok: false, reason: 'Your home address, please.' };
  // The medical question is answered, not skipped: No is kept as "None declared".
  const medicalText = str(r.medical, 1000);
  if (r.hasMedical !== true && r.hasMedical !== false) return { ok: false, reason: 'Answer the medical question — No is an answer.' };
  if (r.hasMedical && medicalText.length < 2) return { ok: false, reason: 'Say what a supervisor should know, or answer No.' };
  return {
    ok: true,
    value: { phone, emergencyContact, dateOfBirth: dob, address: orNull(address), medical: r.hasMedical ? medicalText : NONE_DECLARED },
  };
}

export function validateSignup(input: unknown, today: string): Checked<SignupInput> {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const name = line(r.name, 80);
  if (name.length < 3 || !/\S\s+\S/.test(name)) return { ok: false, reason: 'Your first and last name, as on your tickets.' };
  const email = line(r.email, 160).toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, reason: 'An email address you can open on your phone — it is how you sign in.' };
  const details = cleanDetails(r, today, true);
  if (!details.ok) return details;
  if (r.ownEmployee !== true && r.ownEmployee !== false) return { ok: false, reason: 'Say who you work for.' };
  const employer = r.ownEmployee ? null : orNull(line(r.employer, 100));
  if (!r.ownEmployee && !employer) return { ok: false, reason: 'Name the company you work for.' };
  const tickets = cleanTickets(r.tickets, today);
  if (!tickets.ok) return tickets;
  return { ok: true, value: { name, email, employer, ...details.value, phone: details.value.phone as string, tickets: tickets.value } };
}

export function validateUpdate(input: unknown, today: string): Checked<UpdateInput> {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const details = cleanDetails(r, today, false);
  if (!details.ok) return details;
  const tickets = cleanTickets(r.tickets, today);
  if (!tickets.ok) return tickets;
  return { ok: true, value: { ...details.value, tickets: tickets.value } };
}

export type DetailField = 'phone' | 'emergencyContact' | 'dateOfBirth' | 'address' | 'medical';
export const DETAIL_LABEL: Record<DetailField, string> = {
  phone: 'Mobile',
  emergencyContact: 'Emergency contact',
  dateOfBirth: 'Date of birth',
  address: 'Address',
  medical: 'Medical',
};
const FIELDS: DetailField[] = ['phone', 'emergencyContact', 'dateOfBirth', 'address', 'medical'];
const same = (a: string | null, b: string | null) => (a ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === (b ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export interface Change { field: DetailField; label: string; was: string | null; now: string }

/**
 * What an update changes on the record. A blank asked-for value changes nothing — the record is never cleared
 * by leaving a box empty — and a value that already matches is not a change.
 */
export function changes(current: PersonDetails, asked: PersonDetails): Change[] {
  const out: Change[] = [];
  for (const f of FIELDS) {
    const now = asked[f];
    if (!now || same(current[f], now)) continue;
    out.push({ field: f, label: DETAIL_LABEL[f], was: current[f] ?? null, now });
  }
  return out;
}

/** An update worth sending: it changes a detail or brings a ticket. */
export function updateIsEmpty(current: PersonDetails, asked: UpdateInput): boolean {
  return changes(current, asked).length === 0 && asked.tickets.length === 0;
}

const KEY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
/** A key nobody guesses: the email confirmation link and the photograph uploads of a sign-up are opened with one. */
export function newKey(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return Array.from(random(32), (b) => KEY_ALPHABET[b % KEY_ALPHABET.length]).join('');
}

export type RequestStatus = 'pending' | 'approved' | 'declined' | 'withdrawn';
export const STATUS_LABEL: Record<RequestStatus, string> = {
  pending: 'Waiting for the office',
  approved: 'Approved',
  declined: 'Declined',
  withdrawn: 'Withdrawn',
};
