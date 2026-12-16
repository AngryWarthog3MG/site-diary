/**
 * What was typed into Search, read once (README R204). Pure, node-tested. The words become `ilike` filters sent to the
 * API as text, so anything that means something to PostgREST or to LIKE is taken out here rather than escaped: a comma, a
 * bracket, a quote, a percent sign. Nobody looks for those.
 */
export interface Query { words: string[]; /** A day typed as 12/12/2026, 12/12/26 or 2026-12-12; a real day or null. */ date: string | null }

const real = (y: number, m: number, d: number): string | null => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

export function readDay(word: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(word);
  if (iso) return real(+iso[1], +iso[2], +iso[3]);
  const au = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(word);
  return au ? real(au[3].length === 2 ? 2000 + +au[3] : +au[3], +au[2], +au[1]) : null;
}

export function readQuery(raw: string): Query {
  let date: string | null = null;
  const words: string[] = [];
  for (const part of raw.slice(0, 120).split(/\s+/)) {
    const day = readDay(part);
    if (day) { date = date ?? day; continue; }
    const clean = part.toLowerCase().replace(/[%_*\\"'(),:;]/g, ' ').replace(/[’‘“”]/g, ' ').trim();
    for (const w of clean.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(w) && !words.includes(w)) words.push(w);
  }
  return { words: words.slice(0, 6), date };
}

/** Enough typed to go looking in the records: a day, or a word of two letters. */
export const worthAsking = (q: Query): boolean => q.date !== null || q.words.some((w) => w.length >= 2);

/** "inc-3", "INC003" and "inc-003" are all number 3 of the series. */
export function refNumber(word: string, prefix: string): number | null {
  const m = new RegExp(`^${prefix}-?0*(\\d{1,6})$`, 'i').exec(word);
  return m && +m[1] > 0 ? +m[1] : null;
}

/** A word that names the sort of record rather than the one wanted: "permit trench" is the permits about a trench. */
export function wordsFor(words: readonly string[], own: readonly string[]): string[] {
  return words.filter((w) => !own.includes(w) && !own.includes(w.replace(/s$/, '')));
}

/** One word against a record's columns, in PostgREST's `or` form. `prefix` adds the record's own number. */
export function orFilter(columns: readonly string[], word: string, prefix?: string): string {
  const parts = columns.map((c) => `${c}.ilike."%${word}%"`);
  const n = prefix ? refNumber(word, prefix) : null;
  if (n !== null) parts.push(`seq.eq.${n}`);
  return parts.join(',');
}
