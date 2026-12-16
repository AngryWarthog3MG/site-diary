'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Line } from '@/components/listing';
import { SearchIcon } from '@/components/search-icon';
import type { ListRow } from '@/lib/listing';
import { findPages, pageHref, type FoundPage } from '@/lib/search/pages';
import { readQuery, worthAsking } from '@/lib/search/query';
import type { Found, FoundGroup } from '@/lib/search/run';

type Show = 'all' | 'pages' | 'files' | 'records';
const FIRST = 4;
const isFiles = (g: FoundGroup) => g.key === 'procedures' || g.hits.some((h) => h.file);
const total = (groups: FoundGroup[]) => ({ n: groups.reduce((sum, g) => sum + g.hits.length, 0), more: groups.some((g) => g.more) });

/**
 * The pages answer at once, from what the page already holds; files and records follow a moment after the typing stops.
 * Whatever is on screen says what it is for: while the next answer is coming the last one is dimmed, and a place that
 * could not be searched is named — "nothing found" is only ever said when everything was looked through.
 */
export function SearchScreen({ projectId, pages, initial }: { projectId: string; pages: FoundPage[]; initial: string }) {
  const params = useSearchParams();
  const inAddress = params.get('q') ?? '';
  const [text, setText] = useState(initial);
  const [show, setShow] = useState<Show>('all');
  const [found, setFound] = useState<{ for: string; data: Found } | null>(null);
  const [trouble, setTrouble] = useState<{ for: string; text: string } | null>(null);
  const [again, setAgain] = useState(0);
  const written = useRef(initial);
  const input = useRef<HTMLInputElement>(null);

  const q = useMemo(() => readQuery(text), [text]);
  const asked = [...q.words, q.date ?? ''].join(' ').trim();
  const worth = worthAsking(q);

  useEffect(() => { input.current?.focus(); }, []);

  // The address changed by something other than this box: Search pressed again in the menu, or Back.
  useEffect(() => {
    if (inAddress === written.current) return;
    written.current = inAddress;
    setText(inAddress);
  }, [inAddress]);

  // The search stays in the address, so Back from a record lands on the results.
  useEffect(() => {
    const t = setTimeout(() => {
      const value = text.trim();
      if (value === written.current) return;
      written.current = value;
      const url = new URL(window.location.href);
      if (value) url.searchParams.set('q', value); else url.searchParams.delete('q');
      window.history.replaceState(null, '', url);
    }, 350);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    if (!worth) return;
    const stop = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?project=${projectId}&q=${encodeURIComponent(asked)}`, { signal: stop.signal });
        const body = await res.json().catch(() => null) as (Found & { error?: { message?: string } }) | null;
        if (stop.signal.aborted) return;
        if (!res.ok || !body?.groups) { setTrouble({ for: asked, text: body?.error?.message ?? 'Files and records could not be searched just now.' }); return; }
        setTrouble(null);
        setFound({ for: asked, data: { groups: body.groups, failed: body.failed ?? [] } });
      } catch {
        if (!stop.signal.aborted) setTrouble({ for: asked, text: 'No connection, so only pages are shown. Files and records need signal.' });
      }
    }, 300);
    return () => { clearTimeout(t); stop.abort(); };
  }, [asked, worth, projectId, again]);

  const pageRows: ListRow[] = useMemo(() => findPages(pages, q.words).map((p) => ({ id: p.href, href: pageHref(p.href, projectId), title: p.title, sub: [p.what], lists: [] })), [pages, q, projectId]);
  const groups = worth ? found?.data.groups ?? [] : [];
  const problem = worth && trouble?.for === asked ? trouble.text : null;
  const settled = !worth || found?.for === asked || problem !== null;
  const files = groups.filter(isFiles);
  const records = groups.filter((g) => !isFiles(g));
  const typed = text.trim().length > 0;
  const failed = found?.for === asked ? found.data.failed : [];
  const drawn = [...(show === 'all' || show === 'files' ? files : []), ...(show === 'all' || show === 'records' ? records : [])];
  const withPages = show === 'all' || show === 'pages';
  const nothing = settled && !problem && drawn.length === 0 && (!withPages || pageRows.length === 0);
  const count = (c: { n: number; more: boolean }) => `${c.n}${c.more ? '+' : ''}`;
  const tabs: Array<[Show, string, { n: number; more: boolean }]> = [
    ['all', 'Everything', { n: pageRows.length + total(groups).n, more: total(groups).more }],
    ['pages', 'Pages', { n: pageRows.length, more: false }],
    ['files', 'Files', total(files)],
    ['records', 'Records', total(records)],
  ];

  return (
    <div className="ls search">
      <form className="searchbox" role="search" onSubmit={(e) => { e.preventDefault(); input.current?.blur(); }}>
        <SearchIcon />
        <input ref={input} className="searchbox__input" type="search" value={text} maxLength={120} onChange={(e) => setText(e.target.value)} placeholder="Type a name, a word or a date" aria-label="Search pages, files and records" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
      </form>

      {!typed && (
        <section className="ls__group">
          <h2 className="label">Things you can type</h2>
          <ul className="search__hints">
            {[['dayworks', 'a page'], ['concrete', 'any word, in records and documents'], ['12/12/2026', 'a day: its diary, prestart and talks'], ['INC-003', 'a number: hazards, permits, orders, variations']].map(([word, what]) => (
              <li key={word}><button type="button" className="quotebtn" onClick={() => { setText(word); input.current?.focus(); }}>{word}</button><span>{what}</span></li>
            ))}
          </ul>
        </section>
      )}

      {typed && (
        <>
          <div className="ls__lists ls__lists--4" role="group" aria-label="What to show">
            {tabs.map(([key, label, c]) => (
              <button key={key} type="button" aria-pressed={show === key} className={`ls__list${show === key ? ' ls__list--on' : ''}`} onClick={() => setShow(key)}>
                <b>{settled || key === 'pages' ? count(c) : '…'}</b><span>{label}</span>
              </button>
            ))}
          </div>
          <p className="visually-hidden" role="status">{settled ? `${count(tabs[0][2])} found` : 'Looking'}</p>

          {withPages && pageRows.length > 0 && (
            <section className="ls__group">
              <h2 className="label">Pages</h2>
              <ul className="ls__rows">{pageRows.map((r) => <Line key={r.id} row={r} />)}</ul>
            </section>
          )}
          <div className={settled ? 'search__found' : 'search__found search__found--old'} aria-busy={!settled}>
            {drawn.map((g) => <Group key={`${g.key}-${found?.for}`} group={g} />)}
          </div>

          {!settled && <p className="ls__nil">Looking through the files and records…</p>}
          {problem && <p className="notice" role="alert">{problem} <button type="button" className="quotebtn" onClick={() => { setTrouble(null); setAgain((n) => n + 1); }}>Try again</button></p>}
          {failed.length > 0 && <p className="notice" role="alert">Could not look in: {failed.join(', ')}. <button type="button" className="quotebtn" onClick={() => { setFound(null); setAgain((n) => n + 1); }}>Try again</button></p>}
          {nothing && failed.length === 0 && <p className="ls__nil">{worth ? 'Nothing found. Try fewer words, or just the start of one.' : 'Keep typing: two letters or more.'}</p>}
        </>
      )}
    </div>
  );
}

function Group({ group }: { group: FoundGroup }) {
  const [all, setAll] = useState(false);
  const rows = all ? group.hits : group.hits.slice(0, FIRST);
  const left = group.hits.length - rows.length;
  return (
    <section className="ls__group">
      <h2 className="label">{group.label}</h2>
      <ul className="ls__rows">{rows.map((h) => <Line key={h.id} row={{ ...h, lists: [] }} />)}</ul>
      {left > 0 && <button type="button" className="quotebtn" onClick={() => setAll(true)}>Show {left} more</button>}
      {left === 0 && group.more && <Link className="quotebtn" href={group.page}>There are more: open the full list</Link>}
    </section>
  );
}
