'use client';

import Link from 'next/link';
import { useState } from 'react';
import { DetailFields, TicketInputs, emptyDetails, ticketPayload, uploadTicketPhotos, type DetailValues, type TicketDraft } from '@/components/person-fields';
import { validateSignup } from '@/lib/signup/model';

interface Sent { id: string; uploadKey: string | null; tickets: string[]; emailed: boolean; ticketsSaved: boolean; photos: { sent: number; failed: number } }

/**
 * The sign-up form. One send: the details and tickets first, then each ticket's photograph. What happened is
 * said exactly — sent, which photographs did not make it, whether the confirmation email went — because the
 * person has no account to come back and check with.
 */
export function SignupForm({ orgs, today }: { orgs: Array<{ id: string; name: string }>; today: string }) {
  const [orgId, setOrgId] = useState(orgs.length === 1 ? orgs[0].id : '');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [ownEmployee, setOwnEmployee] = useState<boolean | null>(null);
  const [employer, setEmployer] = useState('');
  const [details, setDetails] = useState<DetailValues>(emptyDetails);
  const [tickets, setTickets] = useState<TicketDraft[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const org = orgs.find((o) => o.id === orgId) ?? null;

  const sendPhotos = (s: { id: string; uploadKey: string | null; tickets: string[] }) =>
    uploadTicketPhotos(tickets, s.tickets, async (ticketId, photo) => {
      if (!s.uploadKey) return false;
      const form = new FormData();
      form.set('id', s.id); form.set('key', s.uploadKey); form.set('ticket', ticketId);
      form.set('file', photo.blob, `ticket.${photo.extension}`);
      const res = await fetch('/api/signup/photo', { method: 'POST', body: form });
      return res.ok;
    });

  const submit = async () => {
    setError(null);
    if (!org) { setError('Pick the company you are signing up with.'); return; }
    const payload = { orgId: org.id, name, email, ownEmployee, employer, ...details, tickets: ticketPayload(tickets) };
    const checked = validateSignup(payload, today);
    if (!checked.ok) { setError(checked.reason); return; }
    setBusy('Sending your details…');
    try {
      const res = await fetch('/api/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.id) { setError(body?.error?.message ?? 'Your details could not be sent. Check your connection and try again.'); return; }
      const withPhoto = tickets.filter((t) => t.photo).length;
      if (withPhoto) setBusy(`Sending ${withPhoto} photograph${withPhoto === 1 ? '' : 's'}…`);
      const photos = await sendPhotos(body);
      setSent({ ...body, photos });
    } catch {
      setError('Your details could not be sent. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  if (sent) {
    return (
      <div className="pf__done">
        <p className="notice"><strong>Sent to {org?.name ?? 'the office'}.</strong> You do not need to send it again.</p>
        <ol className="pf__next">
          <li>{sent.emailed
            ? <>Check your email (<b>{email.trim().toLowerCase()}</b>) and tap <b>Confirm my email</b>. Look in junk if it is not there in a few minutes.</>
            : <>We could not send the confirmation email to <b>{email.trim().toLowerCase()}</b>. The office still has your details — tell them you have signed up.</>}</li>
          <li>The office looks over what you sent and approves you.</li>
          <li>You get a second email telling you how to sign in.</li>
        </ol>
        {!sent.ticketsSaved && <p className="alert">Your tickets did not save. Your details did — give the office your cards and they will add them.</p>}
        {sent.photos.failed > 0 && (
          <p className="alert">
            {sent.photos.failed} ticket photograph{sent.photos.failed === 1 ? '' : 's'} did not send{sent.photos.sent ? ` (${sent.photos.sent} did)` : ''}. Your details and tickets are in — show the office the card{sent.photos.failed === 1 ? '' : 's'} and they will add the photo.
          </p>
        )}
        <p className="caption" style={{ marginTop: '1rem' }}><Link href="/login">Back to sign in</Link></p>
      </div>
    );
  }

  return (
    <form className="pf" onSubmit={(e) => { e.preventDefault(); void submit(); }} onChange={() => setError(null)} noValidate>
      {orgs.length > 1 && (
        <>
          <label className="label" htmlFor="su-org">Company</label>
          <select id="su-org" className="field" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            <option value="">Which company?</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </>
      )}

      <h2 className="pf__h">About you</h2>
      <label className="label" htmlFor="su-name">Full name, as on your tickets</label>
      <input id="su-name" className="field" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last name" />

      <label className="label pf__gap" htmlFor="su-email">Email — this is how you sign in</label>
      <input id="su-email" className="field" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />

      <fieldset className="pf__medical">
        <legend className="label">Who do you work for?</legend>
        <div className="pf__yn">
          <button type="button" className={`chip${ownEmployee === true ? ' chip--on' : ''}`} aria-pressed={ownEmployee === true} onClick={() => setOwnEmployee(true)}>{org?.name ?? 'This company'}</button>
          <button type="button" className={`chip${ownEmployee === false ? ' chip--on' : ''}`} aria-pressed={ownEmployee === false} onClick={() => setOwnEmployee(false)}>Another company</button>
        </div>
        {ownEmployee === false && (
          <input className="field pf__gap" type="text" autoComplete="organization" value={employer} onChange={(e) => setEmployer(e.target.value)} placeholder="The company that employs you" aria-label="The company that employs you" />
        )}
      </fieldset>

      <div className="pf__gap"><DetailFields value={details} onChange={setDetails} needAll /></div>

      <h2 className="pf__h">Your tickets and licences</h2>
      <p className="caption">White card, driver licence, plant tickets, first aid — each with a photo of the card. You can add more later.</p>
      <TicketInputs tickets={tickets} onChange={setTickets} />

      {error && <p className="alert" role="alert">{error}</p>}
      <button className="button pf__send" type="submit" disabled={Boolean(busy)}>{busy ?? 'Send to the office'}</button>
      <p className="caption">
        Your details go to the office only. Nothing is shared outside the company, and you can see and correct what
        it holds once you are signed in. Already have a login? <Link href="/login">Sign in</Link>.
      </p>
    </form>
  );
}
