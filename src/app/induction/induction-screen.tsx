'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { allAnswered, progress, sectionRanges, slidesIn } from '@/lib/company-induction/model';
import type { SitSection } from '@/lib/company-induction/load';

/**
 * Sitting the company induction (README R198): one section at a time — its slides, then its questions. Every
 * answer right passes the section; anything less says which questions were not right (never which answer was)
 * and sends the person back to the slides. Passed sections are kept by the database, so stopping half-way loses
 * only the place inside the section they were in. When every section is passed, their own name under the
 * declaration finishes it, once and for good.
 *
 * The right answers are not on this page — the browser is never sent them. `answer_induction_section` marks a try.
 *
 * `preview` is the office looking through it: everything opens, nothing is marked or recorded.
 */
type View = 'home' | 'slides' | 'questions' | 'declare' | 'done';

interface Props {
  orgId: string;
  orgName: string;
  name: string | null;
  title: string;
  inductionId: string;
  pageUrls: string[];
  sections: SitSection[];
  passed: string[];
  preview: boolean;
}

const first = (e: unknown) => (e instanceof Error ? e.message : 'That did not go through.').split('\n')[0];

export function InductionScreen({ orgId, orgName, name, title, inductionId, pageUrls, sections, passed, preview }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const ranges = useMemo(() => sectionRanges(sections), [sections]);
  const [got, setGot] = useState<string[]>(passed);
  const [view, setView] = useState<View>('home');
  const [at, setAt] = useState(0);
  const [slide, setSlide] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [wrong, setWrong] = useState<number[]>([]);
  const [justPassed, setJustPassed] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const where = progress(sections.map((s) => s.id), got);
  const section = sections[at];
  const range = ranges[at] ?? { from: 1, to: 0 };
  const count = slidesIn(range);
  const page = range.from + slide;
  const placeKey = `kbl-induction-${inductionId}`;

  // Where they were inside a section, on this phone only — so a reload does not send them back to its first slide.
  useEffect(() => {
    if (view !== 'slides' || preview || !section) return;
    try { localStorage.setItem(placeKey, JSON.stringify({ section: section.id, slide })); } catch { /* private window */ }
  }, [view, slide, section, placeKey, preview]);

  // The next slide is fetched while this one is read, so Next does not wait on a site connection.
  useEffect(() => {
    if (view !== 'slides') return;
    const next = pageUrls[page];
    if (next && slide + 1 < count) { const img = new Image(); img.src = next; }
  }, [view, page, slide, count, pageUrls]);

  useEffect(() => { if (view !== 'home') window.scrollTo({ top: 0 }); }, [view, slide, at]);

  function open(index: number) {
    const s = sections[index];
    if (!s) return;
    let start = 0;
    if (!preview) {
      try {
        const kept = JSON.parse(localStorage.getItem(placeKey) ?? 'null') as { section?: string; slide?: number } | null;
        if (kept?.section === s.id && typeof kept.slide === 'number') start = Math.max(0, Math.min(kept.slide, slidesIn(ranges[index]) - 1));
      } catch { /* nothing kept */ }
    }
    setAt(index); setSlide(start); setAnswers(s.questions.map(() => null)); setWrong([]); setJustPassed(false); setError(null);
    setView(slidesIn(ranges[index]) > 0 ? 'slides' : 'questions');
  }

  async function check() {
    if (!section || preview) return;
    setBusy(true); setError(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('answer_induction_section', { p_section: section.id, p_answers: answers });
      if (rpcError) throw new Error(rpcError.message);
      const result = data as { passed?: boolean; wrong?: number[] } | null;
      if (result?.passed) {
        setGot((g) => (g.includes(section.id) ? g : [...g, section.id]));
        setWrong([]); setJustPassed(true);
        try { localStorage.removeItem(placeKey); } catch { /* private window */ }
      } else {
        const missed = result?.wrong ?? [];
        setWrong(missed);
        // The ones that were not right are cleared, so they are answered again rather than left as they were.
        setAnswers((a) => a.map((v, i) => (missed.includes(i + 1) ? null : v)));
      }
    } catch (e) {
      setError(/fetch|network/i.test(first(e)) ? 'No connection. Your answers are still here — try again when you have signal.' : first(e));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true); setError(null);
    try {
      const { error: rpcError } = await supabase.rpc('complete_company_induction', { p_org: orgId, p_typed_name: typed });
      if (rpcError) throw new Error(rpcError.message);
      setView('done');
    } catch (e) {
      setError(/fetch|network/i.test(first(e)) ? 'No connection. Try again when you have signal.' : first(e));
    } finally {
      setBusy(false);
    }
  }

  const bar = (
    <div className="ind__bar" role="progressbar" aria-valuemin={0} aria-valuemax={where.total} aria-valuenow={where.done} aria-label="Sections passed">
      <span style={{ width: `${where.total ? (where.done / where.total) * 100 : 0}%` }} />
    </div>
  );

  // ── Finished ───────────────────────────────────────────────────────────────
  if (view === 'done') {
    return (
      <div className="ind ind--done">
        <p className="ind__tick" aria-hidden="true">✓</p>
        <h1 className="page-title">Induction passed</h1>
        <p className="page-subtitle">Well done{name ? `, ${name.split(' ')[0]}` : ''}. That is your {orgName} induction done — you will not be asked to do it again. Your site induction comes next, on site.</p>
        <a className="button" href="/">Open the app</a>
      </div>
    );
  }

  // ── The declaration ────────────────────────────────────────────────────────
  if (view === 'declare') {
    return (
      <div className="ind">
        <p className="label">Last step</p>
        <h1 className="page-title">Sign it off</h1>
        {bar}
        <p className="ind__declare">
          I have gone through the {orgName} {title} and I understand it. I will work the way it sets out, and I will
          stop and ask my supervisor if I am unsure about anything.
        </p>
        <label className="fieldcell"><span className="label">Type your full name to sign</span>
          <input className="field" value={typed} autoComplete="name" placeholder={name ?? 'Your full name'} onChange={(e) => setTyped(e.target.value)} />
        </label>
        {error && <p className="alert">{error}</p>}
        <button type="button" className="button" disabled={busy || typed.trim().length < 3} onClick={() => void finish()}>{busy ? 'Finishing…' : 'Finish the induction'}</button>
        <button type="button" className="button button--quiet" disabled={busy} onClick={() => setView('home')}>Back to the sections</button>
      </div>
    );
  }

  // ── A section's slides ─────────────────────────────────────────────────────
  if (view === 'slides' && section) {
    const last = slide + 1 >= count;
    const url = pageUrls[page - 1];
    return (
      <div className="ind ind--slides">
        <p className="ind__where"><span>Section {at + 1} of {sections.length}</span><b>{section.title}</b></p>
        <div className="ind__slide">
          {url ? <img key={page} src={url} alt={`${section.title} — slide ${slide + 1} of ${count}`} /> : <p className="nil">This slide did not load. Check your connection and reload the page.</p>}
        </div>
        <p className="ind__count">Slide {slide + 1} of {count}</p>
        <div className="ind__nav">
          <button type="button" className="button button--quiet" onClick={() => (slide === 0 ? setView('home') : setSlide(slide - 1))}>{slide === 0 ? 'Sections' : 'Back'}</button>
          {!last && <button type="button" className="button" onClick={() => setSlide(slide + 1)}>Next</button>}
          {last && <button type="button" className="button" onClick={() => setView('questions')}>{section.questions.length === 1 ? 'The question' : `The ${section.questions.length} questions`}</button>}
        </div>
      </div>
    );
  }

  // ── A section's questions ──────────────────────────────────────────────────
  if (view === 'questions' && section) {
    const next = sections[at + 1];
    const everyPassed = progress(sections.map((s) => s.id), got).allPassed;
    return (
      <div className="ind">
        <p className="ind__where"><span>Section {at + 1} of {sections.length}</span><b>{section.title}</b></p>
        <h1 className="page-title">{justPassed ? 'Section passed' : 'Questions'}</h1>
        {preview && <p className="notice">You are looking through it — nothing here is marked or recorded, and the right answers are not shown.</p>}
        {!preview && !justPassed && wrong.length === 0 && <p className="caption">You need every answer right. If you miss one you can look back through the slides and try again.</p>}
        {!preview && wrong.length > 0 && (
          <p className="alert">
            {wrong.length === 1 ? 'One answer was not right' : `${wrong.length} answers were not right`} — marked below.
            Look back through the slides, then answer {wrong.length === 1 ? 'it' : 'them'} again.
          </p>
        )}
        {justPassed && <p className="notice">Every answer right. {next ? 'On to the next section.' : 'That was the last section.'}</p>}

        <div className="docs__quiz">
          {section.questions.map((q, i) => (
            <fieldset key={q.id} className={`docs__q ind__q${wrong.includes(i + 1) ? ' ind__q--wrong' : ''}`} disabled={busy || justPassed || preview}>
              <legend>{i + 1}. {q.prompt}</legend>
              {wrong.includes(i + 1) && <p className="ind__miss">Not right — try this one again.</p>}
              {q.options.map((o, k) => (
                <label key={k} className={`ind__opt${answers[i] === k ? ' ind__opt--on' : ''}`}>
                  <input type="radio" name={`q-${q.id}`} checked={answers[i] === k} onChange={() => setAnswers((a) => a.map((v, n) => (n === i ? k : v)))} />
                  <span>{o}</span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        {error && (
          <p className="alert">{error}{/changed/i.test(error) && <> <button type="button" className="cind__link" onClick={() => window.location.reload()}>Reload</button></>}</p>
        )}

        {!preview && !justPassed && (
          <>
            <button type="button" className="button" disabled={busy || !allAnswered(answers, section.questions.length)} onClick={() => void check()}>{busy ? 'Checking…' : 'Check my answers'}</button>
            {count > 0 && <button type="button" className="button button--quiet" disabled={busy} onClick={() => { setSlide(0); setView('slides'); }}>Back to the slides</button>}
          </>
        )}
        {!preview && justPassed && next && <button type="button" className="button" onClick={() => open(at + 1)}>Next: {next.title}</button>}
        {!preview && justPassed && !next && everyPassed && <button type="button" className="button" onClick={() => { setError(null); setView('declare'); }}>Sign it off</button>}
        {!preview && justPassed && !next && !everyPassed && <button type="button" className="button" onClick={() => setView('home')}>Back to the sections</button>}
        {preview && (
          <>
            {next && <button type="button" className="button" onClick={() => open(at + 1)}>Next: {next.title}</button>}
            <button type="button" className="button button--quiet" onClick={() => setView('home')}>Sections</button>
          </>
        )}
      </div>
    );
  }

  // ── The sections ───────────────────────────────────────────────────────────
  const slides = pageUrls.length;
  const questions = sections.reduce((n, s) => n + s.questions.length, 0);
  return (
    <div className="ind">
      <p className="label">{orgName}</p>
      <h1 className="page-title">{title}</h1>
      {preview ? (
        <p className="ind__intro">Looking through it as the office: {sections.length} sections, {slides} slides, {questions} questions. Nothing is marked or recorded.</p>
      ) : where.done === 0 ? (
        <p className="ind__intro">
          {sections.length} short sections. Read the slides, then answer a few questions after each. You need every
          answer right to pass a section — if you miss one, look back and try again. Stop any time: the sections you
          have passed are kept. Allow about an hour.
        </p>
      ) : (
        <p className="ind__intro">{where.done} of {where.total} sections passed.{where.allPassed ? ' One step left: sign it off.' : ' Pick up where you left off.'}</p>
      )}
      {!preview && bar}

      {!preview && where.next !== null && (
        <button type="button" className="button" onClick={() => open(where.next as number)}>
          {where.done === 0 ? 'Start' : `Carry on — section ${(where.next as number) + 1}`}
        </button>
      )}
      {!preview && where.allPassed && <button type="button" className="button" onClick={() => setView('declare')}>Sign it off</button>}

      <ol className="ind__list">
        {sections.map((s, i) => {
          const done = got.includes(s.id);
          const isNext = !preview && where.next === i;
          const openable = preview || done || isNext;
          return (
            <li key={s.id} className={`ind__item${done ? ' ind__item--done' : ''}${isNext ? ' ind__item--next' : ''}`}>
              <button type="button" disabled={!openable} onClick={() => open(i)}>
                <span className="ind__n">{done && !preview ? '✓' : i + 1}</span>
                <span className="ind__t">{s.title}<small>{slidesIn(ranges[i])} slides · {s.questions.length} {s.questions.length === 1 ? 'question' : 'questions'}</small></span>
                <span className="ind__s">{preview ? 'Open' : done ? 'Passed' : isNext ? (where.done === 0 ? 'Start' : 'Next') : ''}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {!preview && <p className="caption ind__foot"><Link href="/my-details">My details</Link></p>}
    </div>
  );
}
