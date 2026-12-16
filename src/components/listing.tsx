'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { countLists, groupRows, readList, rowMatches, type ListRow, type ListTab, type Tone } from '@/lib/listing';

/** One mark: red is wrong or late, amber is soon or unfinished, green is right, grey says nothing either way. */
export function Pill({ tone, text, label }: { tone: Tone; text: string; label?: string | null }) {
  return <span className={`ls__pill ls__pill--${tone}`}>{label && <span>{label}</span>}<b>{text}</b></span>;
}

/** A line you press to open the thing. */
export function Line({ row }: { row: ListRow }) {
  const bad = row.mark?.tone === 'bad' || row.mark?.tone === 'warn';
  const inner = (
    <>
        <span className="ls__main">
          <b>{row.title}</b>
          {(row.sub ?? []).filter(Boolean).map((s, i) => <span key={i} className="ls__sub">{s}</span>)}
          {row.alert && <span className={`ls__who${bad ? ' ls__who--late' : ''}`}>{row.alert}</span>}
        </span>
        {row.mark && <Pill {...row.mark} />}
        <span className="ls__go" aria-hidden>{row.href ? '›' : ''}</span>
    </>
  );
  return <li className="ls__row">{row.href && row.file ? <a className="ls__open" href={row.href} target="_blank" rel="noopener">{inner}</a> : row.href ? <Link className="ls__open" href={row.href}>{inner}</Link> : <div className="ls__open ls__open--flat">{inner}</div>}</li>;
}

const STEP = 30;

/**
 * A section's list (README R203), the same on every section: counts to press, a finder once there is enough to search,
 * then one line per thing. The list pressed is kept in the address (`show`), so Back lands where you were. `whole` draws
 * every line at once — a register that has to print whole says so. `firstFilled` opens on the first list with anything in it.
 */
export function Listing({ rows, tabs, find, whole = false, firstFilled = false, param = 'show' }: { rows: ListRow[]; tabs: ListTab[]; find?: string; whole?: boolean; firstFilled?: boolean; param?: string }) {
  const search = useSearchParams();
  const [on, setOn] = useState(() => readList(search.get(param), tabs, firstFilled ? rows : undefined));
  const [query, setQuery] = useState('');
  const [max, setMax] = useState(STEP);
  const key = readList(on, tabs);
  const counts = countLists(rows, tabs);
  const inList = rows.filter((r) => r.lists.includes(key));
  const matched = inList.filter((r) => rowMatches(r, query));
  const shown = whole ? matched : matched.slice(0, max);
  const tab = tabs.find((t) => t.key === key);

  function choose(next: string) {
    setOn(next); setMax(STEP);
    const url = new URL(window.location.href);
    url.searchParams.set(param, next);
    window.history.replaceState(null, '', url);
  }

  return (
    <div className="ls">
      {tabs.length > 1 && (
        <div className={`ls__lists ls__lists--${Math.min(tabs.length, 4)}`} role="group" aria-label="Which list">
          {tabs.map((t) => (
            <button key={t.key} type="button" aria-pressed={t.key === key} className={`ls__list${t.key === key ? ' ls__list--on' : ''}${t.warn && counts[t.key] > 0 ? ' ls__list--warn' : ''}`} onClick={() => choose(t.key)}>
              <b>{counts[t.key]}</b><span>{t.label}</span>
            </button>
          ))}
        </div>
      )}
      {(rows.length > 8 || query) && (
        <div className="ls__find"><input className="field" type="search" placeholder={find ?? 'Search'} aria-label={find ?? 'Search this list'} value={query} onChange={(e) => { setQuery(e.target.value); setMax(STEP); }} /></div>
      )}
      {matched.length === 0 && <p className="ls__nil">{query.trim() ? 'Nothing here matches that.' : tab?.empty ?? 'Nothing here.'}</p>}
      {groupRows(shown).map((g) => (
        <section key={g.label ?? ''} className="ls__group">
          {g.label && <h2 className="label">{g.label} · {matched.filter((r) => r.group === g.label).length}</h2>}
          <ul className="ls__rows">{g.rows.map((r) => <Line key={r.id} row={r} />)}</ul>
        </section>
      ))}
      {matched.length > shown.length && <button type="button" className="button button--quiet" onClick={() => setMax(max + 60)}>Show more · {matched.length - shown.length} left</button>}
    </div>
  );
}
