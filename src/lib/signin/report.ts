/**
 * The week at the gate, per person (README R196): how each sign-in was closed. Signing in was
 * never the trouble — signing out was, and it was a handful of people — so the office gets the
 * count by name rather than a general impression. Pure, Node-tested; relative imports only.
 *
 * Every count is of things recorded. A sign-in nobody closed is "never signed out" — it is not
 * given a finish. A day on the diary with no sign-in is listed as that, not as a sign-in.
 */

const norm = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/** How one sign-in ended. */
export type SignOutHow =
  | 'self'        // the person's own tap
  | 'given'       // signed out with the time they left stated (by gate duty)
  | 'other'       // someone else's tap, the time of the tap standing as the time they left
  | 'never'       // an earlier day's row, still open
  | 'on_site';    // today's row, still open — not a miss yet

export interface GateFact {
  projectId: string;
  projectCode: string;
  date: string;
  /** The name as the sheets carry it — resolved by the caller, the same way the timesheet resolves it. */
  personName: string;
  signedInAt: string;
  /** When they left: the stated time, else the tap. Null while open. */
  leftAt: string | null;
  /** True when the leaving time was stated at the sign-out. */
  stated: boolean;
  /** True when the account that signed them out carries their own name. Null when nobody has. */
  outBySelf: boolean | null;
}

export interface DiaryDay { projectId: string; projectCode: string; date: string; personName: string }

export interface PersonGateWeek {
  key: string;
  name: string;
  jobs: string[];
  signIns: number;
  self: number;
  given: number;
  other: number;
  never: number;
  onSite: number;
  /** Closed sign-ins that read as more than twelve hours — almost always a late tap, not a long day. */
  over12: number;
  /** Days this person is on a diary's labour list with no sign-in under their name on that job. */
  diaryNoGate: number;
}

export interface GateWeek {
  people: PersonGateWeek[];
  totals: Omit<PersonGateWeek, 'key' | 'name' | 'jobs'>;
}

export function howSignedOut(f: GateFact, today: string): SignOutHow {
  if (!f.leftAt) return f.date >= today ? 'on_site' : 'never';
  if (f.stated) return 'given';
  return f.outBySelf ? 'self' : 'other';
}

const hoursBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 3_600_000;

/** One row per person, the ones who most need a word first. */
export function buildGateWeek(gate: readonly GateFact[], diary: readonly DiaryDay[], today: string): GateWeek {
  const people = new Map<string, PersonGateWeek>();
  const get = (name: string): PersonGateWeek => {
    const key = norm(name);
    let p = people.get(key);
    if (!p) { p = { key, name: name.trim(), jobs: [], signIns: 0, self: 0, given: 0, other: 0, never: 0, onSite: 0, over12: 0, diaryNoGate: 0 }; people.set(key, p); }
    return p;
  };
  const atGate = new Set<string>();
  for (const f of gate) {
    if (!f.personName.trim()) continue;
    const p = get(f.personName);
    if (!p.jobs.includes(f.projectCode)) p.jobs.push(f.projectCode);
    p.signIns += 1;
    atGate.add(`${f.projectId}|${f.date}|${p.key}`);
    const how = howSignedOut(f, today);
    if (how === 'self') p.self += 1;
    else if (how === 'given') p.given += 1;
    else if (how === 'other') p.other += 1;
    else if (how === 'never') p.never += 1;
    else p.onSite += 1;
    if (f.leftAt) {
      const h = hoursBetween(f.signedInAt, f.leftAt);
      if (Number.isFinite(h) && h > 12) p.over12 += 1;
    }
  }
  // A person on the diary twice on one day and job (two rows) is one day without a sign-in, not two.
  const seen = new Set<string>();
  for (const d of diary) {
    if (!d.personName.trim() || d.date > today) continue;
    const key = `${d.projectId}|${d.date}|${norm(d.personName)}`;
    if (seen.has(key) || atGate.has(key)) continue;
    seen.add(key);
    const p = get(d.personName);
    if (!p.jobs.includes(d.projectCode)) p.jobs.push(d.projectCode);
    p.diaryNoGate += 1;
  }
  const list = [...people.values()];
  for (const p of list) p.jobs.sort();
  const missed = (p: PersonGateWeek) => p.never + p.other + p.diaryNoGate;
  list.sort((a, b) => missed(b) - missed(a) || b.over12 - a.over12 || a.name.localeCompare(b.name));
  const totals = { signIns: 0, self: 0, given: 0, other: 0, never: 0, onSite: 0, over12: 0, diaryNoGate: 0 };
  for (const p of list) for (const k of Object.keys(totals) as Array<keyof typeof totals>) totals[k] += p[k];
  return { people: list, totals };
}

/** The line above the table: what the week came to, in words. Null when the gate saw nobody. */
export function gateWeekSummary(week: GateWeek): string | null {
  const t = week.totals;
  if (t.signIns === 0 && t.diaryNoGate === 0) return null;
  const closed = t.self + t.given + t.other;
  const parts = [`${t.signIns} ${t.signIns === 1 ? 'sign-in' : 'sign-ins'}`];
  if (t.signIns > 0) parts.push(`${t.self} signed out by the person`);
  if (t.given > 0) parts.push(`${t.given} signed out with the time given`);
  if (t.other > 0) parts.push(`${t.other} signed out by someone else’s tap`);
  if (t.never > 0) parts.push(`${t.never} never signed out`);
  if (t.onSite > 0) parts.push(`${t.onSite} still on site`);
  if (t.over12 > 0) parts.push(`${t.over12} of the ${closed} closed read as over 12 hours`);
  if (t.diaryNoGate > 0) parts.push(`${t.diaryNoGate} ${t.diaryNoGate === 1 ? 'day' : 'days'} on a diary with no sign-in`);
  return parts.join(' · ');
}
