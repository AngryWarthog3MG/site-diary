/**
 * Documents on a QA record (README R200): the laboratory's crush results, a mix design, a delivery docket — PDFs
 * attached to the record and bound into its PDF behind the record's own pages. Pure, node-tested; the database
 * decides (`app.qa_record_documents_before_write`), this is what the screen says before it asks.
 */

export const QA_DOC_BUCKET = 'qa-documents';
/** The bucket's own limit; a bigger file is refused there too. */
export const QA_DOC_MAX_BYTES = 20 * 1024 * 1024;
export const QA_DOC_TITLE_MAX = 160;

export interface QaDocumentRow {
  id: string; record_id: string; project_id: string; title: string; file_path: string; file_name: string | null;
  size_bytes: number | null; after_signoff: boolean; added_by: string | null; added_at: string;
  removed_at: string | null; removed_by: string | null;
  /** The people's names, where the caller may read them. */
  added_by_name?: string | null; removed_by_name?: string | null;
}

/** Where a document's file sits: the record's own folder, named by the document's own id. */
export const docPath = (projectId: string, recordId: string, id: string) => `${projectId}/${recordId}/${id}.pdf`;

/** The name a document is listed under, from the file's own name: the extension dropped, separators read as spaces. */
export function titleFromFile(name: string): string {
  const base = name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (base || 'Document').slice(0, QA_DOC_TITLE_MAX);
}

/** Why a chosen file cannot be attached, or null. A PDF by its type or, where the browser gives none, by its name. */
export function fileProblem(file: { name: string; type: string; size: number }): string | null {
  const isPdf = file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(file.name));
  if (!isPdf) return `${file.name} is not a PDF. Save or print it as a PDF first.`;
  if (file.size <= 0) return `${file.name} is empty.`;
  if (file.size > QA_DOC_MAX_BYTES) return `${file.name} is ${fmtSize(file.size)}; the most a document can be is ${fmtSize(QA_DOC_MAX_BYTES)}.`;
  return null;
}

/** The documents on the record now, in the order they were attached. */
export function currentDocs<T extends Pick<QaDocumentRow, 'removed_at' | 'added_at'>>(docs: T[]): T[] {
  return docs.filter((d) => !d.removed_at).sort((a, b) => a.added_at.localeCompare(b.added_at));
}

/** The ones taken off: on a signed record that is part of its trail. */
export function removedDocs<T extends Pick<QaDocumentRow, 'removed_at'>>(docs: T[]): T[] {
  return docs.filter((d) => d.removed_at).sort((a, b) => String(a.removed_at).localeCompare(String(b.removed_at)));
}

/**
 * May this document come off? Never on a voided record; freely on an open one; on a signed one only a document
 * attached after sign-off — what the record was signed with stays.
 */
export function canTakeOff(doc: Pick<QaDocumentRow, 'after_signoff' | 'removed_at'>, record: { completed_at: string | null; voided_at: string | null }): boolean {
  if (doc.removed_at || record.voided_at) return false;
  return !record.completed_at || doc.after_signoff;
}

export function fmtSize(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 || Number.isInteger(mb) ? Math.round(mb) : mb.toFixed(1)} MB`;
}

/** What the record's PDF knows about one document once it has tried to open it. */
export interface BoundDoc {
  title: string; afterSignoff: boolean; addedAt: string; addedBy: string | null;
  /** Its page count when it was bound in; null when it could not be. */
  pages: number | null;
  /** Why it is not in the PDF, in words for the sheet. */
  problem?: string;
}
