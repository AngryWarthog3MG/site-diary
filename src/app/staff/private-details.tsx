'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

/**
 * A person's date of birth, address and medical notes, on the People page's Details tab (README R197). The row
 * is `staff_details` itself, read and saved under the caller's own RLS — the office alone; anyone else gets no
 * row and the block says so. It loads when the tab opens rather than with the list, so the private details of
 * the whole company are never sitting in the page for one open card.
 */
export function PrivateDetails({ staffId, orgId }: { staffId: string; orgId: string }) {
  const [state, setState] = useState<'loading' | 'ready' | 'closed'>('loading');
  const [dob, setDob] = useState('');
  const [address, setAddress] = useState('');
  const [medical, setMedical] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error } = await createClient().from('staff_details').select('date_of_birth, address, medical').eq('staff_id', staffId).maybeSingle();
      if (cancelled) return;
      if (error) { setState('closed'); return; }
      setDob((data?.date_of_birth as string | null) ?? ''); setAddress((data?.address as string | null) ?? ''); setMedical((data?.medical as string | null) ?? '');
      setState('ready');
    })();
    return () => { cancelled = true; };
  }, [staffId]);

  const save = async () => {
    setBusy(true); setMsg(null);
    const { error } = await createClient().from('staff_details').upsert(
      { staff_id: staffId, org_id: orgId, date_of_birth: dob || null, address: address.trim() || null, medical: medical.trim() || null },
      { onConflict: 'staff_id' },
    );
    setBusy(false);
    setMsg(error
      ? { ok: false, text: /row-level security/i.test(error.message) ? 'Only the office keeps these.' : error.message.split('\n')[0] }
      : { ok: true, text: 'Saved.' });
  };

  if (state === 'loading') return <p className="caption">Reading their private details…</p>;
  if (state === 'closed') return null;
  return (
    <div className="pe-private">
      <p className="label">Private — the office only</p>
      <div className="regs__fields">
        <label className="fieldcell regs__field"><span className="label">Date of birth</span>
          <input className="field field--sm" type="date" value={dob} onChange={(e) => setDob(e.target.value)} /></label>
        <label className="fieldcell regs__field regs__field--wide"><span className="label">Home address</span>
          <input className="field field--sm" value={address} onChange={(e) => setAddress(e.target.value)} /></label>
        <label className="fieldcell regs__field regs__field--wide"><span className="label">Medical — also shown to whoever runs their site</span>
          <input className="field field--sm" value={medical} placeholder="Blank = never asked. “None declared” = they said nothing." onChange={(e) => setMedical(e.target.value)} /></label>
      </div>
      <div className="regs__actions">
        <button type="button" className="button button--quiet" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save private details'}</button>
      </div>
      {msg && <p className={msg.ok ? 'notice' : 'alert'} role="status">{msg.text}</p>}
    </div>
  );
}
