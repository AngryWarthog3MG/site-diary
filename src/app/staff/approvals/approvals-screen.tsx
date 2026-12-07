'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Fold } from '@/components/fold';
import { ROLES, ROLE_LABEL } from '@/lib/roles';
import type { MemberRole } from '@/types/database';
import { ageOn, changes, STATUS_LABEL, ticketLabel, type PersonDetails, type RequestStatus } from '@/lib/signup/model';
import { ticketState } from '@/lib/staff/model';
import { fmtDate, fmtPerthDate } from '@/lib/pdf/dates';

export interface ApprovalTicket { id: string; type: string; number: string | null; issuedOn: string | null; expiresOn: string | null; notes: string | null; photoUrl: string | null }
export interface ApprovalRequest {
  id: string;
  kind: 'signup' | 'update';
  name: string;
  email: string | null;
  employer: string | null;
  createdAt: string;
  emailConfirmed: boolean;
  asked: PersonDetails;
  /** An update: what the record holds now. */
  current: PersonDetails | null;
  /** A sign-up whose name is already on the staff list: the name as it stands there. */
  alreadyOnList: string | null;
  /** A sign-up whose email already carries a login: whose. */
  existingLogin: string | null;
  tickets: ApprovalTicket[];
}
export interface DecidedRequest { id: string; kind: 'signup' | 'update'; status: RequestStatus; name: string; reason: string | null; by: string | null; at: string | null }
interface Job { id: string; code: string; name: string }

function Tickets({ tickets, taken, onToggle, today }: { tickets: ApprovalTicket[]; taken: Set<string>; onToggle: (id: string) => void; today: string }) {
  if (tickets.length === 0) return <p className="caption">No tickets sent.</p>;
  return (
    <div className="ap__tickets">
      {tickets.map((t) => {
        const state = ticketState(t.expiresOn, today);
        return (
          <label key={t.id} className="ap__ticket">
            <input type="checkbox" checked={taken.has(t.id)} onChange={() => onToggle(t.id)} />
            {t.photoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <a href={t.photoUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><img className="pf__thumb" src={t.photoUrl} alt={`${ticketLabel(t.type, t.notes)} card`} /></a>
              : <span className="md__nophoto">No photo</span>}
            <span>
              <strong>{ticketLabel(t.type, t.notes)}</strong>{t.number ? ` · ${t.number}` : ''}
              <br />
              <span className={`md__state md__state--${state}`}>
                {t.issuedOn ? `Issued ${fmtDate(t.issuedOn)} · ` : ''}{t.expiresOn ? `${state === 'expired' ? 'Expired' : 'Expires'} ${fmtDate(t.expiresOn)}` : 'No expiry given'}
              </span>
            </span>
          </label>
        );
      })}
      <p className="caption">Tick the tickets you have checked. An unticked one is left out and can be added later on People.</p>
    </div>
  );
}

function Card({ r, jobs, orgName, today, onDone }: { r: ApprovalRequest; jobs: Job[]; orgName: string; today: string; onDone: (message: string) => void }) {
  const [name, setName] = useState(r.alreadyOnList ?? r.name);
  const [staffRole, setStaffRole] = useState('');
  const [title, setTitle] = useState<MemberRole>('labourer');
  const [picked, setPicked] = useState<Set<string>>(new Set(jobs.length === 1 ? [jobs[0].id] : []));
  const [taken, setTaken] = useState<Set<string>>(new Set(r.tickets.map((t) => t.id)));
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toggle = (set: Set<string>, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };

  const decide = async (action: 'approve' | 'decline') => {
    setError(null);
    if (action === 'approve' && r.kind === 'signup' && picked.size === 0) { setError('Tick at least one job — that is what their login opens.'); return; }
    if (action === 'decline' && !reason.trim()) { setError('Say why it is declined.'); return; }
    setBusy(action === 'approve' ? 'Approving…' : 'Declining…');
    try {
      const res = await fetch(`/api/people/requests/${r.id}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'decline' ? { action, reason } : { action, name, staffRole, title, jobs: [...picked], tickets: [...taken] }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) { setError(body?.error?.message ?? 'It did not go through. Try again.'); return; }
      onDone(body?.message ?? 'Done.');
    } catch {
      setError('It did not go through. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const diff = r.current ? changes(r.current, r.asked) : [];
  const a = r.asked;

  return (
    <article className="ap__card">
      <header className="ap__head">
        <h3 className="ap__name">{r.name}</h3>
        <span className="caption">{r.kind === 'signup' ? 'Signed up' : 'Asked for a change'} {fmtPerthDate(r.createdAt)}</span>
      </header>

      {r.kind === 'signup' ? (
        <>
          {!r.emailConfirmed && <p className="alert">They have not confirmed their email yet. If you approve now, check the address with them first — it becomes their login.</p>}
          {r.existingLogin && <p className="notice">This email already has a login ({r.existingLogin}). Approving keeps that login and puts it on the jobs you tick.</p>}
          {r.alreadyOnList && <p className="notice">{r.alreadyOnList} is already on the staff list. Approving gives them a login and fills in what is blank — nothing already recorded is overwritten.</p>}
          <dl className="md__list">
            <div className="md__row"><dt>Email</dt><dd>{r.email}{r.emailConfirmed ? <span className="ap__ok"> · confirmed</span> : ''}</dd></div>
            <div className="md__row"><dt>Mobile</dt><dd>{a.phone}</dd></div>
            <div className="md__row"><dt>Works for</dt><dd>{r.employer ?? orgName}</dd></div>
            <div className="md__row"><dt>Emergency contact</dt><dd>{a.emergencyContact}</dd></div>
            <div className="md__row"><dt>Date of birth</dt><dd>{a.dateOfBirth ? `${fmtDate(a.dateOfBirth)} (${ageOn(a.dateOfBirth, today)})` : '—'}</dd></div>
            <div className="md__row"><dt>Address</dt><dd>{a.address ?? '—'}</dd></div>
            <div className="md__row"><dt>Medical</dt><dd>{a.medical ?? '—'}</dd></div>
          </dl>
        </>
      ) : (
        <>
          {diff.length === 0 && <p className="caption">No detail is changed — only the tickets below.</p>}
          {diff.length > 0 && (
            <dl className="md__list">
              {diff.map((c) => (
                <div key={c.field} className="md__row">
                  <dt>{c.label}</dt>
                  <dd>
                    <span className="ap__was">{c.was ? (c.field === 'dateOfBirth' ? fmtDate(c.was) : c.was) : 'Not recorded'}</span>
                    <span aria-hidden> → </span>
                    <strong>{c.field === 'dateOfBirth' ? fmtDate(c.now) : c.now}</strong>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}

      <h4 className="ap__sub">Tickets and licences</h4>
      <Tickets tickets={r.tickets} taken={taken} onToggle={(id) => setTaken((s) => toggle(s, id))} today={today} />

      {r.kind === 'signup' && (
        <div className="ap__set">
          <h4 className="ap__sub">Approve as</h4>
          <label className="caption">Name on the sheets
            <input className="field field--sm" type="text" value={name} onChange={(e) => setName(e.target.value)} disabled={Boolean(r.alreadyOnList)} />
          </label>
          <label className="caption">Role on the sheets (optional)
            <input className="field field--sm" type="text" value={staffRole} onChange={(e) => setStaffRole(e.target.value)} placeholder="Labourer, Machine operator…" />
          </label>
          <label className="caption">What their login can do
            <select className="field field--sm" value={title} onChange={(e) => setTitle(e.target.value as MemberRole)}>
              {ROLES.map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}
            </select>
          </label>
          <fieldset className="ap__jobs">
            <legend className="caption">Put them on</legend>
            {jobs.length === 0 && <p className="alert">You do not manage people on any job, so you cannot approve a sign-up. An admin can.</p>}
            {jobs.map((j) => (
              <label key={j.id} className="ap__job"><input type="checkbox" checked={picked.has(j.id)} onChange={() => setPicked((s) => toggle(s, j.id))} /> {j.code} · {j.name}</label>
            ))}
          </fieldset>
        </div>
      )}

      {error && <p className="alert" role="alert">{error}</p>}
      {!declining ? (
        <div className="ap__actions">
          <button type="button" className="button" disabled={Boolean(busy) || (r.kind === 'signup' && jobs.length === 0)} onClick={() => void decide('approve')}>{busy ?? 'Approve'}</button>
          <button type="button" className="button button--quiet" disabled={Boolean(busy)} onClick={() => { setDeclining(true); setError(null); }}>Decline…</button>
        </div>
      ) : (
        <div className="ap__decline">
          <label className="caption">Why it is declined (kept on the record{r.kind === 'update' ? ', and shown to them' : ''})
            <input className="field field--sm" type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={r.kind === 'signup' ? 'Not someone we know' : 'The card photo is unreadable — send it again'} />
          </label>
          <div className="ap__actions">
            <button type="button" className="button" disabled={Boolean(busy)} onClick={() => void decide('decline')}>{busy ?? 'Decline'}</button>
            <button type="button" className="button button--quiet" disabled={Boolean(busy)} onClick={() => setDeclining(false)}>Back</button>
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * The office's approvals (README R197). Each card is one request, decided once. The list is re-read from the
 * server after every decision — these are live writes at a desk, never queued.
 */
export function ApprovalsScreen({ orgId, orgName, today, requests, decided, jobs, signupOpen, isAdmin, signupUrl }: {
  orgId: string; orgName: string; today: string; requests: ApprovalRequest[]; decided: DecidedRequest[]; jobs: Job[];
  signupOpen: boolean; isAdmin: boolean; signupUrl: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(signupOpen);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const setSignups = async (next: boolean) => {
    setError(null); setBusy(true);
    const { error: e } = await createClient().rpc('set_signup_open', { p_org: orgId, p_open: next });
    setBusy(false);
    if (e) { setError(e.message.split('\n')[0]); return; }
    setOpen(next);
    setNote(next ? 'Sign-ups are open. Anyone with the link can send their details; nothing happens until you approve.' : 'Sign-ups are closed. The sign-up page now tells people to ask the office.');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(signupUrl); setCopied(true); } catch { setCopied(false); }
  };
  const done = (message: string) => { setNote(message); router.refresh(); };

  const signups = requests.filter((r) => r.kind === 'signup' && r.emailConfirmed);
  const unconfirmed = requests.filter((r) => r.kind === 'signup' && !r.emailConfirmed);
  const updates = requests.filter((r) => r.kind === 'update');
  const card = (r: ApprovalRequest) => <Card key={r.id} r={r} jobs={jobs} orgName={orgName} today={today} onDone={done} />;

  return (
    <div className="ap">
      <section className={`ap__switch${open ? ' ap__switch--open' : ''}`}>
        <div>
          <strong>Sign-ups are {open ? 'open' : 'closed'}</strong>
          <p className="caption">
            {open
              ? <>People sign up from the Sign up line on the login page, or straight at <span className="ap__url">{signupUrl}</span>.</>
              : 'The sign-up page tells people to ask the office. Open it when you are taking people on.'}
          </p>
        </div>
        <div className="ap__actions">
          {open && <button type="button" className="button button--quiet" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy the link'}</button>}
          {isAdmin
            ? <button type="button" className="button button--quiet" disabled={busy} onClick={() => void setSignups(!open)}>{open ? 'Close sign-ups' : 'Open sign-ups'}</button>
            : <span className="caption">An admin opens and closes them.</span>}
        </div>
      </section>
      {note && <p className="notice" role="status">{note}</p>}
      {error && <p className="alert" role="alert">{error}</p>}

      <h2 className="ap__h">Sign-ups to approve{signups.length ? ` · ${signups.length}` : ''}</h2>
      {signups.length === 0 && <p className="caption">Nobody is waiting.</p>}
      {signups.map(card)}

      <h2 className="ap__h">Changes people have asked for{updates.length ? ` · ${updates.length}` : ''}</h2>
      {updates.length === 0 && <p className="caption">Nothing is waiting.</p>}
      {updates.map(card)}

      {unconfirmed.length > 0 && (
        <Fold label="Signed up, email not confirmed" count={unconfirmed.length}>
          <p className="caption">These people sent their details but have not tapped the link in their email. It may be a mistyped address, or junk.</p>
          {unconfirmed.map(card)}
        </Fold>
      )}

      {decided.length > 0 && (
        <Fold label="Already decided" count={decided.length}>
          <ul className="ap__decided">
            {decided.map((d) => (
              <li key={d.id}>
                <strong>{d.name}</strong> · {d.kind === 'signup' ? 'sign-up' : 'change'} · {STATUS_LABEL[d.status].toLowerCase()}
                {d.at ? ` ${fmtPerthDate(d.at)}` : ''}{d.by && d.status !== 'withdrawn' ? ` by ${d.by}` : ''}{d.reason ? ` — ${d.reason}` : ''}
              </li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}
