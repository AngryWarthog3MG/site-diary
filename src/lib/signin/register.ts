/**
 * The day's sign-in register, as facts: who is on site now, who has left,
 * and how a time prints. Pure, so the screen, the PDF and the Home line
 * agree without asking the database twice.
 */

export const PERSON_KINDS = ['crew', 'subcontractor', 'visitor', 'delivery'] as const;
export type PersonKind = (typeof PERSON_KINDS)[number];

export const KIND_LABEL: Record<PersonKind, string> = {
  crew: 'Crew',
  subcontractor: 'Subcontractor',
  visitor: 'Visitor',
  delivery: 'Delivery',
};

export interface SignInRow {
  id: string;
  person_name: string;
  company: string | null;
  person_kind: PersonKind;
  inducted: boolean | null;
  signed_in_at: string;
  signed_in_on_device_at: string;
  signed_out_at: string | null;
  signed_out_on_device_at: string | null;
  /** The time they left, stated by whoever signed them out (README R196). Absent or null: the tap is the time. */
  signed_out_stated_at?: string | null;
}

/** "07:12" in AWST from an ISO instant. Perth has no daylight saving; +8 is fixed. */
export function awstClock(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const d = new Date(t + 480 * 60000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** The phone's time is the event; the arrival is only noted when it disagrees. */
export function eventClock(onDevice: string | null | undefined, arrival: string | null | undefined): string {
  if (!onDevice) return awstClock(arrival);
  if (!arrival) return awstClock(onDevice);
  if (Math.abs(Date.parse(onDevice) - Date.parse(arrival)) < 2 * 60 * 1000) return awstClock(arrival);
  return `${awstClock(onDevice)} (sent ${awstClock(arrival)})`;
}

export interface DaySplit<T extends SignInRow> {
  onSite: T[];
  left: T[];
}

/** Who is still on site and who has gone, each in the order they arrived. */
export function splitDay<T extends SignInRow>(rows: readonly T[]): DaySplit<T> {
  const byArrival = (a: T, b: T) => a.signed_in_on_device_at.localeCompare(b.signed_in_on_device_at);
  return {
    onSite: rows.filter((r) => r.signed_out_at == null).sort(byArrival),
    left: rows.filter((r) => r.signed_out_at != null).sort(byArrival),
  };
}

/**
 * When they left, or null while still on site: the time stated at the sign-out where one was
 * given (README R196), else the phone's clock at the tap, else the server's arrival.
 */
export function leftAt(row: Pick<SignInRow, 'signed_out_at' | 'signed_out_on_device_at' | 'signed_out_stated_at'>): string | null {
  if (!row.signed_out_at) return null;
  return row.signed_out_stated_at ?? row.signed_out_on_device_at ?? row.signed_out_at;
}

/** True when the leaving time was said by whoever signed them out, not read off the tap. */
export function leftAtStated(row: Pick<SignInRow, 'signed_out_at' | 'signed_out_stated_at'>): boolean {
  return Boolean(row.signed_out_at && row.signed_out_stated_at);
}

/** How the leaving time prints: the stated time as it was given, or the tap's as an event. */
export function outClock(row: SignInRow): string {
  if (!row.signed_out_at) return '—';
  return row.signed_out_stated_at ? awstClock(row.signed_out_stated_at) : eventClock(row.signed_out_on_device_at, row.signed_out_at);
}

/**
 * When the sign-out was recorded, for a row whose leaving time was stated: the tap's clock, with its
 * day when that is not the sign-in's day ("21:47", "07:15 on 09/12"). Arithmetic, PDF-safe.
 */
export function recordedAt(row: Pick<SignInRow, 'signed_out_at' | 'signed_out_on_device_at'>, signinDate: string): string {
  const iso = row.signed_out_on_device_at ?? row.signed_out_at;
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '—';
  const day = new Date(t + 480 * 60000).toISOString().slice(0, 10);
  return day === signinDate ? awstClock(iso) : `${awstClock(iso)} on ${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** Hours between in and out, to the quarter hour, or null while still on site. */
export function hoursOnSite(row: SignInRow): number | null {
  const out = leftAt(row);
  if (!out) return null;
  const mins = (Date.parse(out) - Date.parse(row.signed_in_on_device_at)) / 60000;
  if (!Number.isFinite(mins) || mins < 0 || mins > 24 * 60) return null;
  return Math.round(mins / 15) / 4;
}

/**
 * From this clock on, a tap on someone else's sign-out is not taken as the time they left
 * (README R196): the gate asks. Eleven of forty-four supervisor sign-outs in four weeks were
 * tapped between 8 pm and 11 pm and read as fourteen-hour days.
 */
export const LATE_SIGNOUT_PERTH = '18:00';

/** Whether signing someone else out must ask when they left: an earlier day's row, or late today. */
export function mustAskLeavingTime(rowDate: string, today: string, clockNow: string, late: string = LATE_SIGNOUT_PERTH): boolean {
  if (rowDate < today) return true;
  return rowDate === today && clockNow >= late;
}

/** A clock on the sign-in's day, in Perth, as an instant. Null when it is not a clock. */
export function statedInstant(date: string, hhmm: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm)) return null;
  const t = Date.parse(`${date}T${hhmm}:00+08:00`);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * Why a stated leaving time cannot stand, or null when it can — the screen's half of the
 * sign-out trigger's rules; the database wins. The clock is on the day they signed in.
 */
export function leavingTimeProblem(row: Pick<SignInRow, 'signed_in_on_device_at'>, date: string, hhmm: string, now: Date = new Date()): string | null {
  const at = statedInstant(date, hhmm);
  if (!at) return 'Give the time they left, as hours and minutes.';
  if (Date.parse(at) <= Date.parse(row.signed_in_on_device_at)) return `That is not after they signed in at ${awstClock(row.signed_in_on_device_at)}.`;
  if (Date.parse(at) > now.getTime() + 60_000) return 'That time has not happened yet.';
  return null;
}
