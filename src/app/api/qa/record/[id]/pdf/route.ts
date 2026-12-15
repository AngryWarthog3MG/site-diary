import { createHash } from 'node:crypto';
import { fail, requireApiUser, isUuid, forbidUnlessSees } from '@/lib/api';
import { renderPdfDocument, BrowserUnavailableError } from '@/lib/pdf/render';
import { perthToday } from '@/lib/push/decide';
import { loadQaRecord, loadPhotoAdditions, loadPhotoRemovals, loadQaDocuments } from '@/lib/qa/load';
import { currentDocs, removedDocs, QA_DOC_BUCKET } from '@/lib/qa/documents';
import { buildAppendix, bindAppendix, type DocFile } from '@/lib/qa/bind';
import { addedAfterSignoff, removalsAfterSignoff } from '@/lib/qa/photos';
import { qaRecordHtml } from '@/lib/qa/pdf';

export const maxDuration = 300;
export const runtime = 'nodejs';

/** A photograph is stored at 1600 px (compress.ts); printed at that size, whole, so a docket photographed on site can be read (README R185). */
const PHOTO_MAX = 1600;

/**
 * One inspection and test record as a PDF (README R166), under the caller's RLS: the record, its signatures and its
 * photographs read as the caller may read them, rendered on demand, returned, never stored. The record's documents
 * (README R200) — crush results, certificates — are bound in behind its own pages, each as it was received.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const { id } = await context.params;
  if (!isUuid(id)) return fail('bad_request', 'Bad record id.', 400);
  const { data: head } = await supabase.from('qa_records').select('project_id').eq('id', id).maybeSingle();
  if (!head) return fail('not_found', 'That record is not on your account.', 404);
  const projectId = head.project_id as string;
  const forbidden = await forbidUnlessSees(supabase, user.id, projectId, 'qa');
  if (forbidden) return forbidden;
  const loaded = await loadQaRecord(supabase, projectId, id, null);
  if (!loaded?.record) return fail('not_found', 'That record is not on your account.', 404);
  const { data: project } = await supabase.from('projects').select('name, code, org:organisations!inner(name, code)').eq('id', projectId).maybeSingle();
  if (!project) return fail('not_found', 'That project is not on your account.', 404);
  const org = (Array.isArray(project.org) ? project.org[0] : project.org) as { name: string; code: string };

  // Signatures and photographs as data URIs, read under the caller's RLS; one that will not download is left out, not invented.
  const paths = [...loaded.record.signoffs.map((s) => s.signature_path), ...loaded.record.photo_paths].filter(Boolean);
  const images: Record<string, string> = {};
  for (const p of [...new Set(paths)]) {
    const { data: blob } = await supabase.storage.from('entry-photos').download(p);
    if (!blob) continue;
    const type = blob.type && blob.type !== 'application/octet-stream' ? blob.type : (p.endsWith('.png') ? 'image/png' : 'image/jpeg');
    images[p] = `data:${type};base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`;
  }
  const today = perthToday();
  const addedAfter = addedAfterSignoff(await loadPhotoAdditions(supabase, id));
  const removedAfter = removalsAfterSignoff(await loadPhotoRemovals(supabase, id), loaded.record.completed_at).reduce((n, r) => n + r.paths.length, 0);
  // The documents, read under the caller's RLS and opened BEFORE the record is rendered, so its own list can say
  // which follow it and which could not be bound in. A table not there yet (deployed before the migration) is none.
  const allDocs = (await loadQaDocuments(supabase, id)) ?? [];
  const files: DocFile[] = [];
  for (const d of currentDocs(allDocs)) {
    const { data: blob } = await supabase.storage.from(QA_DOC_BUCKET).download(d.file_path);
    files.push({ title: d.title, afterSignoff: d.after_signoff, addedAt: d.added_at, addedBy: d.added_by_name ?? null, bytes: blob ? new Uint8Array(await blob.arrayBuffer()) : null });
  }
  const { bound, appendix } = await buildAppendix(files);
  const documentsRemovedAfter = removedDocs(allDocs).filter((d) => d.after_signoff).length;
  const built = qaRecordHtml(loaded.template, loaded.record, { orgName: org.name, orgCode: org.code, projectName: project.name as string, projectCode: project.code as string, today, images, addedAfter, removedAfter, documents: bound, documentsRemovedAfter });
  const lot = (loaded.record.lot_or_element ?? 'record').replace(/[^A-Za-z0-9._-]+/g, '_');
  try {
    const pdf = await renderPdfDocument(built.html, {
      title: `${loaded.template.code} — ${loaded.record.lot_or_element ?? loaded.record.id} — ${project.name}`, author: org.name, subject: `${loaded.template.title} · ${project.name}`, keywords: [org.code, project.code as string, loaded.template.code],
      instant: new Date(`${today}T00:00:00Z`),
      idSeed: createHash('sha256').update(built.html).update(Object.entries(built.images).map(([k, v]) => `${k}:${v.length}`).join('|')).digest('hex'),
      images: built.images,
      imageMax: PHOTO_MAX,
      footerLeft: `${org.code}_${project.code} · ${loaded.template.code} REV ${loaded.template.revision} · ${(loaded.record.lot_or_element ?? '').toUpperCase()}`,
    });
    const whole = await bindAppendix(pdf, appendix);
    return new Response(Buffer.from(whole), { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${org.code}_${project.code}_${loaded.template.code}_${lot}.pdf"`, 'cache-control': 'private, no-store' } });
  } catch (err) {
    if (err instanceof BrowserUnavailableError) return fail('server_error', err.message, 501);
    return fail('server_error', `Could not render the record: ${err instanceof Error ? err.message : 'PDF rendering failed.'}`, 500);
  }
}
