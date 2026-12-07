import type { SupabaseClient } from '@supabase/supabase-js';
import type { CostKind } from './costs';
import type { PriceSheet, SheetLine } from './sheet';

/**
 * A variation's price sheet under the caller's RLS (README R194): the register item, its build-up lines, the sheet
 * itself where one has been written, and what a new sheet starts from — the job's head contractor as who it is to,
 * and the project line the job's last sheet used. Lines and sheet come back only for someone who keeps the registers.
 */
export interface PriceSheetData {
  register: { id: string; project_id: string; seq: number; title: string; status: string; vr_ref: string | null };
  project: { id: string; name: string; code: string };
  org: { id: string; name: string; code: string };
  lines: SheetLine[];
  sheet: PriceSheet | null;
  defaults: { addressed_to: string | null; project_line: string };
}

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));
const SHEET_COLUMNS = 'basis, margin_percent, instruction_ref, instruction_date, addressed_to, project_line, price_date, valid_days, scope, exclusions, closing_note, item_order';

export async function loadPriceSheet(supabase: SupabaseClient, registerId: string): Promise<PriceSheetData | null> {
  // Never `select *` on the register: its value columns are locked (README R105).
  const { data: reg } = await supabase.from('variation_register').select('id, project_id, seq, title, status, vr_ref').eq('id', registerId).maybeSingle();
  if (!reg) return null;
  const [{ data: project }, { data: lineRows }, { data: sheetRow }, { data: lastOnJob }] = await Promise.all([
    supabase.from('projects').select('id, name, code, principal_contractor, org:organisations!inner(id, name, code)').eq('id', reg.project_id).maybeSingle(),
    supabase.from('variation_cost_lines').select('id, kind, description, person_name, work_date, quantity, unit, rate, amount').eq('register_id', registerId),
    supabase.from('variation_price_sheets').select(SHEET_COLUMNS).eq('register_id', registerId).maybeSingle(),
    supabase.from('variation_price_sheets').select('project_line, addressed_to').eq('project_id', reg.project_id).neq('register_id', registerId).order('updated_at', { ascending: false }).limit(1),
  ]);
  if (!project) return null;
  const org = (Array.isArray(project.org) ? project.org[0] : project.org) as { id: string; name: string; code: string };
  const last = ((lastOnJob ?? []) as Array<{ project_line: string | null; addressed_to: string | null }>)[0] ?? null;
  const lines: SheetLine[] = ((lineRows ?? []) as Array<Record<string, unknown>>).map((l) => ({
    id: String(l.id), kind: l.kind as CostKind, description: String(l.description), person_name: (l.person_name as string | null) ?? null,
    work_date: (l.work_date as string | null) ?? null, quantity: num(l.quantity), unit: String(l.unit), rate: num(l.rate), amount: num(l.amount),
  }));
  const s = sheetRow as (Omit<PriceSheet, 'item_order' | 'margin_percent' | 'basis'> & { item_order: string[] | null; margin_percent: number | string | null; basis: string | null }) | null;
  return {
    register: { id: reg.id as string, project_id: reg.project_id as string, seq: Number(reg.seq), title: reg.title as string, status: String(reg.status), vr_ref: (reg.vr_ref as string | null) ?? null },
    project: { id: project.id as string, name: project.name as string, code: project.code as string },
    org,
    lines,
    sheet: s ? { ...s, basis: s.basis === 'completed' ? 'completed' : 'price', margin_percent: num(s.margin_percent), item_order: s.item_order ?? [] } : null,
    defaults: {
      addressed_to: last?.addressed_to ?? ((project.principal_contractor as string | null)?.trim() || null),
      project_line: last?.project_line ?? (project.name as string),
    },
  };
}
