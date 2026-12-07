'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

/**
 * Raise a variation from the office (README R194): one that no diary day has recorded yet — a price asked for before
 * the work. It takes the job's next number and joins the tracker as "raised"; a diary day that later picks that
 * number joins it. Where the person sees the money it opens straight onto the build-up and its price sheet.
 */
export function RaiseVariation({ projectId, moneyOpen }: { projectId: string; moneyOpen: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function raise() {
    if (!title.trim()) { setError('Say what the variation is — one line.'); return; }
    setBusy(true); setError(null);
    try {
      const { data, error: e } = await createClient().rpc('raise_variation', { p_project: projectId, p_title: title });
      if (e) throw new Error(e.message);
      setTitle(''); setOpen(false);
      if (moneyOpen && typeof data === 'string') router.push(`/variations/${data}?project=${projectId}#price-sheet`);
      else router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'The variation was not raised.'); }
    finally { setBusy(false); }
  }

  if (!open) {
    return (
      <div className="dw-rates__form" style={{ margin: '0 0 0.9rem' }}>
        <button type="button" className="button button--quiet" onClick={() => setOpen(true)}>Raise a variation to price</button>
        <span className="caption">For a price the client has asked for before the work — it gets the next number and its own price sheet.</span>
      </div>
    );
  }
  return (
    <div className="item" style={{ marginBottom: '0.9rem' }}>
      <label className="fieldcell"><span className="label">What the variation is · one line</span>
        <input className="field field--sm" value={title} autoFocus placeholder="Import of cracker dust and removal of existing brush" maxLength={300} onChange={(e) => { setTitle(e.target.value); setError(null); }} /></label>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="dw-rates__form" style={{ marginTop: '0.5rem' }}>
        <button type="button" className="button" disabled={busy} onClick={() => void raise()}>{busy ? 'Raising…' : 'Raise it'}</button>
        <button type="button" className="quotebtn" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Cancel</button>
      </div>
    </div>
  );
}
