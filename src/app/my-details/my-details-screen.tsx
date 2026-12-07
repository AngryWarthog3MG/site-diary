'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { DetailFields, TicketInputs, ticketPayload, uploadTicketPhotos, type DetailValues, type TicketDraft } from '@/components/person-fields';
import { changes, NONE_DECLARED, ticketLabel, updateIsEmpty, validateUpdate, type PersonDetails, type RequestStatus } from '@/lib/signup/model';
import { ticketState } from '@/lib/staff/model';
import { fmtDate, fmtPerthDate } from '@/lib/pdf/dates';

export interface MyTicket { id: string; type: string; number: string | null; issuedOn: string | null; expiresOn: string | null; notes: string | null; photoUrl: string | null; hasPhoto: boolean }
export interface MyRequest {
  id: string;
  status: RequestStatus;
  createdAt: string;
  decidedAt: string | null;
  declineReason: string | null;
  asked: PersonDetails;
  tickets: Array<{ id: string; type: string; number: string | null; expiresOn: string | null; notes: string | null; hasPhoto: boolean; accepted: boolean | null }>;
}

const show = (v: string | null) => v ?? <span className="md__none">Not recorded</span>;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (<div className="md__row"><dt>{label}</dt><dd>{children}</dd></div>);
}

/**
 * My details: what is held, what is waiting, and the form that asks for a change. Needs a connection — a change
 * is a request to the office, not a record made on site, so it is not queued on the phone.
 */
export function MyDetailsScreen({ today, me, current, tickets, request }: {
  today: string;
  me: { name: string; role: string | null; employer: string | null; email: string | null };
  current: PersonDetails;
  tickets: MyTicket[];
  request: MyRequest | null;
}) {
  const router = useRouter();
  const pending = request?.status === 'pending' ? request : null;
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState<DetailValues>({
    phone: current.phone ?? '', emergencyContact: current.emergencyContact ?? '', dateOfBirth: '', address: '',
    hasMedical: current.medical == null ? null : current.medical !== NONE_DECLARED,
    medical: current.medical && current.medical !== NONE_DECLARED ? current.medical : '',
  });
  const [drafts, setDrafts] = useState<TicketDraft[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const send = async () => {
    setError(null); setNote(null);
    const payload = { ...details, tickets: ticketPayload(drafts) };
    const checked = validateUpdate(payload, today);
    if (!checked.ok) { setError(checked.reason); return; }
    if (updateIsEmpty(current, checked.value)) { setError('Nothing has changed, and there is no new ticket to send.'); return; }
    setBusy('Sending to the office…');
    try {
      const res = await fetch('/api/my-details', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.id) { setError(body?.error?.message ?? 'That could not be sent. Check your connection and try again.'); return; }
      const photos = await uploadTicketPhotos(drafts, body.tickets ?? [], async (ticketId, photo) => {
        const form = new FormData();
        form.set('id', body.id); form.set('ticket', ticketId); form.set('file', photo.blob, `ticket.${photo.extension}`);
        return (await fetch('/api/my-details/photo', { method: 'POST', body: form })).ok;
      });
      setNote(`Sent to the office.${body.ticketsSaved === false ? ' The tickets did not save — show the office your cards.' : ''}${photos.failed ? ` ${photos.failed} photograph${photos.failed === 1 ? '' : 's'} did not send — show the office the card.` : ''}`);
      setEditing(false); setDrafts([]);
      router.refresh();
    } catch {
      setError('That could not be sent. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async () => {
    if (!pending) return;
    setError(null); setBusy('Withdrawing…');
    const { data, error: e } = await createClient().from('person_requests').update({ status: 'withdrawn' }).eq('id', pending.id).eq('status', 'pending').select('id');
    setBusy(null);
    if (e || !data?.length) { setError('That could not be withdrawn — the office may have just decided it. Refresh the page.'); return; }
    setNote('Withdrawn. Nothing was changed.');
    router.refresh();
  };

  const asked = pending ? changes(current, pending.asked) : [];

  return (
    <div className="md">
      {note && <p className="notice" role="status">{note}</p>}

      {pending && (
        <section className="md__card md__card--waiting">
          <h2 className="md__h">Waiting for the office</h2>
          <p className="caption">Sent {fmtPerthDate(pending.createdAt)}. Nothing below counts until they approve it.</p>
          {asked.length > 0 && (
            <dl className="md__list">
              {asked.map((c) => <Row key={c.field} label={c.label}>{c.field === 'dateOfBirth' ? fmtDate(c.now) : c.now}</Row>)}
            </dl>
          )}
          {pending.tickets.map((t) => (
            <p key={t.id} className="md__ticket">
              <strong>{ticketLabel(t.type, t.notes)}</strong>{t.number ? ` · ${t.number}` : ''}{t.expiresOn ? ` · expires ${fmtDate(t.expiresOn)}` : ''}
              <span className="caption"> · {t.hasPhoto ? 'photo sent' : 'no photo'}</span>
            </p>
          ))}
          <button type="button" className="button button--quiet md__btn" disabled={Boolean(busy)} onClick={() => void withdraw()}>{busy ?? 'Withdraw it'}</button>
        </section>
      )}
      {request && request.status === 'declined' && (
        <p className="alert">Your last change was declined{request.decidedAt ? ` on ${fmtPerthDate(request.decidedAt)}` : ''}: {request.declineReason}</p>
      )}
      {request && request.status === 'approved' && request.decidedAt && (
        <p className="caption">Your last change was approved on {fmtPerthDate(request.decidedAt)}.</p>
      )}

      <section className="md__card">
        <h2 className="md__h">{me.name}</h2>
        <dl className="md__list">
          <Row label="Role">{show(me.role)}</Row>
          <Row label="Works for">{me.employer ?? 'The company'}</Row>
          <Row label="Sign-in email">{show(me.email)}</Row>
          <Row label="Mobile">{show(current.phone)}</Row>
          <Row label="Emergency contact">{show(current.emergencyContact)}</Row>
          <Row label="Date of birth">{current.dateOfBirth ? fmtDate(current.dateOfBirth) : show(null)}</Row>
          <Row label="Address">{show(current.address)}</Row>
          <Row label="Medical">{current.medical ?? <span className="md__none">Not answered yet</span>}</Row>
        </dl>
        <p className="caption">Your name, role and who you work for are set by the office. Your sign-in email is not changed here — ask the office.</p>
      </section>

      <section className="md__card">
        <h2 className="md__h">My tickets and licences</h2>
        {tickets.length === 0 && <p className="caption">None recorded. Add yours below and the office will check them.</p>}
        {tickets.map((t) => {
          const state = ticketState(t.expiresOn, today);
          return (
            <div key={t.id} className="md__held">
              {t.photoUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <a href={t.photoUrl} target="_blank" rel="noreferrer"><img className="pf__thumb" src={t.photoUrl} alt={`${ticketLabel(t.type, t.notes)} card`} /></a>
                : <span className="md__nophoto">{t.hasPhoto ? 'Photo on file' : 'No photo'}</span>}
              <div>
                <strong>{ticketLabel(t.type, t.notes)}</strong>
                <span className="caption">{t.number ? ` · ${t.number}` : ''}</span>
                <br />
                <span className={`md__state md__state--${state}`}>
                  {t.expiresOn ? `${state === 'expired' ? 'Expired' : 'Expires'} ${fmtDate(t.expiresOn)}` : 'No expiry'}
                </span>
              </div>
            </div>
          );
        })}
      </section>

      {!pending && !editing && (
        <button type="button" className="button md__btn" onClick={() => { setEditing(true); setNote(null); }}>Change my details or add a ticket</button>
      )}
      {!pending && editing && (
        <section className="md__card">
          <h2 className="md__h">Send a change to the office</h2>
          <form className="pf" onSubmit={(e) => { e.preventDefault(); void send(); }} onChange={() => setError(null)} noValidate>
            <DetailFields value={details} onChange={setDetails} needAll={false} />
            <h3 className="pf__h">A new or renewed ticket</h3>
            <TicketInputs tickets={drafts} onChange={setDrafts} />
            {error && <p className="alert" role="alert">{error}</p>}
            <button className="button pf__send" type="submit" disabled={Boolean(busy)}>{busy ?? 'Send to the office'}</button>
            <button type="button" className="button button--quiet" disabled={Boolean(busy)} onClick={() => { setEditing(false); setError(null); }}>Cancel</button>
          </form>
        </section>
      )}
      {pending && error && <p className="alert" role="alert">{error}</p>}
    </div>
  );
}
