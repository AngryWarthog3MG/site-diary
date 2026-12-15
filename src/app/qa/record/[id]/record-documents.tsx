'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { fmtPerthDate } from '@/lib/pdf/dates';
import { canTakeOff, currentDocs, docPath, fileProblem, fmtSize, QA_DOC_BUCKET, QA_DOC_TITLE_MAX, removedDocs, titleFromFile, type QaDocumentRow } from '@/lib/qa/documents';

type Staged = { id: string; file: File; title: string };

/**
 * Test reports and documents on a record (README R200): the laboratory's crush results, a mix design, a docket —
 * PDFs attached to the record and bound into its PDF behind the record's own pages. The file goes up first, then the
 * row that names it; a row the database refuses clears its own file. A record signed weeks ago still takes them — that
 * is when a 28-day result arrives — marked as attached after sign-off. Live writes: this is desk work, and a file of
 * this size is not held on a phone's queue.
 */
export function RecordDocuments({ projectId, recordId, saved, completedAt, voidedAt, canWrite, docs, urls }: {
  projectId: string; recordId: string; saved: boolean; completedAt: string | null; voidedAt: string | null;
  canWrite: boolean; docs: QaDocumentRow[]; urls: Record<string, string>;
}) {
  const router = useRouter();
  const [staged, setStaged] = useState<Staged[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const record = { completed_at: completedAt, voided_at: voidedAt };
  const current = currentDocs(docs);
  const removedAfter = removedDocs(docs).filter((d) => d.after_signoff);
  const open = canWrite && saved && !voidedAt;
  const signed = Boolean(completedAt);

  function choose(list: FileList | null) {
    if (!list || !open) return;
    setError(null);
    const next: Staged[] = [];
    const problems: string[] = [];
    for (const file of Array.from(list)) {
      const problem = fileProblem(file);
      if (problem) problems.push(problem); else next.push({ id: crypto.randomUUID(), file, title: titleFromFile(file.name) });
    }
    if (problems.length) setError(problems.join(' '));
    if (next.length) setStaged((s) => [...s, ...next]);
  }

  async function attach() {
    if (!open || !staged.length || busy) return;
    if (staged.some((s) => !s.title.trim())) { setError('Give each document a name — it is how the record lists it.'); return; }
    setBusy(true); setError(null);
    const supabase = createClient();
    const left: Staged[] = [];
    const failed: string[] = [];
    let done = 0;
    for (const s of staged) {
      setProgress(`Attaching ${done + 1} of ${staged.length}…`);
      const path = docPath(projectId, recordId, s.id);
      try {
        const { error: upErr } = await supabase.storage.from(QA_DOC_BUCKET).upload(path, s.file, { contentType: 'application/pdf', upsert: false });
        // "Already exists" is this same file from an earlier try whose row did not land: carry on to the row.
        if (upErr && !/exist|duplicate/i.test(upErr.message)) throw new Error(upErr.message);
        const { error: rowErr } = await supabase.from('qa_record_documents').insert({
          id: s.id, record_id: recordId, project_id: projectId, title: s.title.trim().slice(0, QA_DOC_TITLE_MAX), file_path: path, file_name: s.file.name.slice(0, 260), size_bytes: s.file.size,
        });
        if (rowErr && !/duplicate key/i.test(rowErr.message)) {
          // The row was refused: the file it would have named is ours alone and nothing names it — clear it.
          await supabase.storage.from(QA_DOC_BUCKET).remove([path]).catch(() => undefined);
          throw new Error(rowErr.message);
        }
        done += 1;
      } catch (err) {
        left.push(s);
        failed.push(`${s.title}: ${err instanceof Error ? err.message.split('\n')[0] : 'did not attach'}`);
      }
    }
    setStaged(left); setBusy(false); setProgress(null);
    if (failed.length) setError(`${failed.length === 1 ? 'One document did not attach' : `${failed.length} documents did not attach`} — ${failed.join(' · ')}`);
    if (done) router.refresh();
  }

  async function takeOff(id: string) {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const { data, error: e } = await createClient().from('qa_record_documents').update({ removed_at: new Date().toISOString() }).eq('id', id).select('id');
      if (e) throw new Error(e.message);
      if (!data?.length) throw new Error('That could not be taken off from this account.');
      setAsking(null);
      router.refresh();
    } catch (err) { setError(err instanceof Error ? err.message.split('\n')[0] : 'That did not come off.'); }
    finally { setBusy(false); }
  }

  return (
    <section className="qa-section">
      <p className="label">Test reports and documents · {current.length}</p>
      {current.length > 0 && (
        <ul className="qa-docs">
          {current.map((d) => (
            <li key={d.id} className="qa-doc">
              <span className="qa-doc__main">
                {urls[d.file_path]
                  ? <a className="qa-doc__name" href={urls[d.file_path]} target="_blank" rel="noopener">{d.title}</a>
                  : <span className="qa-doc__name">{d.title}</span>}
                <span className="caption">
                  PDF{d.size_bytes ? ` · ${fmtSize(d.size_bytes)}` : ''} · attached {fmtPerthDate(d.added_at)}{d.added_by_name ? ` by ${d.added_by_name}` : ''}
                  {d.after_signoff ? ' · after sign-off' : signed ? ' · signed with — stays on the record' : ''}
                </span>
              </span>
              {canWrite && canTakeOff(d, record) && (
                asking === d.id
                  ? <span className="qa-doc__ask"><button type="button" className="quotebtn quotebtn--remove" disabled={busy} onClick={() => void takeOff(d.id)}>{busy ? 'Taking off…' : 'Take it off'}</button><button type="button" className="quotebtn" disabled={busy} onClick={() => setAsking(null)}>Keep</button></span>
                  : <button type="button" className="quotebtn" aria-label={`Take ${d.title} off the record`} onClick={() => setAsking(d.id)}>Take off</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {current.length === 0 && !open && <p className="caption">{saved ? 'None.' : 'Save the record first, then attach its reports.'}</p>}

      {staged.length > 0 && (
        <ul className="qa-docs qa-docs--staged">
          {staged.map((s) => (
            <li key={s.id} className="qa-doc">
              <span className="qa-doc__main">
                <input className="field field--sm" aria-label="Name on the record" value={s.title} maxLength={QA_DOC_TITLE_MAX} disabled={busy}
                  onChange={(e) => setStaged((list) => list.map((x) => (x.id === s.id ? { ...x, title: e.target.value } : x)))} />
                <span className="caption">{s.file.name} · {fmtSize(s.file.size)} · not attached yet</span>
              </span>
              <button type="button" className="quotebtn" disabled={busy} onClick={() => setStaged((list) => list.filter((x) => x.id !== s.id))}>Leave out</button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="dw-rates__form">
          <label className="qa-photo__add">
            <span>+ PDF</span>
            <input type="file" accept="application/pdf,.pdf" multiple hidden disabled={busy} onChange={(e) => { const l = e.target.files; choose(l); e.target.value = ''; }} />
          </label>
          {staged.length > 0 && (
            <button type="button" className="button" disabled={busy} onClick={() => void attach()}>
              {busy ? (progress ?? 'Attaching…') : `Attach ${staged.length === 1 ? 'it' : `all ${staged.length}`}${signed ? ' — the signed record' : ''}`}
            </button>
          )}
        </div>
      )}
      {error && <p className="notice gap" role="alert">{error}</p>}
      {open && (
        <p className="caption">
          Crush results, certificates, dockets — each PDF is printed behind the record when you press PDF, as it was received.
          {signed ? ' The record stays as signed; what is attached now is marked "after sign-off" with the date and your name, and can be taken off again.' : ' Once the record is signed, what is attached then stays on it.'}
        </p>
      )}
      {removedAfter.length > 0 && (
        <p className="caption">{removedAfter.length} taken off after sign-off: {removedAfter.map((d) => `${d.title} (${fmtPerthDate(d.removed_at as string)}${d.removed_by_name ? ` by ${d.removed_by_name}` : ''})`).join(' · ')}. The files are kept.</p>
      )}
    </section>
  );
}
