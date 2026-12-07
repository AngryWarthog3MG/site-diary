import { createHash } from 'node:crypto';
import { fail, requireApiUser, isUuid, forbidUnlessSees } from '@/lib/api';
import { readAal } from '@/lib/auth';
import { seesMoney } from '@/lib/roles';
import type { MemberRole } from '@/types/database';
import { renderPdfDocument, BrowserUnavailableError } from '@/lib/pdf/render';
import { DOCKET_CSS } from '@/lib/pdf/styles';
import { EMBEDDED_FONT_CSS } from '@/lib/pdf/fonts';
import { LOGO_DATA_URI } from '@/lib/pdf/logo';
import { perthToday } from '@/lib/push/decide';
import { registerNumber } from '@/lib/claims/register';
import { loadPriceSheet } from '@/lib/variations/sheet-load';
import { sheetProblems, sheetWords } from '@/lib/variations/sheet';
import { VARIATION_PRICE_CSS, variationPriceBodyHtml } from '@/lib/variations/sheet-html';

export const maxDuration = 300;
export const runtime = 'nodejs';

/**
 * A variation's price sheet as a PDF, in the company's format (README R194) — to go in with the monthly claim.
 * It is money from top to bottom, so it is for someone who sees the money with their code entered (R105, R106), asked
 * again here because a session can call this route without the page. Returned, never stored: the build-up and the
 * sheet are the record, and a price is printed as it stands on the day.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { supabase, user, response } = await requireApiUser();
  if (response) return response;
  const { id } = await context.params;
  if (!isUuid(id)) return fail('bad_request', 'Bad variation id.', 400);

  const data = await loadPriceSheet(supabase, id);
  if (!data) return fail('not_found', 'That variation is not on any of your projects.', 404);
  const forbidden = await forbidUnlessSees(supabase, user.id, data.register.project_id, 'variations');
  if (forbidden) return forbidden;
  const [{ data: member }, aal] = await Promise.all([
    supabase.from('project_members').select('role, finance').eq('project_id', data.register.project_id).eq('user_id', user.id).maybeSingle(),
    readAal(supabase),
  ]);
  const sees = member ? seesMoney({ role: member.role as MemberRole, finance: (member.finance as boolean | null) ?? null }) : false;
  if (!sees) return fail('forbidden', 'A variation price is for someone who sees the money.', 403);
  if (aal.current !== 'aal2') return fail('forbidden', 'Enter your two-factor code to print the variation price.', 403);

  const problems = sheetProblems(data.sheet, data.lines);
  if (problems.length || !data.sheet) return fail('bad_request', `The price sheet is not ready to print. ${problems.join(' ')}`, 409);

  const ref = registerNumber(data.register.seq);
  // A price given before the work, or works completed under an instruction at cost plus (README R195) — the one sheet.
  const words = sheetWords(data.sheet.basis);
  const html = ['<!doctype html>', '<html lang="en-AU"><head><meta charset="utf-8">', `<title>${words.title} ${ref} — ${data.org.name}</title>`,
    `<style>${EMBEDDED_FONT_CSS}</style>`, `<style>${DOCKET_CSS}</style>`, `<style>${VARIATION_PRICE_CSS}</style>`, '</head><body>',
    variationPriceBodyHtml({ orgName: data.org.name, logo: LOGO_DATA_URI, ref, title: data.register.title, clientRef: data.register.vr_ref, projectFallback: data.project.name }, data.sheet, data.lines),
    '</body></html>'].join('');
  try {
    const pdf = await renderPdfDocument(html, {
      title: `${words.title} ${ref} — ${data.register.title}`, author: data.org.name, subject: `${data.project.name} — ${words.title.toLowerCase()} ${ref}`,
      keywords: [data.org.code, data.project.code, ref, words.title.toLowerCase()],
      instant: new Date(`${data.sheet.price_date ?? perthToday()}T00:00:00Z`), idSeed: createHash('sha256').update(html).digest('hex'),
      footerLeft: `${data.org.code}_${data.project.code} · ${words.title.toUpperCase()} · ${ref}`,
    });
    return new Response(Buffer.from(pdf), { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${data.org.code}_${data.project.code}_${ref}_variation_${words.slug}.pdf"`, 'cache-control': 'no-store' } });
  } catch (err) {
    if (err instanceof BrowserUnavailableError) return fail('server_error', err.message, 501);
    return fail('server_error', `Could not render the variation price: ${err instanceof Error ? err.message.split('\n')[0] : 'PDF rendering failed.'}`, 500);
  }
}
