/**
 * The company induction (README R198): a slideshow in sections with questions after each, sat in the app.
 *
 * Pure, dependency-free and node-tested. `draftProblems` is the TypeScript half of `app.company_induction_problems`
 * — the same sentences, in the same order — so the office sees what is missing as they type; the database decides
 * when it is issued. Nothing here knows a right answer for anyone but the office: the people sitting the induction
 * are never sent `correct_index`, and the grader (`answer_induction_section`) lives in the database.
 */

export const MAX_PAGES = 300;
export const MAX_OPTIONS = 6;
export const BUCKET = 'company-inductions';

export interface DraftQuestion { prompt: string; options: string[]; correct_index: number | null }
export interface DraftSection { title: string; last_page: number; questions: DraftQuestion[] }

const blank = (s: string | null | undefined) => !s || s.trim().length === 0;

/** What is still missing before a draft can be issued. Empty means it can be. */
export function draftProblems(pageCount: number, sections: DraftSection[]): string[] {
  const out: string[] = [];
  if (pageCount === 0) out.push('Upload the slides.');
  let prev = 0;
  sections.forEach((s, i) => {
    const n = i + 1;
    const name = blank(s.title) ? `Section ${n}` : `“${s.title.trim()}”`;
    if (blank(s.title)) out.push(`Section ${n} needs a name.`);
    if (s.last_page <= prev) out.push(`${name} must end after the section before it.`);
    else if (pageCount > 0 && s.last_page > pageCount) out.push(`${name} ends on slide ${s.last_page} but there are only ${pageCount}.`);
    prev = Math.max(prev, s.last_page);
    if (s.questions.length === 0) out.push(`${name} has no questions.`);
    s.questions.forEach((q, j) => {
      const at = `${name}, question ${j + 1}`;
      if (blank(q.prompt)) out.push(`${at}: write the question.`);
      if (q.options.length < 2) out.push(`${at}: give at least two answers to choose from.`);
      else if (q.options.some(blank)) out.push(`${at}: an answer is blank.`);
      if (q.correct_index === null || q.correct_index >= q.options.length) out.push(`${at}: mark the right answer.`);
    });
  });
  if (sections.length === 0) out.push('Mark where each section ends.');
  else if (pageCount > 0 && prev < pageCount) out.push(`The last section must end on the last slide (${pageCount}).`);
  return out;
}

export interface SlideRange { from: number; to: number }

/**
 * The slides each section shows, 1-based and inclusive: a section runs from the slide after the one before it
 * ended on, to its own last. A section that ends where the last one did (a draft half-marked) shows nothing.
 */
export function sectionRanges(sections: Array<{ last_page: number }>): SlideRange[] {
  let prev = 0;
  return sections.map((s) => {
    const r = { from: prev + 1, to: Math.max(s.last_page, prev) };
    prev = Math.max(prev, s.last_page);
    return r;
  });
}

export const slidesIn = (r: SlideRange) => Math.max(0, r.to - r.from + 1);

/** What the save sends: text trimmed, a section's end at least 1, the right answer kept only where it points at one. */
export function tidyDraft(sections: DraftSection[]): DraftSection[] {
  return sections.map((s) => ({
    title: s.title.trim(),
    last_page: Math.max(1, Math.floor(Number.isFinite(s.last_page) ? s.last_page : 1)),
    questions: s.questions.map((q) => ({
      prompt: q.prompt.trim(),
      options: q.options.map((o) => o.trim()),
      correct_index: q.correct_index !== null && q.correct_index >= 0 && q.correct_index < q.options.length ? q.correct_index : null,
    })),
  }));
}

export type FileResult = { ok: true; title: string | null; slides: number | null; sections: DraftSection[] } | { ok: false; reason: string };

/**
 * Read a sections-and-questions file — what `scripts/induction-build.mjs` writes beside the deck:
 * `{ title, slides, sections: [{ title, last_page, questions: [{ prompt, options, correct_index }] }] }`.
 * Anything that is not that shape is refused whole rather than half-loaded.
 */
export function parseQuestionsFile(text: string): FileResult {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, reason: 'That file is not a questions file — it could not be read.' }; }
  const root = raw as { title?: unknown; slides?: unknown; sections?: unknown } | null;
  if (!root || typeof root !== 'object' || !Array.isArray(root.sections) || root.sections.length === 0) {
    return { ok: false, reason: 'That file has no sections in it.' };
  }
  const sections: DraftSection[] = [];
  for (const [i, s] of (root.sections as unknown[]).entries()) {
    const sec = s as { title?: unknown; last_page?: unknown; questions?: unknown } | null;
    if (!sec || typeof sec.title !== 'string' || typeof sec.last_page !== 'number' || !Number.isInteger(sec.last_page) || sec.last_page < 1 || !Array.isArray(sec.questions)) {
      return { ok: false, reason: `Section ${i + 1} in that file is not complete.` };
    }
    const questions: DraftQuestion[] = [];
    for (const [j, q] of (sec.questions as unknown[]).entries()) {
      const qu = q as { prompt?: unknown; options?: unknown; correct_index?: unknown } | null;
      const options = qu && Array.isArray(qu.options) ? qu.options : null;
      if (!qu || typeof qu.prompt !== 'string' || !options || options.length > MAX_OPTIONS || !options.every((o) => typeof o === 'string')) {
        return { ok: false, reason: `Section ${i + 1}, question ${j + 1} in that file is not complete.` };
      }
      const c = qu.correct_index;
      questions.push({ prompt: qu.prompt, options: options as string[], correct_index: typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < options.length ? c : null });
    }
    sections.push({ title: sec.title, last_page: sec.last_page, questions });
  }
  return {
    ok: true,
    title: typeof root.title === 'string' && root.title.trim() ? root.title.trim() : null,
    slides: typeof root.slides === 'number' && Number.isInteger(root.slides) ? root.slides : null,
    sections: tidyDraft(sections),
  };
}

// ── The person sitting it ────────────────────────────────────────────────────

export interface Progress {
  /** Sections passed, of the induction as it is issued now. */
  done: number;
  total: number;
  /** The first section not yet passed — where they pick up; null when every section is passed. */
  next: number | null;
  /** Every section passed: only the declaration is left. */
  allPassed: boolean;
}

export function progress(sectionIds: string[], passed: Iterable<string>): Progress {
  const got = new Set(passed);
  const next = sectionIds.findIndex((id) => !got.has(id));
  const done = sectionIds.filter((id) => got.has(id)).length;
  return { done, total: sectionIds.length, next: next === -1 ? null : next, allPassed: sectionIds.length > 0 && next === -1 };
}

/** The questions open only once every slide of the section has been on the screen. */
export function slidesSeen(range: SlideRange, seen: Iterable<number>): boolean {
  const got = new Set(seen);
  for (let p = range.from; p <= range.to; p += 1) if (!got.has(p)) return false;
  return true;
}

/** Every question answered — the grader refuses anything less. */
export const allAnswered = (answers: Array<number | null>, questions: number) =>
  answers.length === questions && answers.every((a) => a !== null && a >= 0);

// ── The office's list ────────────────────────────────────────────────────────

export type AssignmentStatus = 'pending' | 'passed' | 'in_person' | 'cancelled';
export type PersonState = AssignmentStatus | 'not_sent';

export interface PersonRow {
  user_id: string;
  full_name: string | null;
  email: string | null;
  roles: string[];
  jobs: string[];
  status: AssignmentStatus | null;
  sent_at: string | null;
  notified_at: string | null;
  passed_at: string | null;
  version: number | null;
  typed_name: string | null;
  reason: string | null;
  decided_at: string | null;
  tries: number;
  sections_passed: number;
}

export const personState = (row: Pick<PersonRow, 'status'>): PersonState => row.status ?? 'not_sent';

export const STATE_LABEL: Record<PersonState, string> = {
  passed: 'Passed',
  in_person: 'Done in person',
  pending: 'Sent — not done',
  cancelled: 'Taken back',
  not_sent: 'Not sent',
};

/** An admin is never held at the door; everyone else with one waiting is. */
export const heldAtDoor = (row: Pick<PersonRow, 'status' | 'roles'>) => row.status === 'pending' && !row.roles.includes('admin');

export interface PeopleSummary { people: number; done: number; waiting: number; notSent: number; toSend: number }

/** `toSend` is who "Send to everyone who hasn't done it" would reach: never sent, or taken back. */
export function summarisePeople(rows: Array<Pick<PersonRow, 'status'>>): PeopleSummary {
  const s = { people: rows.length, done: 0, waiting: 0, notSent: 0, toSend: 0 };
  for (const r of rows) {
    const state = personState(r);
    if (state === 'passed' || state === 'in_person') s.done += 1;
    else if (state === 'pending') s.waiting += 1;
    else s.notSent += 1;
    if (state === 'not_sent' || state === 'cancelled') s.toSend += 1;
  }
  return s;
}

const ORDER: Record<PersonState, number> = { pending: 0, not_sent: 1, cancelled: 2, in_person: 3, passed: 4 };

/** Who still owes it first, then by name. */
export function sortPeople<T extends Pick<PersonRow, 'status' | 'full_name' | 'email'>>(rows: T[]): T[] {
  const name = (r: T) => (r.full_name ?? r.email ?? '').toLowerCase();
  return [...rows].sort((a, b) => ORDER[personState(a)] - ORDER[personState(b)] || name(a).localeCompare(name(b)));
}

// ── The files ────────────────────────────────────────────────────────────────

/**
 * Where one upload's files go: `{org}/{induction}/{stamp}-p-001.jpg`. The stamp keeps a second upload onto the
 * same draft from landing on the first one's names — a slide is never written over, the old set is removed by its
 * exact paths once the draft names the new one.
 */
export function slidePath(orgId: string, inductionId: string, stamp: string, page: number): string {
  return `${orgId}/${inductionId}/${stamp}-p-${String(page).padStart(3, '0')}.jpg`;
}
export const deckPath = (orgId: string, inductionId: string, stamp: string) => `${orgId}/${inductionId}/${stamp}-deck.pdf`;
