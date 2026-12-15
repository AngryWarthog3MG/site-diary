import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject } from '@/lib/auth';
import { sees, canAuthorEntries, canRunTalks } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { perthToday } from '@/lib/push/decide';
import { fmtDate } from '@/lib/pdf/dates';
import { loadChemicals } from '@/lib/chemicals/load';
import { SDS_STATUS_LABEL, hazardLabel, sdsNeedsAttention } from '@/lib/chemicals/model';
import { ChemicalsScreen } from './chemicals-screen';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Chemicals & SDS · Kooboolong IMS' };

/**
 * The hazardous chemicals register for this workplace: what is here, where it
 * is kept, and whether the register holds a current safety data sheet for each.
 *
 * Every role reads this one, labourers included — reg. 346(3) requires the
 * register be readily accessible to the workers involved in using, handling or
 * storing the chemical. The page prints, which is the backup WorkSafe WA asks
 * for when the power or the network is out.
 */
export default async function ChemicalsPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { userId, memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'chemicals')) redirect(`/?project=${current.project_id}`);

  const supabase = await createClient();
  const today = perthToday();
  const data = await loadChemicals(supabase, current.project_id, current.project.org.id, today);
  const q = `?project=${current.project_id}`;
  const canKeepList = canAuthorEntries(current.role);
  const canPutOnSite = canRunTalks(current.role);

  const list: ListRow[] = data.register.map((line) => {
    const bad = sdsNeedsAttention(line.status);
    return {
      id: line.productId, href: `/chemicals/${line.productId}${q}`, title: line.name,
      sub: [
        [line.manufacturer, line.dgClass ? `DG class ${line.dgClass}` : null].filter(Boolean).join(' · '),
        [line.location ? `Kept at ${line.location}` : null, line.quantity].filter(Boolean).join(' · '),
        line.hazardClasses.map(hazardLabel).join(' · '),
      ],
      mark: { tone: !bad ? 'ok' : line.status === 'due' ? 'warn' : 'bad', label: SDS_STATUS_LABEL[line.status], text: line.reviewDue ? `Review by ${fmtDate(line.reviewDue)}` : 'Safety data sheet' },
      lists: ['all', ...(bad ? ['bad'] : [])],
    };
  });

  return (
    <main className="sheet chemreg">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Chemicals &amp; SDS</h1>
      <p className="page-subtitle">Everything hazardous on this site. Press one to read how to use it safely, what to wear, and what to do if it spills.</p>

      <p className="chemreg__asof caption">Register as at {fmtDate(today)} · {current.project.org.name} · {current.project.name}</p>
      {/* Every line at once: this page is printed for the smoko hut, and a print may not stop at thirty. */}
      <Listing
        rows={list}
        whole
        find="Product, place or hazard"
        tabs={[
          { key: 'all', label: 'On this site', empty: canPutOnSite ? 'Nothing recorded yet. Add the diesel, the degreaser, the weedkiller, the two-stroke — anything with a hazard on the label.' : 'Nothing recorded yet. If you are using fuel, degreaser, weedkiller or anything with a hazard on the label, ask your supervisor to add it and its safety data sheet.' },
          { key: 'bad', label: 'Sheet missing or old', warn: true, empty: 'Every one has a current safety data sheet.' },
        ]}
      />

      <ChemicalsScreen
        projectId={current.project_id}
        orgId={current.project.org.id}
        userId={userId}
        canKeepList={canKeepList}
        canPutOnSite={canPutOnSite}
        products={data.products.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, onJob: data.onJob.has(p.id) }))}
      />
      <p style={{ marginTop: '1rem' }}><a className="linklike" href={`/api/chemicals/pdf?project=${current.project_id}`} target="_blank" rel="noreferrer">Print the register</a></p>

      <hr className="rule" />
      <p className="caption">
        Kept under the Work Health and Safety (General) Regulations 2022 (WA) reg. 346. A sheet is reviewed at
        least every five years, so one older than that is not current and the register says so.
      </p>
    </main>
  );
}
