/**
 * The one list every section draws (README R203): what a line is, which of the
 * section's lists it falls in, and how the finder matches it. Pure, node-tested.
 * A section turns its own rows into these on the server; every verdict on a
 * line comes from that section's own functions — there is no rule in here.
 */
export type Tone = 'bad' | 'warn' | 'ok' | 'none';

export interface ListRow {
  id: string;
  /** Where pressing it goes; none where there is nothing further to open. */
  href: string | null;
  /** A stored file: it opens in a tab of its own, so the list is still there after it. */
  file?: boolean;
  title: string;
  /** Plain lines under the title; blanks are dropped. */
  sub?: Array<string | null | undefined | false>;
  /** One line in red or green under those: what is wrong, or who has it. */
  alert?: string | null;
  /** The one mark on the right. */
  mark?: { tone: Tone; text: string; label?: string | null } | null;
  /** The keys of the lists this line is in. */
  lists: string[];
  /** The heading it sits under, where a section has more than one sort of thing. */
  group?: string;
  /** More words the finder should match, not drawn. */
  find?: string | null;
}

export interface ListTab { key: string; label: string; /** Drawn red when it holds anything: something is wrong in here. */ warn?: boolean; /** Said when it is empty. */ empty?: string }

export function countLists(rows: readonly ListRow[], tabs: readonly ListTab[]): Record<string, number> {
  return Object.fromEntries(tabs.map((t) => [t.key, rows.filter((r) => r.lists.includes(t.key)).length]));
}

/** Every word typed has to be somewhere on the line. */
export function rowMatches(r: ListRow, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [r.title, ...(r.sub ?? []), r.alert, r.mark?.label, r.mark?.text, r.group, r.find].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => text.includes(w));
}

/** In the order the rows came, under the headings in the order they first appear. */
export function groupRows(rows: readonly ListRow[]): Array<{ label: string | null; rows: ListRow[] }> {
  const out = new Map<string | null, ListRow[]>();
  for (const r of rows) { const k = r.group ?? null; out.set(k, [...(out.get(k) ?? []), r]); }
  return [...out].map(([label, rs]) => ({ label, rows: rs }));
}

/** The list to open on: the one the address names, else the first — or, given the rows, the first with anything in it. */
export function readList(value: string | null | undefined, tabs: readonly ListTab[], rows?: readonly ListRow[]): string {
  if (tabs.some((t) => t.key === value)) return value as string;
  const filled = rows ? tabs.find((t) => rows.some((r) => r.lists.includes(t.key))) : undefined;
  return (filled ?? tabs[0])?.key ?? '';
}
