'use client';

import { Children, useEffect, useState, type ReactNode } from 'react';

export interface SectionTab { key: string; label: string; /** What is in there, in a few words. */ note?: string; /** Drawn red: something in there needs doing. */ warn?: boolean }

/**
 * A page that holds several separate jobs, one at a time (README R203). Each child is the panel of the tab in the same
 * place, so every child must always be there. All of them stay on the page and only the chosen one is shown — a form
 * half filled in one is still there after a look at another, and paper gets the lot. The address carries the choice
 * (`#legal`), so a link can land on it.
 */
export function Sections({ tabs, label, children }: { tabs: SectionTab[]; label: string; children: ReactNode }) {
  const [on, setOn] = useState(tabs[0].key);
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1); if (tabs.some((t) => t.key === h)) setOn(h); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const choose = (key: string) => {
    setOn(key);
    const url = new URL(window.location.href);
    url.hash = key;
    window.history.replaceState(null, '', url);
  };
  const panels = Children.toArray(children);
  return (
    <div className="ls">
      <div className="ls__tabs ls__tabs--press" role="group" aria-label={label}>
        {tabs.map((t) => (
          <button key={t.key} type="button" aria-pressed={on === t.key} className={`ls__tab${on === t.key ? ' ls__tab--on' : ''}${t.warn ? ' ls__tab--warn' : ''}`} onClick={() => choose(t.key)}>
            <b>{t.label}</b>{t.note && <span>{t.note}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => <div key={t.key} className="ls__panel" hidden={on !== t.key}>{panels[i]}</div>)}
    </div>
  );
}
