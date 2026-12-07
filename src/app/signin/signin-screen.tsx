'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import * as outbox from '@/lib/outbox/store';
import { runOrQueue } from '@/lib/outbox/sync';
import { normaliseName } from '@/lib/crew/tickets';
import {
  PERSON_KINDS, KIND_LABEL, splitDay, eventClock, hoursOnSite, outClock, leftAtStated, recordedAt,
  mustAskLeavingTime, leavingTimeProblem, statedInstant, awstClock,
  type PersonKind, type SignInRow,
} from '@/lib/signin/register';
import { perthClock } from '@/lib/home/shift';
import { ReminderToggle } from '@/components/reminder-toggle';
import { normaliseCompany, VERDICT_LABEL, type Verdict } from '@/lib/subcontractors/model';

type Row = SignInRow & { signed_in_by: string | null; signed_out_by?: string | null; pending?: boolean; self_signed?: boolean; contact?: string | null };

interface Props {
  projectId: string;
  date: string;
  isToday: boolean;
  /** Today on site, so the screen knows an earlier day's row from today's. */
  today: string;
  /** Names of whoever signed people out, by account id, for "time given by". Missing ones are simply not named. */
  names?: Record<string, string>;
  rows: Row[];
  crew: string[];
  /** Normalised names inducted on this job, as of now. */
  inducted: string[];
  canRun: boolean;
  userId: string;
  /** The organisation's subcontractors and their paperwork verdict today. */
  companies?: Array<{ name: string; key: string; verdict: Verdict }>;
  /** The signed-in person's own name, for the one-tap "Sign in, {name}" button. */
  self?: string | null;
  /** A labourer: their own sign-in and sign-out only — nobody else's, and no register tools. */
  selfOnly?: boolean;
}

/**
 * The gate, on the phone. Tap a crew name to sign them in; type anyone else.
 * Sign-outs are one tap. With no signal every tap is queued and replayed
 * in order; the id and the time are the phone's, the arrival is the server's.
 */
export function SignInScreen(props: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(props.rows);
  const [inductedSet, setInductedSet] = useState(() => new Set(props.inducted));
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [kind, setKind] = useState<PersonKind>('subcontractor');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  /** The "when did they leave?" panel: one row's, or everyone still on site (README R196). */
  const [asking, setAsking] = useState<{ id: string; time: string } | null>(null);
  // The site's clock, read after the page is on the phone (never during the server's render) and kept current,
  // because whether a tap can stand for the leaving time depends on the hour.
  const [clock, setClock] = useState<string | null>(null);
  useEffect(() => {
    const tick = () => setClock(perthClock());
    tick();
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);
  /** Gate duty: may sign anyone out, and may say when they left. */
  const canState = props.canRun && !props.selfOnly;
  /** An earlier day's row, or late today: a tap now is not when they left, so the gate asks. */
  const late = clock != null && mustAskLeavingTime(props.date, props.today, clock);

  const { onSite, left } = useMemo(() => splitDay(rows), [rows]);
  const onSiteNames = useMemo(() => new Set(onSite.map((r) => normaliseName(r.person_name))), [onSite]);
  const crewOff = props.crew.filter((c) => !onSiteNames.has(normaliseName(c)));
  const selfKey = props.self ? normaliseName(props.self) : null;
  const isSelf = (row: Row) => selfKey != null && normaliseName(row.person_name) === selfKey;
  const selfOpen = selfKey ? onSite.find(isSelf) ?? null : null;
  /** Whether this person may act on this row: everyone they can, or only their own when selfOnly. */
  const mayAct = (row: Row) => props.canRun && (!props.selfOnly || isSelf(row));

  async function signIn(personName: string, personKind: PersonKind, personCompany: string | null) {
    const trimmed = personName.trim();
    if (!trimmed) return;
    if (onSiteNames.has(normaliseName(trimmed))) {
      setError(`${trimmed} is already on site.`);
      return;
    }
    setBusy(trimmed);
    setError(null);
    const id = outbox.newId();
    const at = new Date().toISOString();
    const optimistic: Row = {
      id, person_name: trimmed, company: personCompany, person_kind: personKind,
      inducted: inductedSet.has(normaliseName(trimmed)),
      signed_in_at: at, signed_in_on_device_at: at, signed_out_at: null, signed_out_on_device_at: null,
      signed_in_by: props.userId, pending: true,
    };
    try {
      const live = async () => {
        const supabase = createClient();
        const { error: insErr } = await supabase.from('site_signins').insert({
          id, project_id: props.projectId, signin_date: props.date, person_name: trimmed,
          company: personCompany, person_kind: personKind, signed_in_on_device_at: at, signed_in_by: props.userId,
        });
        if (insErr) throw new Error(insErr.message);
      };
      const queue = () => outbox.enqueue({
        kind: 'signin_in', projectId: props.projectId, subjectId: id,
        payload: { date: props.date, name: trimmed, company: personCompany, kind: personKind, at, by: props.userId },
      }).then(() => undefined);
      const outcome = await runOrQueue(live, queue);
      setRows((prev) => [...prev, { ...optimistic, pending: outcome !== 'sent' }]);
      setName('');
      setCompany('');
      if (outcome === 'sent') router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That sign-in did not save.');
    } finally {
      setBusy(null);
    }
  }

  /**
   * Sign someone out. `leftAt` is the time gate duty says they left (README R196); without it the tap is the time.
   * The tap's own clock is recorded either way, so the register says both when they left and when that was written down.
   */
  async function signOut(row: Row, leftAt?: string): Promise<boolean> {
    setBusy(row.id);
    setError(null);
    const at = new Date().toISOString();
    try {
      const live = async () => {
        const supabase = createClient();
        const { data, error: upErr } = await supabase.from('site_signins')
          .update({ signed_out_at: at, signed_out_on_device_at: at, ...(leftAt ? { signed_out_stated_at: leftAt } : {}) }).eq('id', row.id).select('id');
        if (upErr) throw new Error(upErr.message);
        if (!data || data.length === 0) throw new Error('That sign-out was not recorded — it may already be signed out. Refresh.');
      };
      const queue = () => outbox.enqueue({
        kind: 'signin_out', projectId: props.projectId, subjectId: row.id,
        payload: { at, date: props.date, name: row.person_name, ...(leftAt ? { leftAt } : {}) },
      }).then(() => undefined);
      const outcome = row.pending ? (await queue(), 'queued' as const) : await runOrQueue(live, queue);
      setRows((prev) => prev.map((r) => (r.id === row.id
        ? { ...r, signed_out_at: at, signed_out_on_device_at: at, signed_out_stated_at: leftAt ?? null, signed_out_by: props.userId }
        : r)));
      if (outcome === 'sent') router.refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That sign-out did not save.');
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function signOutEveryone() {
    for (const row of onSite) await signOut(row);
  }

  /** The panel's answer: one person, or everyone still on site, signed out at the time given. */
  async function signOutAt() {
    if (!asking) return;
    const targets = asking.id === 'all' ? onSite : onSite.filter((r) => r.id === asking.id);
    const leftAt = statedInstant(props.date, asking.time);
    if (!leftAt) { setError('Give the time they left, as hours and minutes.'); return; }
    const skipped: string[] = [];
    let failed = false;
    for (const row of targets) {
      const problem = leavingTimeProblem(row, props.date, asking.time);
      if (problem) { skipped.push(`${row.person_name} — ${problem}`); continue; }
      if (!(await signOut(row, leftAt))) { failed = true; break; }
    }
    if (failed) return;
    if (skipped.length > 0) setError(`Not signed out: ${skipped.join(' ')}`);
    else setAsking(null);
  }

  /** The panel under a row (or under the heading, for everyone): the time they left, on the day they signed in. */
  const askPanel = (who: string) => asking && (
    <div className="signin__ask">
      <label className="fieldcell">
        <span className="label">What time did {who} leave{props.isToday ? '' : ' that day'}?</span>
        <input
          className="field field--sm" type="time" value={asking.time} autoFocus
          onChange={(e) => setAsking({ ...asking, time: e.target.value })}
        />
      </label>
      <div className="signin__askbtns">
        <button type="button" className="button" disabled={busy != null || !asking.time} onClick={() => void signOutAt()}>
          {busy != null ? 'Signing out…' : asking.time ? `Sign out at ${asking.time}` : 'Sign out'}
        </button>
        <button type="button" className="linklike" disabled={busy != null} onClick={() => { setAsking(null); setError(null); }}>Cancel</button>
      </div>
      <p className="caption">The register keeps the time you give as when they left, and shows that you gave it and when.</p>
    </div>
  );

  /** A wrong tap, undone by the person who tapped it, while the row is open. Needs signal. */
  async function undo(row: Row) {
    setBusy(row.id);
    setError(null);
    try {
      if (row.pending) {
        // Never reached the server: take it out of the queue and it never will.
        for (const item of await outbox.forSubject(row.id)) await outbox.remove(item.id);
        setRows((prev) => prev.filter((r) => r.id !== row.id));
        return;
      }
      const supabase = createClient();
      const { data, error: delErr } = await supabase.from('site_signins').delete().eq('id', row.id).select('id');
      if (delErr) throw new Error(delErr.message);
      if (!data || data.length === 0) throw new Error('That sign-in could not be removed — only whoever recorded it can, and only while it is open.');
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not undo that sign-in.');
    } finally {
      setBusy(null);
    }
  }

  async function inductNow(personName: string) {
    setError(null);
    try {
      const supabase = createClient();
      const { error: insErr } = await supabase.from('crew_inductions').insert({ project_id: props.projectId, person_name: personName, inducted_by: props.userId });
      if (insErr) throw new Error(insErr.message);
      setInductedSet((prev) => new Set([...prev, normaliseName(personName)]));
    } catch (err) {
      setError(err instanceof Error ? `Could not record the induction: ${err.message}` : 'Could not record the induction.');
    }
  }

  async function registerPdf() {
    setPdfBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/signin/pdf?project=${props.projectId}&date=${props.date}`, { method: 'POST' });
      const body = (await res.json()) as { url?: string; error?: { message?: string } };
      if (!res.ok || !body.url) throw new Error(body.error?.message ?? 'The register PDF could not be made.');
      window.open(body.url, '_blank', 'noopener');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The register PDF could not be made.');
    } finally {
      setPdfBusy(false);
    }
  }

  const inductedNow = (row: Row) => row.inducted || inductedSet.has(normaliseName(row.person_name));
  const companyFlag = (row: Row) => {
    if (!row.company || !props.companies) return null;
    const match = props.companies.find((c) => c.key === normaliseCompany(row.company ?? ''));
    if (!match) return row.person_kind === 'subcontractor' ? 'company not on the subcontractor list' : null;
    return match.verdict === 'compliant' ? null : VERDICT_LABEL[match.verdict].toUpperCase();
  };

  return (
    <section className="signin">
      {error && <p className="alert" role="alert">{error}</p>}

      {props.canRun && props.self && props.isToday && (
        <button
          type="button"
          className={`selfbtn${selfOpen ? ' selfbtn--out' : ''}`}
          disabled={busy != null}
          onClick={() => {
            if (!selfOpen) { void signIn(props.self!, 'crew', null); return; }
            // Late, and theirs to state: ask when they left rather than record now as the time.
            if (canState && late) { setAsking({ id: selfOpen.id, time: '' }); return; }
            void signOut(selfOpen);
          }}
        >
          <span className="selfbtn__what">{busy != null ? '…' : selfOpen ? 'Sign out' : 'Sign in'}</span>
          <span className="selfbtn__who">{props.self}{selfOpen ? ` · in since ${eventClock(selfOpen.signed_in_on_device_at, selfOpen.signed_in_at)}` : ''}</span>
        </button>
      )}
      {props.selfOnly && selfOpen && late && props.isToday && (
        <p className="notice gap signin__latenote">
          It is after 6 pm. Signing out now records now as the time you left. If you left earlier, ask your supervisor
          or leading hand to sign you out with the time you left.
        </p>
      )}
      {props.canRun && props.self && props.isToday && <ReminderToggle what="signout" />}

      <div className="signin__head">
        <h2 className="signin__title">On site now <span className="count">{onSite.length}</span></h2>
        {canState && onSite.length > 0 && (
          late ? (
            <button type="button" className="linklike" disabled={busy != null} onClick={() => setAsking({ id: 'all', time: '' })}>Everyone left at…</button>
          ) : (
            <span className="signin__headbtns">
              <button type="button" className="linklike" disabled={busy != null} onClick={() => void signOutEveryone()}>Sign everyone out</button>
              <button type="button" className="linklike" disabled={busy != null} onClick={() => setAsking({ id: 'all', time: '' })}>Everyone left earlier…</button>
            </span>
          )
        )}
      </div>
      {canState && late && onSite.length > 0 && (
        <p className="caption signin__latecap">
          {props.isToday
            ? 'It is after 6 pm, so a tap now is not when they left. Sign each person out with the time they left.'
            : 'Still open from this day. Sign each person out with the time they left that day.'}
        </p>
      )}
      {asking?.id === 'all' && askPanel('everyone still signed in')}
      {onSite.length === 0 ? (
        <p className="nil">Nobody signed in{props.isToday ? ' yet' : ''}.</p>
      ) : (
        <ul className="signin__list">
          {onSite.map((row) => (
            <li key={row.id} className={`signin__row${row.pending ? ' signin__row--pending' : ''}`}>
              <div className="signin__who">
                <span className="signin__name">{row.person_name}</span>
                <span className="signin__meta">
                  {row.person_kind !== 'crew' ? KIND_LABEL[row.person_kind] : 'Crew'}
                  {row.company ? ` · ${row.company}` : ''}
                  {' · in '}{eventClock(row.signed_in_on_device_at, row.signed_in_at)}
                  {row.self_signed ? ' · via the gate' : ''}{row.contact ? ` · ${row.contact}` : ''}
                  {row.pending ? ' · waiting for signal' : ''}
                </span>
                {companyFlag(row) && <span className="signin__flag">{companyFlag(row)}</span>}
                {row.inducted === false && !inductedNow(row) ? (
                  <span className="signin__flag">
                    NOT INDUCTED
                    {props.canRun && !props.selfOnly && <button type="button" className="linklike" onClick={() => void inductNow(row.person_name)}>Inducted now</button>}
                  </span>
                ) : row.inducted === false ? (
                  <span className="signin__ok">Inducted since sign-in</span>
                ) : null}
              </div>
              {mayAct(row) && (
                <div className="signin__actions">
                  {canState && late ? (
                    <button type="button" className="button button--quiet signin__out" disabled={busy != null} onClick={() => setAsking({ id: row.id, time: '' })}>
                      {busy === row.id ? '…' : 'Sign out…'}
                    </button>
                  ) : (
                    <button type="button" className="button button--quiet signin__out" disabled={busy != null} onClick={() => void signOut(row)}>
                      {busy === row.id ? '…' : 'Sign out'}
                    </button>
                  )}
                  {canState && !late && (
                    <button type="button" className="linklike signin__undo" disabled={busy != null} onClick={() => setAsking({ id: row.id, time: '' })}>Left earlier…</button>
                  )}
                  {row.signed_in_by === props.userId && (
                    <button type="button" className="linklike signin__undo" disabled={busy != null} onClick={() => void undo(row)}>Wrong tap</button>
                  )}
                </div>
              )}
              {asking?.id === row.id && askPanel(row.person_name)}
            </li>
          ))}
        </ul>
      )}

      {props.canRun && !props.selfOnly && (
        <div className="item signin__add">
          <p className="label">Sign someone in</p>
          {crewOff.length > 0 && (
            <div className="crewchips">
              {crewOff.map((c) => (
                <button key={c} type="button" className="quotebtn crewchip" disabled={busy != null} onClick={() => void signIn(c, 'crew', null)}>
                  + {c}
                </button>
              ))}
            </div>
          )}
          <label className="fieldcell">
            <span className="label">Name</span>
            <input className="field field--sm" value={name} placeholder="Someone not on the crew list" onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="signin__grid">
            <label className="fieldcell">
              <span className="label">Company</span>
              <input className="field field--sm" value={company} list="signin-companies" placeholder="Optional" onChange={(e) => setCompany(e.target.value)} />
              <datalist id="signin-companies">{(props.companies ?? []).map((c) => <option key={c.name} value={c.name} />)}</datalist>
            </label>
            <label className="fieldcell fieldcell--narrow">
              <span className="label">Here as</span>
              <select className="field field--sm" value={kind} onChange={(e) => setKind(e.target.value as PersonKind)}>
                {PERSON_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </label>
          </div>
          <button type="button" className="button" disabled={busy != null || !name.trim()} onClick={() => void signIn(name, kind, company.trim() || null)}>
            {busy === name.trim() && name.trim() ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      )}

      {left.length > 0 && (
        <>
          <h2 className="signin__title" style={{ marginTop: '1.25rem' }}>Left <span className="count">{left.length}</span></h2>
          <ul className="signin__list signin__list--left">
            {left.map((row) => (
              <li key={row.id} className="signin__row">
                <div className="signin__who">
                  <span className="signin__name">{row.person_name}</span>
                  <span className="signin__meta">
                    {row.person_kind !== 'crew' ? KIND_LABEL[row.person_kind] : 'Crew'}
                    {row.company ? ` · ${row.company}` : ''}
                    {' · '}{eventClock(row.signed_in_on_device_at, row.signed_in_at)} to {outClock(row)}
                    {hoursOnSite(row) != null ? ` · ${hoursOnSite(row)} h` : ''}
                  </span>
                  {leftAtStated(row) && (
                    <span className="signin__stated">
                      Left {awstClock(row.signed_out_stated_at)} — time given
                      {row.signed_out_by && (props.names?.[row.signed_out_by] ?? (row.signed_out_by === props.userId ? props.self : null))
                        ? ` by ${props.names?.[row.signed_out_by] ?? props.self}` : ' at sign-out'}
                      , recorded {recordedAt(row, props.date)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {rows.length > 0 && !props.selfOnly && (
        <button type="button" className="button button--quiet" style={{ marginTop: '1rem' }} disabled={pdfBusy} onClick={() => void registerPdf()}>
          {pdfBusy ? 'Making the register…' : 'Register PDF for the day'}
        </button>
      )}
    </section>
  );
}
