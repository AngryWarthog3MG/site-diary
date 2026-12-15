'use client';

import { useState, type ReactNode } from 'react';
import { Pill } from '@/components/listing';
import { rowMatches, type ListRow } from '@/lib/listing';
import type { Cell } from '@/lib/registers/model';
import { Messages, PickBox, PrintBar, usePick, type useSave } from './shared';

/** A line of a register, and which of its three lists it is in. */
export interface EditRow { id: string; title: string; sub: Array<string | null | undefined | false>; mark: ListRow['mark']; active: boolean; attention: boolean; here: boolean }

const RANK = { bad: 0, warn: 1, ok: 2, none: 3 } as const;

/** The worst of a line's verdicts, named: one mark on the line, the rest inside it. Every verdict is the register's own. */
export function worstMark(cells: Array<{ label: string; cell: Cell }>, nothing: string): NonNullable<ListRow['mark']> {
  const worst = cells.slice().sort((a, b) => RANK[a.cell.tone ?? 'none'] - RANK[b.cell.tone ?? 'none'])[0];
  const tone = worst?.cell.tone ?? 'none';
  if (!worst || tone === 'none') return { tone: 'none', text: nothing };
  return { tone, label: worst.label, text: tone === 'bad' && worst.cell.sub?.startsWith('Overdue') ? `Overdue ${worst.cell.text}` : worst.cell.text };
}

type View = 'all' | 'here' | 'check' | 'retired';

/**
 * The frame every register on the page shares (README R203): lists to press, Add, a finder, and one line per thing.
 * Press a line and it opens where it stands, with its facts, its form and its records; press again to shut it.
 */
export function EditList({ rows, save, projectId, pdf, jobCode, job = true, addLabel, newLabel, openId, onOpen, panel, empty }: {
  rows: EditRow[]; save: ReturnType<typeof useSave>; projectId: string; pdf: string; jobCode?: string; job?: boolean;
  addLabel: string; newLabel: string; openId: string | null; onOpen: (id: string | null) => void; panel: (id: string) => ReactNode; empty: string;
}) {
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [printing, setPrinting] = useState(false);
  const pick = usePick(rows.map((r) => r.id));
  const inView = (r: EditRow, v: View) => (v === 'retired' ? !r.active : r.active && (v === 'all' || (v === 'here' ? r.here : r.attention)));
  const lists: Array<{ key: View; label: string; empty: string }> = [
    { key: 'all', label: 'In use', empty },
    ...(job ? [{ key: 'here' as const, label: `On ${jobCode ?? 'this job'}`, empty: 'Nothing here is on this job.' }] : []),
    { key: 'check', label: 'Needs attention', empty: 'Nothing is overdue, missing or falling due.' },
    ...(rows.some((r) => !r.active) ? [{ key: 'retired' as const, label: 'No longer in use', empty: 'None.' }] : []),
  ];
  const count = (v: View) => rows.filter((r) => inView(r, v)).length;
  const shown = rows.filter((r) => r.id === openId || (inView(r, view) && rowMatches({ id: r.id, href: '', title: r.title, sub: r.sub, mark: r.mark, lists: [] }, query)));

  return (
    <div className="ls">
      <div className={`ls__lists ls__lists--${lists.length}`} role="group" aria-label="Which list">
        {lists.map((l) => (
          <button key={l.key} type="button" aria-pressed={view === l.key} className={`ls__list${view === l.key ? ' ls__list--on' : ''}${l.key === 'check' && count('check') > 0 ? ' ls__list--warn' : ''}`} onClick={() => setView(l.key)}>
            <b>{count(l.key)}</b><span>{l.label}</span>
          </button>
        ))}
      </div>
      {openId !== 'new' && (
        <div className="ls__bar">
          <button type="button" className="button" onClick={() => onOpen('new')}>{addLabel}</button>
          {rows.length > 0 && <button type="button" className="button button--quiet" aria-expanded={printing} onClick={() => { setPrinting(!printing); pick.clear(); }}>{printing ? 'Done printing' : 'Print'}</button>}
        </div>
      )}
      <Messages error={save.error} notice={save.notice} />
      {printing && <PrintBar pdf={pdf} projectId={projectId} pick={pick} all={rows.map((r) => r.id)} onJob={job ? rows.filter((r) => r.here).map((r) => r.id) : undefined} jobCode={jobCode} />}
      {openId === 'new' && <div className="ls__card ls__edit"><p className="label">{newLabel}</p>{panel('new')}</div>}
      {rows.length > 8 && <div className="ls__find"><input className="field" type="search" placeholder="Name or number" aria-label="Find on this register" value={query} onChange={(e) => setQuery(e.target.value)} /></div>}
      {shown.length === 0
        ? <p className="ls__nil">{query.trim() ? 'Nothing here matches that.' : lists.find((l) => l.key === view)?.empty}</p>
        : (
          <ul className="ls__rows">
            {shown.map((r) => (
              <li key={r.id} className={`ls__row ls__row--check${r.active ? '' : ' ls__row--retired'}`}>
                <div className="ls__line">
                  {printing && <PickBox id={r.id} pick={pick} label={r.title} />}
                  <button type="button" className="ls__open ls__open--press" aria-expanded={openId === r.id} onClick={() => onOpen(openId === r.id ? null : r.id)}>
                    <span className="ls__main"><b>{r.title}</b>{r.sub.filter(Boolean).map((s, i) => <span key={i} className="ls__sub">{s}</span>)}</span>
                    {r.mark && <Pill {...r.mark} />}
                    <span className={`ls__go${openId === r.id ? ' ls__go--open' : ''}`} aria-hidden>›</span>
                  </button>
                </div>
                {openId === r.id && <div className="ls__edit ls__edit--in">{panel(r.id)}</div>}
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
