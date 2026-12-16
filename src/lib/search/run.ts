import type { SupabaseClient } from '@supabase/supabase-js';
import type { Screen } from '@/lib/roles';
import { fmtDate } from '@/lib/pdf/dates';
import { orFilter, wordsFor, type Query } from './query';
import { DOC_KIND, SOURCES, fileHref, type Hit, type Source } from './sources';

/**
 * Looking (README R204). Every place is asked at once, under the caller's own RLS. A place that does not answer is
 * named, never dropped: "nothing found" must mean it was looked for.
 */
export interface FoundGroup { key: string; label: string; hits: Hit[]; /** The page that lists them all. */ page: string; more: boolean }
export interface Found { groups: FoundGroup[]; failed: string[] }

const EACH = 6;

async function ask(supabase: SupabaseClient, s: Source, q: Query, projectId: string, orgId: string, role: string): Promise<FoundGroup | null> {
  const words = wordsFor(q.words, s.own);
  // A day was typed and this record has none: nothing here can answer it.
  if (q.date && !s.day && !s.dayAt) return null;
  let query = supabase.from(s.table).select(s.select);
  query = s.scope === 'job' ? query.eq('project_id', projectId) : query.eq('org_id', orgId);
  if (s.scope === 'both') query = query.or(`project_id.eq.${projectId},project_id.is.null`);
  if (s.jobOn) query = query.or(`project_id.eq.${projectId},project_id.is.null`, { referencedTable: s.jobOn });
  for (const [column, op, value] of s.where ?? []) query = op === 'is' ? query.is(column, value as boolean | null) : op === 'eq' ? query.eq(column, value) : query.neq(column, value);
  if (q.date && s.day) query = query.eq(s.day, q.date);
  if (q.date && s.dayAt) query = query.gte(s.dayAt, `${q.date}T00:00:00+08:00`).lte(s.dayAt, `${q.date}T23:59:59.999+08:00`);
  for (const w of words) query = query.or(orFilter(s.match, w, s.ref), s.in ? { referencedTable: s.in } : undefined);
  const { data, error } = await query.order(s.order, { ascending: Boolean(s.oldestFirst), nullsFirst: false }).limit(s.keep ? 60 : EACH + 1);
  if (error) throw new Error(error.message);
  const at = `?project=${projectId}`;
  const rows = ((data ?? []) as unknown as Array<Record<string, unknown>>).filter((r) => !s.keep || s.keep(r, role));
  const hits = rows.slice(0, EACH).map((r) => s.hit(r, at));
  return hits.length ? { key: s.key, label: s.label, hits, page: `${s.page}${at}`, more: rows.length > EACH } : null;
}

/** The marks the full-text search puts round a word it matched, taken off: the line is drawn as plain text. */
const plain = (t: unknown) => String(t ?? '').replace(/<<|>>/g, '').replace(/\s+/g, ' ').trim();

/** Inside the job's own documents: the page the words are on, opened at that page. */
async function insideDocuments(supabase: SupabaseClient, q: Query, projectId: string): Promise<FoundGroup | null> {
  const text = q.words.join(' ');
  const look = (p_plain: boolean) => supabase.rpc('document_search', { p_project_id: projectId, p_query: text, p_limit: 12, p_plain });
  let { data, error } = await look(false);
  // A code or a size the word search mangles ("AS 4419", "300mm"): looked for as it was typed.
  if (!error && !(data ?? []).length) ({ data, error } = await look(true));
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  const hits: Hit[] = [];
  for (const r of (data ?? []) as Array<{ document_id: string; title: string; kind: string; revision: string | null; page: number | null; snippet: string }>) {
    const id = `${r.document_id}-${r.page ?? ''}`;
    if (seen.has(id)) continue;
    seen.add(id);
    hits.push({ id, file: true, href: fileHref('document', r.document_id, r.page), title: `${r.title}${r.page ? `, page ${r.page}` : ''}`, sub: [plain(r.snippet).slice(0, 220), DOC_KIND[r.kind] ?? null] });
  }
  return hits.length ? { key: 'inside', label: 'Written inside the job’s documents', hits: hits.slice(0, EACH), page: `/documents?project=${projectId}`, more: hits.length > EACH } : null;
}

const FIELD: Record<string, string> = { transcript: 'What was said', 'works completed': 'Works', variation: 'Variation', dayworks: 'Dayworks', delay: 'Delay' };

/** Inside the signed diaries, current version of a day only (the `diary` views see to that). */
async function insideDiaries(supabase: SupabaseClient, q: Query, projectId: string): Promise<FoundGroup | null> {
  const { data, error } = await supabase.rpc('diary_search', { p_query: q.words.join(' '), p_project_id: projectId, p_limit: 20 });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Array<{ entry_no: string; entry_date: string; field: string; snippet: string }>;
  const days = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!days.has(r.entry_no)) days.set(r.entry_no, r);
  if (!days.size) return null;
  const { data: entries, error: failed } = await supabase.from('entries').select('id, entry_no').eq('project_id', projectId).in('entry_no', [...days.keys()]);
  if (failed) throw new Error(failed.message);
  const idOf = new Map(((entries ?? []) as Array<{ id: string; entry_no: string }>).map((e) => [e.entry_no, e.id]));
  const hits = [...days.values()].filter((r) => idOf.has(r.entry_no)).map((r): Hit => ({
    id: r.entry_no, href: `/entries/${idOf.get(r.entry_no)}/signed?project=${projectId}`, title: `Diary, ${fmtDate(r.entry_date)}`,
    sub: [`${FIELD[r.field] ?? r.field.charAt(0).toUpperCase() + r.field.slice(1)}: ${plain(r.snippet)}`],
  }));
  return hits.length ? { key: 'said', label: 'Written in the diaries', hits: hits.slice(0, EACH), page: `/entries?project=${projectId}`, more: hits.length > EACH } : null;
}

export async function runSearch(supabase: SupabaseClient, q: Query, where: { projectId: string; orgId: string; role: string; opens: (s: Screen) => boolean }): Promise<Found> {
  const { projectId, orgId, role, opens } = where;
  const jobs: Array<{ label: string; run: Promise<FoundGroup | null> }> = SOURCES.filter((s) => opens(s.screen)).map((s) => ({ label: s.label, run: ask(supabase, s, q, projectId, orgId, role) }));
  if (q.words.length && !q.date) {
    if (opens('entries')) jobs.push({ label: 'Written in the diaries', run: insideDiaries(supabase, q, projectId) });
    if (opens('documents')) jobs.push({ label: 'Written inside the job’s documents', run: insideDocuments(supabase, q, projectId) });
  }
  const done = await Promise.allSettled(jobs.map((j) => j.run));
  const groups: FoundGroup[] = [];
  const failed: string[] = [];
  done.forEach((d, i) => {
    if (d.status === 'fulfilled') { if (d.value) groups.push(d.value); return; }
    failed.push(jobs[i].label);
    console.error('search_source_failed', JSON.stringify({ source: jobs[i].label, reason: d.reason instanceof Error ? d.reason.message.slice(0, 200) : 'unknown' }));
  });
  return { groups, failed };
}
