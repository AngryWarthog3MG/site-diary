import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { requireUser, resolveProject, canRunTalks } from '@/lib/auth';
import { sees } from '@/lib/roles';
import { BrandMark } from '@/components/brand-mark';
import { Listing } from '@/components/listing';
import type { ListRow } from '@/lib/listing';
import { OutboxStatus } from '@/components/outbox-status';
import { fmtDate, fmtPerthDate } from '@/lib/pdf/dates';
import { perthToday } from '@/lib/push/decide';
import { orderRef, statusLabel, isFinished, type OrderKind, type OrderStatus } from '@/lib/orders/model';
import { RaiseOrder } from './raise-order';
import { WatchOrders } from './watch-orders';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Orders & plant issues · Kooboolong IMS' };

interface Row {
  id: string; seq: number; kind: OrderKind; status: OrderStatus; item: string; quantity: string | null; plant: string | null;
  needed_by: string | null; urgent: boolean; raised_on_device_at: string; supplier: string | null; done_at: string | null; cancelled_at: string | null;
}

/** The register: what still has to happen at the top, urgent first; what is finished below. */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ project?: string }> }) {
  const { userId, memberships } = await requireUser();
  const { project } = await searchParams;
  const current = resolveProject(memberships, project);
  if (!current) return <main className="sheet"><p className="notice gap">You are not on an active project.</p></main>;
  if (!sees(current, 'orders')) redirect(`/?project=${current.project_id}`);
  const supabase = await createClient();
  const [{ data }, { data: plant }] = await Promise.all([
    supabase.from('orders')
      .select('id, seq, kind, status, item, quantity, plant, needed_by, urgent, raised_on_device_at, supplier, done_at, cancelled_at')
      .eq('project_id', current.project_id).order('raised_on_device_at', { ascending: false }).limit(300),
    supabase.from('project_plant').select('plant:plant_register!inner(name)').eq('project_id', current.project_id).eq('active', true),
  ]);
  const rows = (data ?? []) as Row[];
  const today = perthToday();
  const rank = (r: Row) => (r.urgent ? 0 : 1) * 10 + (r.needed_by && r.needed_by < today ? 0 : 1);
  const live = rows.filter((r) => !isFinished(r.status)).sort((a, b) => rank(a) - rank(b) || (a.needed_by ?? '9999').localeCompare(b.needed_by ?? '9999') || a.raised_on_device_at.localeCompare(b.raised_on_device_at));
  const finished = rows.filter((r) => isFinished(r.status)).slice(0, 40);
  const plantNames = (plant ?? []).map((p) => { const r = Array.isArray(p.plant) ? p.plant[0] : p.plant; return String((r as { name: string } | null)?.name ?? ''); }).filter(Boolean);
  const q = `?project=${current.project_id}`;

  const list: ListRow[] = [...live, ...finished].map((r) => {
    const done = isFinished(r.status);
    const late = !done && r.needed_by != null && r.needed_by < today;
    return {
      id: r.id, href: `/orders/${r.id}${q}`, title: [r.item, r.quantity].filter(Boolean).join(' · '),
      sub: [[r.plant, r.supplier].filter(Boolean).join(' · '), `${orderRef(r.seq)} · asked for ${fmtPerthDate(r.raised_on_device_at)}`],
      alert: !done && r.needed_by ? `Needed by ${fmtDate(r.needed_by)}${late ? ' — late' : ''}` : null,
      mark: { tone: done ? (r.status === 'cancelled' ? 'none' : 'ok') : late ? 'bad' : r.urgent ? 'bad' : r.status === 'open' ? 'warn' : 'none', label: r.urgent && !done ? 'Urgent' : null, text: statusLabel(r.kind, r.status) },
      lists: [done ? 'done' : r.kind === 'material' ? 'orders' : 'issues', ...(late ? ['late'] : [])],
    };
  });

  return (
    <main className="sheet">
      <p className="label"><BrandMark size={18} /> {current.project.name}</p>
      <h1 className="page-title">Orders &amp; plant issues</h1>
      <p className="page-subtitle">Anything the job needs, or anything wrong with a machine. Add it the moment you think of it; the office takes it from there.</p>
      <OutboxStatus />
      {canRunTalks(current.role) && <RaiseOrder projectId={current.project_id} userId={userId} plant={plantNames} />}
      <Listing
        rows={list}
        firstFilled
        find="Item, machine or supplier"
        tabs={[
          { key: 'orders', label: 'Orders', empty: 'Nothing to order.' },
          { key: 'issues', label: 'Plant issues', empty: 'No plant issues open.' },
          { key: 'late', label: 'Late', warn: true, empty: 'Nothing is late.' },
          { key: 'done', label: 'Finished', empty: 'Nothing finished yet.' },
        ]}
      />
      {(current.role === 'admin' || current.role === 'pm') && <WatchOrders orgId={current.project.org.id} userId={userId} />}
    </main>
  );
}
