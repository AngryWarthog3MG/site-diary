/**
 * What the Assets screens say about a thing, in one line each (README R202):
 * does it need a check, who has it, which jobs a machine is on, and which of
 * the four lists it falls in. Pure, node-tested, relative imports.
 *
 * No rule of its own: an asset's checks are `model.ts`'s verdict, and a
 * machine's own inspection and registration are `plant/inspections.ts`'s —
 * the same answers the machine's page and What's due give. Before this the
 * register said "Nothing set" over a machine with an inspection on record.
 */
import { REGISTRATION_LABEL, nextInspection, registrationStatus, type PlantFacts, type RecordFacts } from '../plant/inspections.ts';
import { custodySays, dateStatus, sortVerdicts, type AssetClass, type AssetVerdict, type DueStatus, ASSET_CLASSES } from './model.ts';

export interface MachineFacts extends PlantFacts {
  records: RecordFacts[];
  /** The codes of the jobs whose plant list it is on, as far as this person may see. */
  jobs: string[];
}

export interface CheckLine {
  /** What it is: "Test and tag", "Inspection", "Registration". Null when nothing is set. */
  label: string | null;
  /** "Overdue — was due 12/03/2026", "Due 03/12/2026", "No checks set". */
  text: string;
  status: DueStatus;
  due: string | null;
}

const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const hours = (n: number) => `${n.toLocaleString('en-AU', { maximumFractionDigits: 1 })} h`;
const RANK: Record<DueStatus, number> = { overdue: 0, due_soon: 1, upcoming: 2, none: 3 };

/** A machine's own clocks: the reg. 213 inspection and, where it must be registered, its registration (s. 42). */
export function machineChecks(m: MachineFacts, today: string): CheckLine[] {
  const out: CheckLine[] = [];
  const insp = nextInspection(m, m.records);
  if (insp.state === 'never_inspected') out.push({ label: 'Inspection', text: 'None on record', status: 'overdue', due: null });
  if (insp.state === 'scheduled') {
    const status = dateStatus(insp.due, today);
    out.push({ label: 'Inspection', text: status === 'overdue' ? `Overdue — was due ${day(insp.due)}` : `Due ${day(insp.due)}`, status, due: insp.due });
  }
  const reg = registrationStatus(m, today);
  if (reg === 'missing' || reg === 'expired') out.push({ label: 'Registration', text: `${REGISTRATION_LABEL[reg]} — not to be used`, status: 'overdue', due: m.registration_expires_on });
  else if (m.registration_required && m.registration_expires_on) {
    out.push({ label: 'Registration', text: `Expires ${day(m.registration_expires_on)}`, status: reg === 'expiring' ? 'due_soon' : 'upcoming', due: m.registration_expires_on });
  }
  return out;
}

/** The one thing to say about its checks: the worst of them, then the nearest. */
export function checkLine(v: AssetVerdict, machine: MachineFacts | null, today: string): CheckLine {
  const lines: CheckLine[] = v.profiles.map((s) => {
    const byHours = s.dueAt != null && (s.due == null || (s.status === 'overdue' && s.due >= today));
    const when = byHours ? `at ${hours(s.dueAt as number)}` : s.due ? day(s.due) : '';
    return { label: s.profile.label, text: s.status === 'overdue' ? `Overdue — was due ${when}` : `Due ${when}`, status: s.status, due: s.due };
  });
  if (machine) lines.push(...machineChecks(machine, today));
  if (lines.length === 0) return { label: null, text: 'No checks set', status: 'none', due: null };
  return lines.sort((a, b) => RANK[a.status] - RANK[b.status] || (a.due ?? '9999').localeCompare(b.due ?? '9999'))[0];
}

export interface BoardRow { v: AssetVerdict; check: CheckLine; machine: MachineFacts | null; onJob: boolean; needsCheck: boolean; lateBack: boolean }

export type BoardView = 'all' | 'job' | 'check' | 'out';

export function boardRows(verdicts: readonly AssetVerdict[], machines: Readonly<Record<string, MachineFacts>>, onJob: ReadonlySet<string>, today: string): BoardRow[] {
  return sortVerdicts(verdicts).map((v) => {
    const machine = v.asset.plant_id ? machines[v.asset.plant_id] ?? null : null;
    const check = v.asset.active ? checkLine(v, machine, today) : { label: null, text: 'Retired', status: 'none' as const, due: null };
    return {
      v, machine, check,
      onJob: onJob.has(v.asset.id),
      needsCheck: check.status === 'overdue' || check.status === 'due_soon',
      lateBack: custodySays(v.custody, today).tone === 'bad',
    };
  });
}

/** The four lists at the top of the page. Retired things are in none of them. */
export function inView(r: BoardRow, view: BoardView): boolean {
  if (!r.v.asset.active) return false;
  if (view === 'job') return r.onJob;
  if (view === 'check') return r.needsCheck || r.lateBack;
  if (view === 'out') return r.v.custody != null;
  return true;
}

export function countViews(rows: readonly BoardRow[]): Record<BoardView, number> {
  const n = (view: BoardView) => rows.filter((r) => inView(r, view)).length;
  return { all: n('all'), job: n('job'), check: n('check'), out: n('out') };
}

/** Under a heading per type, in the types' own order, what needs doing first within each. */
export function byType(rows: readonly BoardRow[]): Array<{ type: AssetClass; rows: BoardRow[] }> {
  return ASSET_CLASSES.map((type) => ({
    type,
    rows: rows.filter((r) => r.v.asset.asset_class === type).sort((a, b) => Math.min(RANK[a.check.status], 2) - Math.min(RANK[b.check.status], 2)),
  })).filter((g) => g.rows.length > 0);
}
