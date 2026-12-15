import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { OutboxStatus } from '@/components/outbox-status';
import { fmtPerthDate, perthDate } from '@/lib/pdf/dates';
import { awstClock } from '@/lib/signin/register';
import { KIND_LABEL, STATUS_LABEL, permitRef, expired, live, type PermitKind, type PermitStatus } from '@/lib/permits/model';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Permits to work · Kooboolong IMS' };

interface Row { id: string; seq: number; kind: PermitKind; title: string; location: string | null; valid_from: string; valid_to: string; status: PermitStatus; holder_name: string }

export default async function PermitsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'permits')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  const { data } = await supabase.from('permits').select('id, seq, kind, title, location, valid_from, valid_to, status, holder_name')
    .eq('project_id', current.project_id).order('valid_from', { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];
  const nowIso = new Date().toISOString();
  const current_ = rows.filter((r) => r.status === 'issued' || r.status === 'open').sort((a, b) => a.valid_to.localeCompare(b.valid_to));
  const past = rows.filter((r) => r.status === 'closed' || r.status === 'cancelled');
  const q = `?project=${current.project_id}`;
  const list: ListRow[] = [...current_, ...past].map((r) => {
    const isLive = live(r, nowIso); const isExpired = expired(r, nowIso);
    return {
      id: r.id, href: `/permits/${r.id}`, title: r.title,
      sub: [`${KIND_LABEL[r.kind]} · ${permitRef(r.seq)}${r.location ? ` · ${r.location}` : ''}`, `${fmtPerthDate(r.valid_from)} ${awstClock(r.valid_from)} to ${perthDate(r.valid_to) !== perthDate(r.valid_from) ? `${fmtPerthDate(r.valid_to)} ` : ''}${awstClock(r.valid_to)} · held by ${r.holder_name}`],
      alert: isExpired ? 'Past its time and not closed out' : null,
      mark: isExpired ? { tone: 'bad', text: 'Close it out' } : isLive ? { tone: 'ok', text: 'Live now' } : r.status === 'open' ? { tone: 'warn', text: STATUS_LABEL[r.status] } : { tone: 'none', text: STATUS_LABEL[r.status] },
      lists: [r.status === 'issued' || r.status === 'open' ? 'now' : 'past', ...(isExpired ? ['expired'] : [])],
    };
  });
  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Permits to work</h1>
      <p className="page-subtitle">Written permission for one high-risk task, in one place, for a set time. Close it out when the area is left safe.</p>
      <OutboxStatus />
      {canAuthorEntries(current.role) && <div className="ls__bar"><Link className="button" href={`/permits/new${q}`}>Raise a permit</Link></div>}
      <Listing
        rows={list}
        find="Task, place or person"
        tabs={[
          { key: 'now', label: 'Current', empty: 'No permits open.' },
          { key: 'expired', label: 'To close out', warn: true, empty: 'None is past its time.' },
          { key: 'past', label: 'Finished', empty: 'None finished yet.' },
        ]}
      />
    </main>
  );
}
