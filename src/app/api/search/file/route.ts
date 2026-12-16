import { NextResponse, type NextRequest } from 'next/server';
import { forbidUnlessSees, isUuid, requireApiUser } from '@/lib/api';
import type { Screen } from '@/lib/roles';

export const dynamic = 'force-dynamic';

/** The stored files Search opens: the row that names each, its bucket, and the screen it belongs to. */
const FILES: Record<string, { table: string; path: string; bucket: string; screen: Screen; gone?: string }> = {
  document: { table: 'project_documents', path: 'storage_path', bucket: 'project-documents', screen: 'documents' },
  programme: { table: 'project_programmes', path: 'file_path', bucket: 'programmes', screen: 'programme', gone: 'voided_at' },
  hc: { table: 'head_contractor_documents', path: 'file_path', bucket: 'head-contractor-docs', screen: 'construction' },
  qa: { table: 'qa_record_documents', path: 'file_path', bucket: 'qa-documents', screen: 'qa', gone: 'removed_at' },
};

// Opened in a tab of its own, so a refusal is a sentence to read and not a block of JSON.
const say = (message: string, status: number) => new NextResponse(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

/**
 * GET /api/search/file?kind=&id= — open a stored file (README R204). The row is read under the caller's RLS, the
 * screen is asked for on that row's own job, and the link is signed by the caller's session at the moment of
 * opening: no path and no long-lived link ever sits in a page or a message.
 */
export async function GET(request: NextRequest) {
  const { supabase, user } = await requireApiUser();
  if (!user) return say('Sign in again, then open the file.', 401);
  const kind = request.nextUrl.searchParams.get('kind') ?? '';
  const id = request.nextUrl.searchParams.get('id');
  const f = Object.hasOwn(FILES, kind) ? FILES[kind] : null;
  if (!f || !isUuid(id)) return say('That is not a file we know of.', 400);

  const { data, error } = await supabase.from(f.table).select(['project_id', f.path, f.gone].filter(Boolean).join(', ')).eq('id', id).maybeSingle();
  if (error) return say('Could not look the file up. Try again.', 500);
  const row = data as unknown as Record<string, string | null> | null;
  if (!row || !row.project_id || (f.gone && row[f.gone])) return say('That file is not there any more, or is not yours to open.', 404);
  const refused = await forbidUnlessSees(supabase, user.id, row.project_id, f.screen);
  if (refused) return say('Your role on this job does not include that.', refused.status);
  const path = row[f.path];
  if (!path) return say('No copy of that document was kept.', 404);

  const { data: link, error: failed } = await supabase.storage.from(f.bucket).createSignedUrl(path, 300);
  if (failed || !link) return say('The file could not be opened. Try again, or open it from its own page.', 502);
  return NextResponse.redirect(link.signedUrl, { status: 302, headers: { 'Cache-Control': 'no-store' } });
}
