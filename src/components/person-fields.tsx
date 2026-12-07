'use client';

import { useRef, useState } from 'react';
import { TICKET_LABEL, TICKET_TYPES, type TicketType } from '@/lib/crew/tickets';
import { compressPhoto, type CompressedPhoto } from '@/lib/photos/compress';
import { MAX_TICKETS } from '@/lib/signup/model';

/**
 * The inputs a person fills in about themselves (README R197) — the same on the public sign-up form and on My
 * details, so the two can never ask for a thing differently. Nothing here saves; each form owns its own send.
 */
export interface DetailValues {
  phone: string;
  emergencyContact: string;
  dateOfBirth: string;
  address: string;
  /** null = not answered yet. The question is answered, never skipped. */
  hasMedical: boolean | null;
  medical: string;
}

export const emptyDetails: DetailValues = { phone: '', emergencyContact: '', dateOfBirth: '', address: '', hasMedical: null, medical: '' };

export function DetailFields({ value, onChange, needAll }: { value: DetailValues; onChange: (v: DetailValues) => void; needAll: boolean }) {
  const set = <K extends keyof DetailValues>(k: K, v: DetailValues[K]) => onChange({ ...value, [k]: v });
  return (
    <>
      <label className="label" htmlFor="pf-phone">Mobile</label>
      <input id="pf-phone" className="field" type="tel" inputMode="tel" autoComplete="tel" value={value.phone} onChange={(e) => set('phone', e.target.value)} placeholder="0400 000 000" />

      <label className="label pf__gap" htmlFor="pf-emergency">Emergency contact — their name and number</label>
      <input id="pf-emergency" className="field" type="text" value={value.emergencyContact} onChange={(e) => set('emergencyContact', e.target.value)} placeholder="Pat Brady 0400 111 222" />

      <label className="label pf__gap" htmlFor="pf-dob">Date of birth{needAll ? '' : ' (leave blank to keep what the office has)'}</label>
      <input id="pf-dob" className="field" type="date" autoComplete="bday" value={value.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} />

      <label className="label pf__gap" htmlFor="pf-address">Home address{needAll ? '' : ' (leave blank to keep what the office has)'}</label>
      <textarea id="pf-address" className="field" rows={2} autoComplete="street-address" value={value.address} onChange={(e) => set('address', e.target.value)} placeholder="Street, suburb, postcode" />

      <fieldset className="pf__medical">
        <legend className="label">Is there anything medical a supervisor should know in an emergency?</legend>
        <p className="caption">Allergies, asthma, diabetes, epilepsy, medication you carry. Seen by the office and whoever runs your site — not by the rest of the crew.</p>
        <div className="pf__yn">
          <button type="button" className={`chip${value.hasMedical === false ? ' chip--on' : ''}`} aria-pressed={value.hasMedical === false} onClick={() => set('hasMedical', false)}>No, nothing</button>
          <button type="button" className={`chip${value.hasMedical === true ? ' chip--on' : ''}`} aria-pressed={value.hasMedical === true} onClick={() => set('hasMedical', true)}>Yes</button>
        </div>
        {value.hasMedical === true && (
          <textarea className="field pf__gap" rows={3} value={value.medical} onChange={(e) => set('medical', e.target.value)} placeholder="What it is, and what to do" aria-label="What a supervisor should know" />
        )}
      </fieldset>
    </>
  );
}

export interface TicketDraft {
  key: string;
  type: TicketType | '';
  number: string;
  issuedOn: string;
  expiresOn: string;
  notes: string;
  photo: CompressedPhoto | null;
  preview: string | null;
}

const newTicket = (): TicketDraft => ({ key: crypto.randomUUID(), type: '', number: '', issuedOn: '', expiresOn: '', notes: '', photo: null, preview: null });

/** What the routes are sent for each ticket — the photograph follows separately, by position. */
export function ticketPayload(tickets: TicketDraft[]) {
  return tickets.map((t) => ({ type: t.type, number: t.number, issuedOn: t.issuedOn || null, expiresOn: t.expiresOn || null, notes: t.notes }));
}

function TicketPhoto({ ticket, onPhoto }: { ticket: TicketDraft; onPhoto: (photo: CompressedPhoto | null, preview: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const photo = await compressPhoto(file);
      onPhoto(photo, URL.createObjectURL(photo.blob));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div className="pf__photo">
      {ticket.preview ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pf__thumb" src={ticket.preview} alt="The ticket" />
          <button type="button" className="chip chip--link" onClick={() => onPhoto(null, null)}>Take it off</button>
        </>
      ) : (
        <button type="button" className="chip" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Reading…' : 'Add a photo of the card'}</button>
      )}
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
    </div>
  );
}

export function TicketInputs({ tickets, onChange }: { tickets: TicketDraft[]; onChange: (t: TicketDraft[]) => void }) {
  const patch = (key: string, over: Partial<TicketDraft>) => onChange(tickets.map((t) => (t.key === key ? { ...t, ...over } : t)));
  return (
    <div className="pf__tickets">
      {tickets.map((t, i) => (
        <div key={t.key} className="pf__ticket">
          <div className="pf__ticket-head">
            <span className="label">Ticket {i + 1}</span>
            <button type="button" className="chip chip--link" onClick={() => onChange(tickets.filter((x) => x.key !== t.key))}>Remove</button>
          </div>
          <select className="field" value={t.type} onChange={(e) => patch(t.key, { type: e.target.value as TicketType })} aria-label="Which ticket">
            <option value="">Which ticket or licence?</option>
            {TICKET_TYPES.map((k) => <option key={k} value={k}>{TICKET_LABEL[k]}</option>)}
          </select>
          {t.type === 'other' && (
            <input className="field pf__gap" type="text" value={t.notes} onChange={(e) => patch(t.key, { notes: e.target.value })} placeholder="What is it? e.g. Dogging, Rigging" aria-label="What the ticket is" />
          )}
          <input className="field pf__gap" type="text" value={t.number} onChange={(e) => patch(t.key, { number: e.target.value })} placeholder="Card or licence number" aria-label="Card or licence number" />
          <div className="pf__dates">
            <label className="caption">Issued<input className="field field--sm" type="date" value={t.issuedOn} onChange={(e) => patch(t.key, { issuedOn: e.target.value })} /></label>
            <label className="caption">Expires (if it does)<input className="field field--sm" type="date" value={t.expiresOn} onChange={(e) => patch(t.key, { expiresOn: e.target.value })} /></label>
          </div>
          <TicketPhoto ticket={t} onPhoto={(photo, preview) => patch(t.key, { photo, preview })} />
        </div>
      ))}
      {tickets.length < MAX_TICKETS && (
        <button type="button" className="button button--quiet" onClick={() => onChange([...tickets, newTicket()])}>
          {tickets.length ? 'Add another ticket' : 'Add a ticket or licence'}
        </button>
      )}
    </div>
  );
}

/**
 * Send each ticket's photograph after the request is in. `send` uploads one; a failure is counted, never thrown —
 * the request stands without the picture and the office is told there is none.
 */
export async function uploadTicketPhotos(tickets: TicketDraft[], ids: string[], send: (ticketId: string, photo: CompressedPhoto) => Promise<boolean>): Promise<{ sent: number; failed: number }> {
  let sent = 0; let failed = 0;
  for (let i = 0; i < tickets.length; i += 1) {
    const photo = tickets[i].photo;
    const id = ids[i];
    if (!photo) continue;
    if (!id) { failed += 1; continue; }
    const ok = await send(id, photo).catch(() => false);
    if (ok) sent += 1; else failed += 1;
  }
  return { sent, failed };
}
