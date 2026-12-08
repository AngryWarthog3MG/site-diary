'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { fmtPerthDate } from '@/lib/pdf/dates';
import { ROLE_LABEL } from '@/lib/roles';
import type { MemberRole } from '@/types/database';
import { Fold } from '@/components/fold';
import { DeckError, renderDeck } from '@/lib/company-induction/deck';
import {
  BUCKET, MAX_OPTIONS, STATE_LABEL, deckPath, draftProblems, heldAtDoor, parseQuestionsFile, personState, sectionRanges,
  slidePath, slidesIn, sortPeople, summarisePeople, tidyDraft, type DraftQuestion, type DraftSection, type PersonRow,
} from '@/lib/company-induction/model';
import type { OfficeDraft, OfficeInduction } from '@/lib/company-induction/load';

/**
 * The company induction, as the office keeps it (README R198): upload the deck as a PDF, mark where each section
 * ends, type the questions and tick the right answer, issue it, send it — and see who has done it.
 *
 * Desk work with live writes, no outbox: a draft is saved whole through `save_company_induction_draft` a moment
 * after the last keystroke, and everything else is one call the database either takes or refuses with its own
 * sentence. The database is the judge of what may be issued; `draftProblems` only says it sooner.
 */
type Note = { kind: 'ok' | 'bad'; text: string } | null;
const first = (e: unknown) => (e instanceof Error ? e.message : 'That did not go through.').split('\n')[0];

export function CompanyInductionBlock({ orgId, orgName, data }: { orgId: string; orgName: string; data: OfficeInduction }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [reason, setReason] = useState('');

  const run = useCallback(async (key: string, work: () => Promise<string | void>) => {
    setBusy(key); setNote(null);
    try {
      const text = await work();
      if (text) setNote({ kind: 'ok', text });
      router.refresh();
    } catch (e) {
      setNote({ kind: 'bad', text: first(e) });
    } finally {
      setBusy(null);
    }
  }, [router]);

  if (!data.ready) {
    return (
      <section className="cind" aria-label="Company induction">
        <h2 className="cind__title">Company induction</h2>
        <p className="nil">The company induction is not switched on in this database yet.</p>
      </section>
    );
  }

  const { issued, draft, last } = data;
  const start = () => run('start', async () => {
    const { error } = await supabase.from('company_inductions').insert({ org_id: orgId });
    if (error) throw new Error(error.message);
  });
  const revise = () => run('revise', async () => {
    const { error } = await supabase.rpc('revise_company_induction', { p_org: orgId });
    if (error) throw new Error(error.message);
    return 'A draft of the next version is open below. Nothing changes for anyone until you issue it.';
  });
  const withdraw = () => run('withdraw', async () => {
    if (!issued) return;
    if (!reason.trim()) throw new Error('Say why the induction is being withdrawn.');
    const { data: rows, error } = await supabase.from('company_inductions').update({ status: 'withdrawn', withdrawn_reason: reason.trim() }).eq('id', issued.id).select('id');
    if (error) throw new Error(error.message);
    if (!rows?.length) throw new Error('That did not go through — only the office withdraws the induction.');
    setWithdrawing(false); setReason('');
    return 'Withdrawn. Nobody is held at the induction now, and nobody new is sent it.';
  });

  return (
    <section className="cind" aria-label="Company induction">
      <header className="cind__head">
        <h2 className="cind__title">Company induction</h2>
        <p className="caption cind__lede">
          The {orgName} induction, sat in the app: slides in sections, a few questions after each, every answer right
          to pass. Passed once is passed for good. This is the company’s — the site inductions per job are below.
        </p>
      </header>

      {note && <p className={note.kind === 'ok' ? 'notice' : 'alert'}>{note.text}</p>}

      {issued && (
        <div className="cind__card">
          <p className="cind__state"><span className="status-pill status-pill--ready">In force</span> <b>{issued.title}</b> · version {issued.version}</p>
          <p className="caption">
            Issued {fmtPerthDate(issued.issuedAt)} · {issued.pageCount} slides · {issued.sections} sections · {issued.questions} questions.
            It is frozen: a change is a new version, and people who have passed are not asked again.
          </p>
          <div className="cind__actions">
            <Link className="button button--quiet" href="/induction?preview=1">Look through it</Link>
            {!draft && <button type="button" className="button button--quiet" disabled={busy !== null} onClick={revise}>{busy === 'revise' ? 'Opening…' : 'Change it'}</button>}
            {!withdrawing && <button type="button" className="button button--quiet" disabled={busy !== null} onClick={() => setWithdrawing(true)}>Withdraw</button>}
          </div>
          {withdrawing && (
            <div className="cind__confirm">
              <p className="caption">Withdrawing switches the induction off: nobody is held at it and nobody new is sent it, until another version is issued. Passes already given stand.</p>
              <input className="field field--sm" value={reason} placeholder="Why it is being withdrawn" onChange={(e) => setReason(e.target.value)} />
              <div className="cind__actions">
                <button type="button" className="button" disabled={busy !== null} onClick={withdraw}>{busy === 'withdraw' ? 'Withdrawing…' : 'Withdraw it'}</button>
                <button type="button" className="button button--quiet" disabled={busy !== null} onClick={() => { setWithdrawing(false); setReason(''); }}>Keep it</button>
              </div>
            </div>
          )}
        </div>
      )}

      {!issued && !draft && (
        <div className="cind__card">
          {last ? (
            <>
              <p className="cind__state"><b>No induction is in force.</b></p>
              <p className="caption">Version {last.version} was {last.status === 'withdrawn' ? `withdrawn ${fmtPerthDate(last.withdrawnAt)}${last.withdrawnReason ? ` — ${last.withdrawnReason}` : ''}` : 'replaced'}. Nobody is held at the door.</p>
              <button type="button" className="button" disabled={busy !== null} onClick={revise}>{busy === 'revise' ? 'Opening…' : 'Start the next version from it'}</button>
            </>
          ) : (
            <>
              <p className="cind__state"><b>There is no company induction yet.</b></p>
              <p className="caption">Start one, upload the deck as a PDF, mark the sections and their questions, then issue it. Nobody is sent anything until you press Send.</p>
              <button type="button" className="button" disabled={busy !== null} onClick={start}>{busy === 'start' ? 'Starting…' : 'Start the induction'}</button>
            </>
          )}
        </div>
      )}

      {draft && <DraftEditor key={draft.id} orgId={orgId} draft={draft} hasIssued={Boolean(issued)} />}

      {(issued || draft || data.people.some((p) => p.status)) && (
        <PeopleList orgId={orgId} people={data.people} canSend={Boolean(issued)} />
      )}
    </section>
  );
}

// ── The draft ────────────────────────────────────────────────────────────────

type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed';

function DraftEditor({ orgId, draft, hasIssued }: { orgId: string; draft: OfficeDraft; hasIssued: boolean }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [title, setTitle] = useState(draft.title);
  const [sections, setSections] = useState<DraftSection[]>(draft.sections);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [upload, setUpload] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [confirm, setConfirm] = useState<'issue' | 'discard' | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef({ title, sections });
  const dirty = useRef(false);
  const saving = useRef<Promise<boolean> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLInputElement>(null);

  const pageCount = draft.pages.length;
  const ranges = sectionRanges(sections);
  const problems = draftProblems(pageCount, tidyDraft(sections));

  useEffect(() => { latest.current = { title, sections }; }, [title, sections]);

  /** Save what is on the screen now. One at a time: a save asked for while one is running waits for it, then runs. */
  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) await saving.current;
    if (!dirty.current) return true;
    const run = (async () => {
      dirty.current = false;
      setSaveState('saving');
      const { title: t, sections: s } = latest.current;
      const { error } = await supabase.rpc('save_company_induction_draft', { p_induction: draft.id, p_title: t, p_sections: tidyDraft(s) });
      if (error) {
        dirty.current = true;
        setSaveState('failed'); setSaveError(error.message.split('\n')[0]);
        return false;
      }
      setSaveError(null);
      setSaveState(dirty.current ? 'unsaved' : 'saved');
      return true;
    })();
    saving.current = run;
    try { return await run; } finally { if (saving.current === run) saving.current = null; }
  }, [draft.id, supabase]);

  const touch = useCallback(() => { dirty.current = true; setSaveState('unsaved'); }, []);
  useEffect(() => {
    if (saveState !== 'unsaved') return;
    const timer = setTimeout(() => { void save(); }, 900);
    return () => clearTimeout(timer);
  }, [saveState, title, sections, save]);

  const change = (next: DraftSection[]) => { setSections(next); touch(); };
  const setSection = (i: number, patch: Partial<DraftSection>) => change(sections.map((s, n) => (n === i ? { ...s, ...patch } : s)));
  const setQuestion = (i: number, j: number, patch: Partial<DraftQuestion>) =>
    setSection(i, { questions: sections[i].questions.map((q, n) => (n === j ? { ...q, ...patch } : q)) });

  async function onDeck(file: File | undefined) {
    if (!file) return;
    setNote(null);
    const stamp = Date.now().toString(36);
    const mine: string[] = [];
    try {
      setUpload('Opening the PDF…');
      const pages: string[] = [];
      await renderDeck(file, async (n, total, jpeg) => {
        setUpload(`Saving slide ${n} of ${total}…`);
        const path = slidePath(orgId, draft.id, stamp, n);
        const { error } = await supabase.storage.from(BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: false });
        if (error) throw new DeckError(`Slide ${n} did not save (${error.message}). Nothing was changed — try again.`);
        mine.push(path); pages.push(path);
      });
      setUpload('Keeping the PDF…');
      const pdf = deckPath(orgId, draft.id, stamp);
      const { error: pdfError } = await supabase.storage.from(BUCKET).upload(pdf, file, { contentType: 'application/pdf', upsert: false });
      if (pdfError) throw new DeckError(`The PDF did not save (${pdfError.message}). Nothing was changed — try again.`);
      mine.push(pdf);
      const { data: rows, error } = await supabase.from('company_inductions').update({ pages, deck_path: pdf }).eq('id', draft.id).eq('status', 'draft').select('id');
      if (error || !rows?.length) throw new DeckError(`The slides were not attached to the draft${error ? ` (${error.message})` : ''}. Try again.`);
      // The draft names the new set. The set it named before goes, by its exact paths — the database leaves any
      // file another version of the induction still shows.
      const old = [...draft.pages, ...(draft.deckPath ? [draft.deckPath] : [])].filter((p) => !mine.includes(p));
      if (old.length) await supabase.storage.from(BUCKET).remove(old).catch(() => undefined);
      setNote({ kind: 'ok', text: `${pages.length} slides are in. Mark where each section ends.` });
      router.refresh();
    } catch (e) {
      // Take back exactly what this upload put there, and nothing else.
      if (mine.length) await supabase.storage.from(BUCKET).remove(mine).catch(() => undefined);
      setNote({ kind: 'bad', text: e instanceof DeckError ? e.message : 'The slides did not upload. Try again.' });
    } finally {
      setUpload(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function onQuestionsFile(file: File | undefined) {
    if (!file) return;
    const parsed = parseQuestionsFile(await file.text());
    if (jsonRef.current) jsonRef.current.value = '';
    if (!parsed.ok) { setNote({ kind: 'bad', text: parsed.reason }); return; }
    if (parsed.title) setTitle(parsed.title);
    change(parsed.sections);
    const q = parsed.sections.reduce((n, s) => n + s.questions.length, 0);
    setNote({
      kind: parsed.slides !== null && pageCount > 0 && parsed.slides !== pageCount ? 'bad' : 'ok',
      text: parsed.slides !== null && pageCount > 0 && parsed.slides !== pageCount
        ? `Loaded ${parsed.sections.length} sections and ${q} questions — but that file was written for a deck of ${parsed.slides} slides and this one has ${pageCount}. Check where each section ends.`
        : `Loaded ${parsed.sections.length} sections and ${q} questions. Read them through before issuing — they replace what was here.`,
    });
  }

  async function issue() {
    setBusy(true); setNote(null);
    try {
      dirty.current = true;
      if (!(await save())) throw new Error('The draft did not save, so it was not issued.');
      const { data: rows, error } = await supabase.from('company_inductions').update({ status: 'issued' }).eq('id', draft.id).eq('status', 'draft').select('id');
      if (error) throw new Error(error.message);
      if (!rows?.length) throw new Error('That did not go through — only the office issues the induction.');
      router.refresh();
    } catch (e) {
      setNote({ kind: 'bad', text: first(e) }); setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    setBusy(true); setNote(null);
    try {
      const { data: rows, error } = await supabase.from('company_inductions').delete().eq('id', draft.id).eq('status', 'draft').select('id');
      if (error) throw new Error(error.message);
      if (!rows?.length) throw new Error('That did not go through — only the office discards a draft.');
      // Its own files, by their exact paths; any the version in force still shows are left by the database.
      const files = [...draft.pages, ...(draft.deckPath ? [draft.deckPath] : [])];
      if (files.length) await supabase.storage.from(BUCKET).remove(files).catch(() => undefined);
      router.refresh();
    } catch (e) {
      setNote({ kind: 'bad', text: first(e) }); setConfirm(null);
    } finally {
      setBusy(false);
    }
  }

  const locked = busy || upload !== null;
  const questionCount = sections.reduce((n, s) => n + s.questions.length, 0);

  return (
    <div className="cind__card cind__draft">
      <p className="cind__state">
        <span className="status-pill status-pill--draft">Draft</span> Version {draft.version}
        <span className="cind__save" aria-live="polite">
          {saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : saveState === 'failed' ? 'Not saved' : 'Saving…'}
        </span>
      </p>
      {hasIssued && <p className="caption">People keep sitting the version in force while you work on this one. Issuing it replaces that version for anyone who has not passed yet.</p>}
      {saveError && <p className="alert">The draft did not save: {saveError}</p>}
      {note && <p className={note.kind === 'ok' ? 'notice' : 'alert'}>{note.text}</p>}

      <label className="fieldcell"><span className="label">What it is called</span>
        <input className="field field--sm" value={title} disabled={locked} onChange={(e) => { setTitle(e.target.value); touch(); }} />
      </label>

      <div className="cind__step">
        <p className="label">1 · The slides</p>
        <p className="caption">
          {pageCount ? `${pageCount} slides are in.` : 'No slides yet.'} Upload the deck as a PDF — each page becomes one slide. In PowerPoint: File › Export › PDF.
          {pageCount ? ' Uploading again replaces them all.' : ''}
        </p>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => void onDeck(e.target.files?.[0])} />
        <button type="button" className="button button--quiet" disabled={locked} onClick={() => fileRef.current?.click()}>
          {upload ?? (pageCount ? 'Replace the slides' : 'Upload the PDF')}
        </button>
        {upload && <p className="caption">Keep this page open until it finishes.</p>}
      </div>

      <div className="cind__step">
        <p className="label">2 · Sections and questions</p>
        <p className="caption">
          {sections.length} sections · {questionCount} questions. A section runs from the slide after the one before it
          ended on. Tick the right answer for each question — the people sitting it never see which it is.
        </p>
        <input ref={jsonRef} type="file" accept="application/json,.json" hidden onChange={(e) => void onQuestionsFile(e.target.files?.[0])} />
        <button type="button" className="button button--quiet" disabled={locked} onClick={() => jsonRef.current?.click()}>Load sections and questions from a file</button>

        <div className="cind__sections">
          {sections.map((s, i) => {
            const r = ranges[i];
            const name = s.title.trim() ? `“${s.title.trim()}”` : `Section ${i + 1}`;
            const gaps = problems.filter((p) => p.startsWith(`${name} `) || p.startsWith(`${name},`)).length;
            return (
              <details key={i} className="cind__section">
                <summary>
                  <span className="cind__num">{i + 1}</span>
                  <span className="cind__sname">{s.title.trim() || 'Unnamed section'}</span>
                  <span className="cind__smeta">
                    {slidesIn(r) > 0 ? `slides ${r.from}–${r.to}` : 'no slides'} · {s.questions.length} {s.questions.length === 1 ? 'question' : 'questions'}
                    {gaps > 0 && <b className="cind__gaps"> · {gaps} to fix</b>}
                  </span>
                </summary>
                <div className="cind__sbody">
                  <div className="cind__srow">
                    <label className="fieldcell cind__grow"><span className="label">Section name</span>
                      <input className="field field--sm" value={s.title} disabled={locked} onChange={(e) => setSection(i, { title: e.target.value })} /></label>
                    <label className="fieldcell"><span className="label">Ends on slide</span>
                      <input className="field field--sm cind__page" type="number" inputMode="numeric" min={1} max={pageCount || undefined} value={Number.isFinite(s.last_page) ? s.last_page : ''} disabled={locked}
                        onChange={(e) => setSection(i, { last_page: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} /></label>
                  </div>
                  {slidesIn(r) > 0 && pageCount > 0 && (
                    <details className="cind__thumbs">
                      <summary>Show slides {r.from}–{Math.min(r.to, pageCount)}</summary>
                      <div className="cind__strip">
                        {Array.from({ length: Math.max(0, Math.min(r.to, pageCount) - r.from + 1) }, (_, k) => r.from + k).map((p) => (
                          <figure key={p} className="cind__thumb">
                            {draft.pageUrls[p - 1] ? <img src={draft.pageUrls[p - 1]} alt={`Slide ${p}`} loading="lazy" /> : <span className="cind__nothumb" />}
                            <figcaption>{p}</figcaption>
                          </figure>
                        ))}
                      </div>
                    </details>
                  )}

                  {s.questions.map((q, j) => (
                    <fieldset key={j} className="docs__q cind__q">
                      <legend>Question {j + 1}</legend>
                      <input className="field field--sm" value={q.prompt} placeholder="The question" disabled={locked} onChange={(e) => setQuestion(i, j, { prompt: e.target.value })} />
                      {q.options.map((o, k) => (
                        <div key={k} className="docs__opt">
                          <input type="radio" name={`right-${i}-${j}`} checked={q.correct_index === k} disabled={locked} aria-label={`Answer ${k + 1} is the right one`} onChange={() => setQuestion(i, j, { correct_index: k })} />
                          <input className="field field--sm" value={o} placeholder={`Answer ${k + 1}`} disabled={locked} onChange={(e) => setQuestion(i, j, { options: q.options.map((x, n) => (n === k ? e.target.value : x)) })} />
                          <button type="button" className="cind__x" disabled={locked || q.options.length <= 2} aria-label={`Remove answer ${k + 1}`}
                            onClick={() => setQuestion(i, j, { options: q.options.filter((_, n) => n !== k), correct_index: q.correct_index === null || q.correct_index === k ? null : q.correct_index > k ? q.correct_index - 1 : q.correct_index })}>×</button>
                        </div>
                      ))}
                      <p className="cind__qacts">
                        {q.options.length < MAX_OPTIONS && <button type="button" className="cind__link" disabled={locked} onClick={() => setQuestion(i, j, { options: [...q.options, ''] })}>Add an answer</button>}
                        <button type="button" className="cind__link cind__link--bad" disabled={locked} onClick={() => setSection(i, { questions: s.questions.filter((_, n) => n !== j) })}>Remove this question</button>
                        {q.correct_index === null && <span className="cind__gaps">Tick the right answer</span>}
                      </p>
                    </fieldset>
                  ))}
                  <p className="cind__qacts">
                    <button type="button" className="cind__link" disabled={locked} onClick={() => setSection(i, { questions: [...s.questions, { prompt: '', options: ['', '', ''], correct_index: null }] })}>Add a question</button>
                    <button type="button" className="cind__link cind__link--bad" disabled={locked} onClick={() => change(sections.filter((_, n) => n !== i))}>Remove this section</button>
                  </p>
                </div>
              </details>
            );
          })}
        </div>
        <button type="button" className="button button--quiet" disabled={locked}
          onClick={() => change([...sections, { title: '', last_page: pageCount || (sections.at(-1)?.last_page ?? 0) + 1, questions: [] }])}>Add a section</button>
      </div>

      <div className="cind__step">
        <p className="label">3 · Issue it</p>
        {problems.length > 0 ? (
          <>
            <p className="caption">Before it can be issued:</p>
            <ul className="cind__problems">{problems.slice(0, 12).map((p) => <li key={p}>{p}</li>)}{problems.length > 12 && <li>…and {problems.length - 12} more.</li>}</ul>
          </>
        ) : (
          <p className="caption">Nothing is missing: {pageCount} slides, {sections.length} sections, {questionCount} questions.</p>
        )}
        {confirm === null && (
          <div className="cind__actions">
            <button type="button" className="button" disabled={locked || problems.length > 0} onClick={() => setConfirm('issue')}>Issue version {draft.version}</button>
            <button type="button" className="button button--quiet" disabled={locked} onClick={() => setConfirm('discard')}>Discard this draft</button>
          </div>
        )}
        {confirm === 'issue' && (
          <div className="cind__confirm">
            <p className="caption">
              <b>Issue version {draft.version}?</b> Once issued it is frozen — a change after that is a new version.
              {hasIssued ? ' It replaces the version in force for everyone who has not passed yet; they start it from the first section.' : ' Nobody is sent it until you press Send.'}
            </p>
            <div className="cind__actions">
              <button type="button" className="button" disabled={busy} onClick={issue}>{busy ? 'Issuing…' : 'Issue it'}</button>
              <button type="button" className="button button--quiet" disabled={busy} onClick={() => setConfirm(null)}>Not yet</button>
            </div>
          </div>
        )}
        {confirm === 'discard' && (
          <div className="cind__confirm">
            <p className="caption"><b>Discard this draft?</b> Its sections and questions go with it{hasIssued ? '; the version in force is untouched' : ''}.</p>
            <div className="cind__actions">
              <button type="button" className="button" disabled={busy} onClick={discard}>{busy ? 'Discarding…' : 'Discard it'}</button>
              <button type="button" className="button button--quiet" disabled={busy} onClick={() => setConfirm(null)}>Keep it</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Who has done it ──────────────────────────────────────────────────────────

type Asking = { userId: string; kind: 'in_person' | 'cancel' } | null;
const ALREADY_DONE = 'Did the company induction in person, before it moved into the app';

function PeopleList({ orgId, people, canSend }: { orgId: string; people: PersonRow[]; canSend: boolean }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [sendAll, setSendAll] = useState(false);
  const [allDone, setAllDone] = useState(false);
  const [allReason, setAllReason] = useState(ALREADY_DONE);
  const [asking, setAsking] = useState<Asking>(null);
  const [reason, setReason] = useState('');

  const rows = sortPeople(people);
  const sum = summarisePeople(people);
  const willHold = people.filter((p) => (personState(p) === 'not_sent' || personState(p) === 'cancelled') && !p.roles.includes('admin')).length;

  async function send(body: { userId?: string; again?: boolean }, key: string) {
    setBusy(key); setNote(null);
    try {
      const res = await fetch('/api/induction/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orgId, ...body }) });
      const json = (await res.json().catch(() => null)) as { message?: string; error?: { message?: string } } | null;
      if (!res.ok) throw new Error(json?.error?.message ?? 'That did not send.');
      setNote({ kind: 'ok', text: json?.message ?? 'Sent.' });
      setSendAll(false);
      router.refresh();
    } catch (e) {
      setNote({ kind: 'bad', text: first(e) });
    } finally {
      setBusy(null);
    }
  }

  /**
   * Everyone already here did the induction before it moved into the app: record each person who has not been
   * sent it as done in person, one call each, so every row is the same `record_induction_in_person` the single
   * button makes. It needs no induction in force — it is meant to be pressed BEFORE issuing, so that issuing
   * holds nobody already on the books and only people who join afterwards are sent it.
   */
  async function recordAll() {
    const todo = people.filter((p) => personState(p) === 'not_sent' || personState(p) === 'cancelled');
    if (!allReason.trim()) { setNote({ kind: 'bad', text: 'Say when and how they did it.' }); return; }
    setBusy('alldone'); setNote(null);
    let done = 0;
    const failed: string[] = [];
    for (const p of todo) {
      const { error } = await supabase.rpc('record_induction_in_person', { p_org: orgId, p_user: p.user_id, p_reason: allReason });
      if (error) failed.push(`${p.full_name ?? p.email ?? 'someone'} (${error.message.split('\n')[0]})`); else done += 1;
    }
    setNote(failed.length
      ? { kind: 'bad', text: `${done} recorded as done. Not recorded: ${failed.join('; ')}.` }
      : { kind: 'ok', text: `${done} ${done === 1 ? 'person' : 'people'} recorded as having done the induction. They will not be sent it or held.` });
    setAllDone(false); setBusy(null);
    router.refresh();
  }

  async function decide() {
    if (!asking) return;
    setBusy(asking.userId); setNote(null);
    try {
      const fn = asking.kind === 'in_person' ? 'record_induction_in_person' : 'cancel_company_induction';
      const { error } = await supabase.rpc(fn, { p_org: orgId, p_user: asking.userId, p_reason: reason });
      if (error) throw new Error(error.message);
      setNote({ kind: 'ok', text: asking.kind === 'in_person' ? 'Recorded as done in person.' : 'Taken back. They are no longer held at the induction.' });
      setAsking(null); setReason('');
      router.refresh();
    } catch (e) {
      setNote({ kind: 'bad', text: first(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="cind__card">
      <p className="label">Who has done it</p>
      <div className="regs__facts docs__tiles">
        <span className="regs__fact regs__fact--ok"><span className="regs__fact-label">Done</span><span className="regs__fact-text docs__big">{sum.done}</span><span className="regs__fact-sub">of {sum.people} with a login</span></span>
        <span className={`regs__fact${sum.waiting ? ' regs__fact--warn' : ''}`}><span className="regs__fact-label">Sent, not done</span><span className="regs__fact-text docs__big">{sum.waiting}</span><span className="regs__fact-sub">held at the induction until they pass</span></span>
        <span className="regs__fact"><span className="regs__fact-label">Not sent</span><span className="regs__fact-text docs__big">{sum.notSent}</span><span className="regs__fact-sub">using the app as before</span></span>
      </div>
      {note && <p className={note.kind === 'ok' ? 'notice' : 'alert'}>{note.text}</p>}

      {canSend && sum.toSend > 0 && !sendAll && !allDone && (
        <button type="button" className="button" disabled={busy !== null} onClick={() => setSendAll(true)}>Send to everyone who hasn’t been sent it ({sum.toSend})</button>
      )}
      {canSend && sendAll && (
        <div className="cind__confirm">
          <p className="caption">
            <b>Send it to {sum.toSend} {sum.toSend === 1 ? 'person' : 'people'}?</b> Each gets an email with the link.
            {willHold > 0 && <> From that moment {willHold === sum.toSend ? (willHold === 1 ? 'that person is' : 'they are') : willHold === 1 ? 'one of them is' : `${willHold} of them are`} held at the induction when they open the app: the induction and My details open, and nothing else does — no diary, no prestart, no signing in at the gate on their own phone — until they pass. Send it when people have time to sit it; it takes about an hour.</>}
            {' '}Admins are never held.
          </p>
          <div className="cind__actions">
            <button type="button" className="button" disabled={busy !== null} onClick={() => void send({}, 'all')}>{busy === 'all' ? 'Sending…' : `Send to ${sum.toSend}`}</button>
            <button type="button" className="button button--quiet" disabled={busy !== null} onClick={() => setSendAll(false)}>Not yet</button>
          </div>
        </div>
      )}
      {!canSend && <p className="caption">Nothing is in force, so nobody can be sent it and nobody is held. Issuing the induction sends it to nobody already here — only to people who join afterwards, and to whoever you send it to.</p>}

      {sum.toSend > 0 && !allDone && !sendAll && (
        <button type="button" className="button button--quiet" disabled={busy !== null} onClick={() => { setAllDone(true); setNote(null); }}>Everyone here has already done it — record all {sum.toSend}</button>
      )}
      {allDone && (
        <div className="cind__confirm">
          <p className="caption">
            <b>Record {sum.toSend} {sum.toSend === 1 ? 'person' : 'people'} as having done the induction?</b> Everyone
            listed as Not sent is put on record as done in person. They are never sent it and never held at it. It is
            final, like a pass, and cannot be undone — if someone listed still needs to sit it, press Not yet and use
            Done in person on each of the others instead. People who join after this still get it.
          </p>
          <input className="field field--sm" value={allReason} placeholder="When and how they did it" onChange={(e) => setAllReason(e.target.value)} />
          <div className="cind__actions">
            <button type="button" className="button" disabled={busy !== null || !allReason.trim()} onClick={() => void recordAll()}>{busy === 'alldone' ? 'Recording…' : `Record all ${sum.toSend}`}</button>
            <button type="button" className="button button--quiet" disabled={busy !== null} onClick={() => setAllDone(false)}>Not yet</button>
          </div>
        </div>
      )}

      <Fold label="People" count={rows.length} phoneOnly>
        <table className="docs__table cind__people">
          <thead><tr><th>Person</th><th>On</th><th>Induction</th><th /></tr></thead>
          <tbody>
            {rows.map((p) => {
              const state = personState(p);
              const mine = asking?.userId === p.user_id;
              return (
                <tr key={p.user_id}>
                  <td><b>{p.full_name ?? p.email ?? 'No name'}</b>{p.full_name && p.email ? <span className="cind__sub">{p.email}</span> : null}</td>
                  <td>{p.roles.map((r) => ROLE_LABEL[r as MemberRole] ?? r).join(', ')}<span className="cind__sub">{p.jobs.join(', ')}</span></td>
                  <td>
                    <span className={`cind__pill cind__pill--${state}`}>{STATE_LABEL[state]}</span>
                    <span className="cind__sub">
                      {state === 'passed' && <>{fmtPerthDate(p.passed_at)}{p.version ? ` · version ${p.version}` : ''}{p.tries ? ` · ${p.tries} ${p.tries === 1 ? 'try' : 'tries'}` : ''}</>}
                      {state === 'in_person' && <>{fmtPerthDate(p.decided_at)}{p.reason ? ` · ${p.reason}` : ''}</>}
                      {state === 'cancelled' && <>{fmtPerthDate(p.decided_at)}{p.reason ? ` · ${p.reason}` : ''}</>}
                      {state === 'pending' && <>
                        sent {fmtPerthDate(p.sent_at)}{p.notified_at ? '' : ' · no note reached them yet'}
                        {p.tries ? ` · ${p.sections_passed} ${p.sections_passed === 1 ? 'section' : 'sections'} passed, ${p.tries} ${p.tries === 1 ? 'try' : 'tries'}` : ' · not started'}
                        {heldAtDoor(p) ? '' : ' · not held (admin)'}
                      </>}
                    </span>
                  </td>
                  <td><div className="cind__rowacts">
                    {canSend && (state === 'not_sent' || state === 'cancelled') && <button type="button" className="cind__link" disabled={busy !== null} onClick={() => void send({ userId: p.user_id }, p.user_id)}>{busy === p.user_id ? 'Sending…' : 'Send'}</button>}
                    {canSend && state === 'pending' && <button type="button" className="cind__link" disabled={busy !== null} onClick={() => void send({ userId: p.user_id, again: true }, p.user_id)}>{busy === p.user_id ? 'Sending…' : 'Send again'}</button>}
                    {state !== 'passed' && state !== 'in_person' && <button type="button" className="cind__link" disabled={busy !== null} onClick={() => { setAsking({ userId: p.user_id, kind: 'in_person' }); setReason(''); }}>Done in person</button>}
                    {state === 'pending' && <button type="button" className="cind__link cind__link--bad" disabled={busy !== null} onClick={() => { setAsking({ userId: p.user_id, kind: 'cancel' }); setReason(''); }}>Take it back</button>}
                    {mine && asking && (
                      <span className="cind__ask">
                        <input className="field field--sm" autoFocus value={reason} placeholder={asking.kind === 'in_person' ? 'When, and who took them through it' : 'Why it is being taken back'} onChange={(e) => setReason(e.target.value)} />
                        <button type="button" className="cind__link" disabled={busy !== null || !reason.trim()} onClick={() => void decide()}>{asking.kind === 'in_person' ? 'Record it' : 'Take it back'}</button>
                        <button type="button" className="cind__link" disabled={busy !== null} onClick={() => setAsking(null)}>Cancel</button>
                      </span>
                    )}
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Fold>
      <p className="caption">Done in person is final, like a pass: use it for someone taken through the induction face to face, and say when and by whom.</p>
    </div>
  );
}
