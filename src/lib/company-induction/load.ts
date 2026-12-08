import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { BUCKET, type AssignmentStatus, type DraftSection, type PersonRow } from './model';

/**
 * Reading the company induction (README R198), under the caller's own session: the office's view (the draft with
 * its answers, the issued version, who has done it) and the person's (the issued slides and questions — never an
 * answer — and how far they have got). Every read here fails soft: a database that does not have the tables yet
 * says "not set up", it does not take the Inductions page down with it.
 */

export interface InductionHead {
  id: string;
  version: number;
  title: string;
  status: 'draft' | 'issued' | 'superseded' | 'withdrawn';
  pageCount: number;
  issuedAt: string | null;
  withdrawnAt: string | null;
  withdrawnReason: string | null;
}

export interface OfficeDraft extends InductionHead {
  pages: string[];
  deckPath: string | null;
  /** Signed for the hour, in slide order; '' where a link could not be made. */
  pageUrls: string[];
  sections: DraftSection[];
}

export interface OfficeInduction {
  ready: boolean;
  issued: (InductionHead & { sections: number; questions: number }) | null;
  draft: OfficeDraft | null;
  /** The newest version that is neither a draft nor issued — shown when nothing is in force. */
  last: InductionHead | null;
  people: PersonRow[];
}

type Row = { id: string; version: number; title: string; status: InductionHead['status']; deck_path: string | null; pages: string[] | null; issued_at: string | null; withdrawn_at: string | null; withdrawn_reason: string | null };
type SectionRow = { id: string; induction_id: string; seq: number; title: string; last_page: number };
type QuestionRow = { id: string; section_id: string; seq: number; prompt: string; options: string[] };

const head = (r: Row): InductionHead => ({
  id: r.id, version: r.version, title: r.title, status: r.status, pageCount: (r.pages ?? []).length,
  issuedAt: r.issued_at, withdrawnAt: r.withdrawn_at, withdrawnReason: r.withdrawn_reason,
});

async function signPages(supabase: SupabaseClient, pages: string[], seconds: number): Promise<string[]> {
  if (pages.length === 0) return [];
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(pages, seconds);
  const byPath = new Map<string, string>();
  for (const s of data ?? []) if (s.path && s.signedUrl) byPath.set(s.path, s.signedUrl);
  return pages.map((p) => byPath.get(p) ?? '');
}

async function sectionsOf(supabase: SupabaseClient, inductionId: string): Promise<{ sections: SectionRow[]; questions: QuestionRow[] }> {
  const { data: sections } = await supabase.from('company_induction_sections').select('id, induction_id, seq, title, last_page').eq('induction_id', inductionId).order('seq');
  const ids = ((sections ?? []) as SectionRow[]).map((s) => s.id);
  // Never `select *` here: correct_index is column-locked, and asking for it is refused for everyone.
  const { data: questions } = ids.length
    ? await supabase.from('company_induction_questions').select('id, section_id, seq, prompt, options').in('section_id', ids).order('seq')
    : { data: [] };
  return { sections: (sections ?? []) as SectionRow[], questions: (questions ?? []) as QuestionRow[] };
}

export async function loadOfficeInduction(supabase: SupabaseClient, orgId: string): Promise<OfficeInduction> {
  const empty: OfficeInduction = { ready: false, issued: null, draft: null, last: null, people: [] };
  const { data, error } = await supabase
    .from('company_inductions')
    .select('id, version, title, status, deck_path, pages, issued_at, withdrawn_at, withdrawn_reason')
    .eq('org_id', orgId)
    .order('version', { ascending: false });
  if (error) return empty;
  const rows = (data ?? []) as Row[];
  const draftRow = rows.find((r) => r.status === 'draft') ?? null;
  const issuedRow = rows.find((r) => r.status === 'issued') ?? null;
  const lastRow = rows.find((r) => r.status === 'superseded' || r.status === 'withdrawn') ?? null;

  let draft: OfficeDraft | null = null;
  if (draftRow) {
    const [{ sections, questions }, { data: key }, pageUrls] = await Promise.all([
      sectionsOf(supabase, draftRow.id),
      supabase.rpc('company_induction_answer_key', { p_induction: draftRow.id }),
      signPages(supabase, draftRow.pages ?? [], 3600),
    ]);
    const right = new Map(((key ?? []) as Array<{ question_id: string; correct_index: number | null }>).map((k) => [k.question_id, k.correct_index]));
    draft = {
      ...head(draftRow), pages: draftRow.pages ?? [], deckPath: draftRow.deck_path, pageUrls,
      sections: sections.map((s) => ({
        title: s.title, last_page: s.last_page,
        questions: questions.filter((q) => q.section_id === s.id).map((q) => ({ prompt: q.prompt, options: q.options ?? [], correct_index: right.get(q.id) ?? null })),
      })),
    };
  }

  let issued: OfficeInduction['issued'] = null;
  if (issuedRow) {
    const { sections, questions } = await sectionsOf(supabase, issuedRow.id);
    issued = { ...head(issuedRow), sections: sections.length, questions: questions.length };
  }

  const { data: people } = await supabase.rpc('company_induction_people', { p_org: orgId });
  return {
    ready: true, issued, draft, last: issuedRow ? null : lastRow ? head(lastRow) : null,
    people: ((people ?? []) as PersonRow[]).map((p) => ({ ...p, roles: p.roles ?? [], jobs: p.jobs ?? [], tries: p.tries ?? 0, sections_passed: p.sections_passed ?? 0 })),
  };
}

// ── The person's view ────────────────────────────────────────────────────────

export interface SitSection {
  id: string;
  title: string;
  last_page: number;
  questions: Array<{ id: string; prompt: string; options: string[] }>;
}

export interface MyInduction {
  orgId: string;
  orgName: string;
  /** Where this person stands; null = it has not been sent to them. */
  status: AssignmentStatus | null;
  passedAt: string | null;
  decidedAt: string | null;
  /** The version in force now, with its slides signed for six hours — long enough to sit it in one go. */
  induction: { id: string; version: number; title: string; pageUrls: string[]; sections: SitSection[] } | null;
  /** Sections of the version in force this person has already passed. */
  passed: string[];
}

/**
 * The induction this person is looking at: the company where one is waiting for them, else the company where they
 * have a record of one, else the first of their companies that has one in force. Null when none of their
 * companies has anything to show.
 */
export async function loadMyInduction(supabase: SupabaseClient, userId: string, orgs: Array<{ id: string; name: string }>): Promise<MyInduction | null> {
  if (orgs.length === 0) return null;
  const orgIds = orgs.map((o) => o.id);
  const [{ data: mine, error: mineError }, { data: live, error: liveError }] = await Promise.all([
    supabase.from('company_induction_assignments').select('org_id, status, passed_at, decided_at, sent_at').eq('user_id', userId).in('org_id', orgIds).order('sent_at'),
    supabase.from('company_inductions').select('id, org_id, version, title, pages').eq('status', 'issued').in('org_id', orgIds),
  ]);
  if (mineError || liveError) return null;
  const assignments = (mine ?? []) as Array<{ org_id: string; status: AssignmentStatus; passed_at: string | null; decided_at: string | null }>;
  const issued = (live ?? []) as Array<{ id: string; org_id: string; version: number; title: string; pages: string[] | null }>;
  const hasLive = (orgId: string) => issued.some((i) => i.org_id === orgId);
  const chosen =
    assignments.find((a) => a.status === 'pending' && hasLive(a.org_id))?.org_id ??
    assignments[0]?.org_id ??
    issued[0]?.org_id ??
    null;
  if (!chosen) return null;
  const org = orgs.find((o) => o.id === chosen);
  if (!org) return null;
  const assignment = assignments.find((a) => a.org_id === chosen) ?? null;
  const row = issued.find((i) => i.org_id === chosen) ?? null;

  let induction: MyInduction['induction'] = null;
  let passed: string[] = [];
  if (row) {
    const [{ sections, questions }, pageUrls, { data: tries }] = await Promise.all([
      sectionsOf(supabase, row.id),
      signPages(supabase, row.pages ?? [], 6 * 3600),
      supabase.from('company_induction_attempts').select('section_id').eq('user_id', userId).eq('induction_id', row.id).eq('passed', true),
    ]);
    induction = {
      id: row.id, version: row.version, title: row.title, pageUrls,
      sections: sections.map((s) => ({
        id: s.id, title: s.title, last_page: s.last_page,
        questions: questions.filter((q) => q.section_id === s.id).map((q) => ({ id: q.id, prompt: q.prompt, options: q.options ?? [] })),
      })),
    };
    passed = [...new Set(((tries ?? []) as Array<{ section_id: string }>).map((t) => t.section_id))];
  }
  return {
    orgId: org.id, orgName: org.name, status: assignment?.status ?? null,
    passedAt: assignment?.passed_at ?? null, decidedAt: assignment?.decided_at ?? null, induction, passed,
  };
}
