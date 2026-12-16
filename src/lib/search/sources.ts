import type { Screen } from '@/lib/roles';
import type { Tone } from '@/lib/listing';
import { fmtDate, fmtPerthDate } from '@/lib/pdf/dates';
import { KIND_LABEL as INCIDENT_KIND, STATUS_LABEL as INCIDENT_STATUS, incidentRef } from '@/lib/incidents/model';
import { KIND_LABEL as PERMIT_KIND, STATUS_LABEL as PERMIT_STATUS, permitRef } from '@/lib/permits/model';
import { KIND_LABEL as ORDER_KIND, orderRef } from '@/lib/orders/model';
import { KIND_LABEL as SWMS_KIND } from '@/lib/swms/model';
import { STATUS_LABEL as VARIATION_STATUS } from '@/lib/claims/register';
import { riskRef } from '@/lib/risks/model';
import { itpRef, lotRef, ncrRef } from '@/lib/quality/model';
import { HC_DOC_LABEL } from '@/lib/subcontract/model';
import { PLANT_KIND_LABEL, isPlantKind } from '@/lib/plant/checklist';

/**
 * Where Search looks (README R204): one row per sort of record. Each is read under the caller's own RLS and only when
 * `screen` opens for them on this job, so Search shows nobody anything its own page would not. `select` is spelled out,
 * never `*`, and never names a money column, a medical detail, an injured person or a message. A new register is a row
 * here. Health monitoring and messages are left out on purpose, and stay out.
 */
export interface Hit { id: string; href: string; title: string; sub?: Array<string | null | undefined | false>; mark?: { tone: Tone; text: string } | null; /** Opens a stored file, in a tab of its own. */ file?: boolean }
type Row = Record<string, unknown>;

export interface Source {
  key: string;
  /** The heading over what it finds. */
  label: string;
  screen: Screen;
  /** The page that lists them all. */
  page: string;
  table: string;
  select: string;
  /** Columns a word is looked for in; with `in`, columns of that joined table instead. */
  match: string[];
  in?: string;
  /** 'INC' finds INC-003 by its number (the column is `seq`). */
  ref?: string;
  /** The date column a typed day is matched against; without one, a day on its own finds nothing here. */
  day?: string;
  /** The same, where the column is a moment rather than a day: Perth's day. */
  dayAt?: string;
  /** Words that name this sort of record, so "permit trench" looks for "trench". */
  own: string[];
  /** 'job': this job's. 'org': the company's. 'both': the company's, less what belongs to another job. */
  scope: 'job' | 'org' | 'both';
  where?: Array<[column: string, op: 'eq' | 'is' | 'neq', value: string | boolean | null]>;
  order: string;
  oldestFirst?: boolean;
  /** A joined table whose `project_id` must be this job's or nobody's: another job's is not this one's to show. */
  jobOn?: string;
  /** What the page itself would not offer this person, left out here too. */
  keep?: (r: Row, role: string) => boolean;
  hit: (r: Row, q: string) => Hit;
}

const s = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const one = (v: unknown): Row => ((Array.isArray(v) ? v[0] : v) ?? {}) as Row;
const cut = (v: unknown, n = 90): string => { const t = s(v).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const label = <K extends string>(map: Record<K, string>, v: unknown): string => map[v as K] ?? s(v);
const day = (v: unknown) => (v ? fmtDate(s(v)) : null);
const at = (v: unknown) => (v ? fmtPerthDate(s(v)) : null);
const finished = (done: unknown): Hit['mark'] => (done ? { tone: 'ok', text: 'Done' } : { tone: 'warn', text: 'Not finished' });
/** A stored file's own address: the server signs it at the moment it is opened, for whoever may read its row. */
export const fileHref = (kind: string, id: string, page?: number | null) => `/api/search/file?kind=${kind}&id=${id}${page ? `#page=${page}` : ''}`;

export const DOC_KIND: Record<string, string> = { specification: 'Specification', scope: 'Scope of works', contract: 'Contract', drawing: 'Drawings', safety: 'Safety plan', programme: 'Programme', other: 'Document' };

export const SOURCES: Source[] = [
  // ---- Files: pressing one opens it.
  { key: 'documents', label: 'Job documents', screen: 'documents', page: '/documents', table: 'project_documents', select: 'id, title, kind, revision, filename, created_at', match: ['title', 'filename', 'kind'], own: ['document', 'file', 'pdf'], scope: 'job', order: 'created_at',
    hit: (r) => ({ id: s(r.id), file: true, href: fileHref('document', s(r.id)), title: `${s(r.title)}${r.revision ? ` rev ${s(r.revision)}` : ''}`, sub: [`${DOC_KIND[s(r.kind)] ?? 'Document'} · added ${at(r.created_at)}`] }) },
  { key: 'programmes', label: 'Programmes', screen: 'programme', page: '/programme', table: 'project_programmes', select: 'id, kind, title, revision, issued_on, created_at', match: ['title', 'revision', 'notes', 'kind'], own: ['programme', 'file', 'pdf'], scope: 'job', where: [['voided_at', 'is', null]], order: 'created_at',
    hit: (r) => ({ id: s(r.id), file: true, href: fileHref('programme', s(r.id)), title: `${s(r.title)}${r.revision ? ` · ${s(r.revision)}` : ''}`, sub: [`${r.kind === 'lookahead' ? 'Look-ahead' : 'Construction programme'}${r.issued_on ? ` · ${day(r.issued_on)}` : ''}`] }) },
  { key: 'hc', label: 'Head contractor’s plans', screen: 'construction', page: '/construction', table: 'head_contractor_documents', select: 'id, kind, title, revision, received_on, file_path, superseded_by', match: ['title', 'revision', 'notes', 'kind'], own: ['plan', 'document', 'file', 'pdf'], scope: 'job', order: 'received_on',
    hit: (r, q) => ({ id: s(r.id), file: Boolean(r.file_path), href: r.file_path ? fileHref('hc', s(r.id)) : `/construction${q}`, title: `${s(r.title)}${r.revision ? ` · ${s(r.revision)}` : ''}`, sub: [`${label(HC_DOC_LABEL, r.kind)} · received ${day(r.received_on)}`, !r.file_path && 'Sighted, no copy kept'], mark: r.superseded_by ? { tone: 'none', text: 'Replaced' } : null }) },
  { key: 'qa_docs', label: 'Test reports and certificates', screen: 'qa', page: '/qa', table: 'qa_record_documents', select: 'id, title, file_name, added_at, qa_records(lot_or_element)', match: ['title', 'file_name'], own: ['report', 'document', 'file', 'pdf', 'certificate'], scope: 'job', where: [['removed_at', 'is', null]], order: 'added_at',
    hit: (r) => ({ id: s(r.id), file: true, href: fileHref('qa', s(r.id)), title: s(r.title), sub: [[s(one(r.qa_records).lot_or_element), `added ${at(r.added_at)}`].filter(Boolean).join(' · ')] }) },
  { key: 'procedures', label: 'Policies & procedures', screen: 'procedures', page: '/procedures', table: 'controlled_documents', select: 'id, title, kind, doc_number, document_versions(status)', match: ['title', 'doc_number', 'kind'], own: ['document', 'file', 'pdf'], scope: 'org', where: [['active', 'eq', true]], order: 'title', oldestFirst: true,
    keep: (r, role) => role === 'admin' || role === 'pm' || (Array.isArray(r.document_versions) && (r.document_versions as Row[]).some((v) => v.status === 'current')),
    hit: (r, q) => ({ id: s(r.id), href: `/procedures/${s(r.id)}${q}`, title: s(r.title), sub: [s(r.doc_number)] }) },
  { key: 'forms', label: 'Forms to fill', screen: 'forms', page: '/forms', table: 'form_templates', select: 'id, title, code, audience', match: ['title', 'code', 'basis', 'category'], own: ['form', 'checklist'], scope: 'org', where: [['status', 'eq', 'issued']], order: 'title', oldestFirst: true,
    keep: (r, role) => !Array.isArray(r.audience) || r.audience.length === 0 || (r.audience as string[]).includes(role),
    hit: (r, q) => ({ id: s(r.id), href: `/forms/fill/new${q}&template=${s(r.id)}`, title: s(r.title), sub: [s(r.code)] }) },
  // ---- Daily records.
  { key: 'days', label: 'Diary days', screen: 'entries', page: '/entries', table: 'entries', select: 'id, entry_no, entry_date, status', match: ['entry_no'], day: 'entry_date', own: ['diary', 'docket', 'day', 'entry'], scope: 'job', order: 'entry_date',
    hit: (r, q) => ({ id: s(r.id), href: r.status === 'signed' ? `/entries/${s(r.id)}/signed${q}` : `/entries/${s(r.id)}/review${q}`, title: `Diary, ${day(r.entry_date)}`, sub: [s(r.entry_no)], mark: r.status === 'signed' ? { tone: 'ok', text: 'Signed' } : { tone: 'warn', text: 'Draft' } }) },
  { key: 'prestarts', label: 'Prestarts', screen: 'prestart', page: '/prestart', table: 'prestarts', select: 'id, prestart_date, supervisor_name, work_planned, completed_at', match: ['supervisor_name', 'work_planned', 'hazards', 'notes'], day: 'prestart_date', own: ['prestart', 'pre-start'], scope: 'job', order: 'prestart_date',
    hit: (r, q) => ({ id: s(r.id), href: `/prestart/${s(r.id)}${q}`, title: `Prestart, ${day(r.prestart_date)}`, sub: [cut(r.work_planned), `Run by ${s(r.supervisor_name)}`], mark: finished(r.completed_at) }) },
  { key: 'toolbox', label: 'Toolbox talks', screen: 'toolbox', page: '/toolbox', table: 'toolbox_talks', select: 'id, talk_date, topic, presenter_name, completed_at', match: ['topic', 'summary', 'presenter_name'], day: 'talk_date', own: ['toolbox', 'talk'], scope: 'job', order: 'talk_date',
    hit: (r, q) => ({ id: s(r.id), href: `/toolbox/${s(r.id)}${q}`, title: s(r.topic), sub: [`${day(r.talk_date)} · ${s(r.presenter_name)}`], mark: finished(r.completed_at) }) },
  // ---- Safety.
  { key: 'incidents', label: 'Hazards & incidents', screen: 'incidents', page: '/incidents', table: 'incidents', select: 'id, seq, kind, status, occurred_at, location, description', match: ['description', 'location', 'plant', 'immediate_actions', 'hazard_type'], ref: 'INC', dayAt: 'occurred_at', own: ['hazard', 'incident', 'miss'], scope: 'job', order: 'occurred_at',
    hit: (r, q) => ({ id: s(r.id), href: `/incidents/${s(r.id)}${q}`, title: `${label(INCIDENT_KIND, r.kind)}${r.location ? `, ${s(r.location)}` : ''}`, sub: [cut(r.description), `${incidentRef(Number(r.seq))} · ${at(r.occurred_at)}`], mark: { tone: r.status === 'closed' ? 'ok' : 'warn', text: label(INCIDENT_STATUS, r.status) } }) },
  { key: 'swms', label: 'SWMS & JSA', screen: 'swms', page: '/swms', table: 'swms', select: 'id, kind, title, version, status', match: ['title', 'activity', 'plant', 'file_name'], own: ['swms', 'jsa'], scope: 'job', order: 'updated_at',
    hit: (r, q) => ({ id: s(r.id), href: `/swms/${s(r.id)}${q}`, title: s(r.title), sub: [`${label(SWMS_KIND, r.kind)} · version ${s(r.version)}`], mark: r.status === 'active' ? { tone: 'ok', text: 'In use' } : r.status === 'draft' ? { tone: 'warn', text: 'Draft' } : { tone: 'none', text: 'Replaced' } }) },
  { key: 'permits', label: 'Permits', screen: 'permits', page: '/permits', table: 'permits', select: 'id, seq, kind, title, location, valid_from, status', match: ['title', 'location', 'holder_name', 'plant', 'kind'], ref: 'PTW', dayAt: 'valid_from', own: ['permit', 'ptw'], scope: 'job', order: 'valid_from',
    hit: (r, q) => ({ id: s(r.id), href: `/permits/${s(r.id)}${q}`, title: s(r.title), sub: [`${label(PERMIT_KIND, r.kind)}${r.location ? ` · ${s(r.location)}` : ''}`, `${permitRef(Number(r.seq))}${r.valid_from ? ` · ${at(r.valid_from)}` : ''}`], mark: { tone: r.status === 'closed' ? 'ok' : r.status === 'cancelled' ? 'none' : 'warn', text: label(PERMIT_STATUS, r.status) } }) },
  { key: 'inspections', label: 'Inspections', screen: 'inspections', page: '/inspections', table: 'inspections', select: 'id, template_name, inspection_date, area, inspector_name, completed_at', match: ['template_name', 'area', 'inspector_name', 'summary'], day: 'inspection_date', own: ['inspection'], scope: 'job', order: 'inspection_date',
    hit: (r, q) => ({ id: s(r.id), href: `/inspections/${s(r.id)}${q}`, title: `${s(r.template_name)}${r.area ? `, ${s(r.area)}` : ''}`, sub: [`${day(r.inspection_date)} · ${s(r.inspector_name)}`], mark: finished(r.completed_at) }) },
  { key: 'filled', label: 'Forms filled', screen: 'forms', page: '/forms', table: 'form_submissions', select: 'id, template_title, subject_person, status, completed_at, started_at', match: ['template_title', 'template_code', 'subject_person'], own: ['form', 'checklist'], scope: 'job', where: [['voided_at', 'is', null]], order: 'started_at',
    hit: (r, q) => ({ id: s(r.id), href: r.status === 'completed' ? `/forms/${s(r.id)}${q}` : `/forms/fill/${s(r.id)}${q}`, title: s(r.template_title), sub: [[s(r.subject_person), at(r.completed_at ?? r.started_at)].filter(Boolean).join(' · ')], mark: finished(r.completed_at) }) },
  { key: 'chemicals', label: 'Chemicals', screen: 'chemicals', page: '/chemicals', table: 'chemical_products', select: 'id, name, manufacturer, used_for', match: ['name', 'manufacturer', 'product_code', 'used_for'], own: ['chemical', 'sds', 'msds'], scope: 'org', where: [['active', 'eq', true]], order: 'name', oldestFirst: true,
    hit: (r, q) => ({ id: s(r.id), href: `/chemicals/${s(r.id)}${q}`, title: s(r.name), sub: [[s(r.manufacturer), s(r.used_for)].filter(Boolean).join(' · ')] }) },
  // ---- Quality, actions and risks.
  { key: 'qa_records', label: 'Inspection and test records', screen: 'qa', page: '/qa', table: 'qa_records', select: 'id, lot_or_element, activity_no, completed_at, voided_at, updated_at, qa_templates(title)', match: ['lot_or_element', 'activity_no', 'comments'], own: ['itr', 'itp', 'lot', 'record'], scope: 'job', order: 'updated_at',
    hit: (r, q) => ({ id: s(r.id), href: `/qa/record/${s(r.id)}${q}`, title: s(r.lot_or_element) || 'No lot named', sub: [s(one(r.qa_templates).title)], mark: r.voided_at ? { tone: 'none', text: 'Voided' } : r.completed_at ? { tone: 'ok', text: 'Signed' } : { tone: 'warn', text: 'Not finished' } }) },
  { key: 'qa_itps', label: 'Inspection and test plans', screen: 'qa', page: '/qa', table: 'qa_itp_instances', select: 'id, status, qa_templates!inner(title, code, revision)', match: ['title', 'code'], in: 'qa_templates', own: ['itp', 'plan'], scope: 'job', where: [['voided_at', 'is', null]], order: 'created_at',
    hit: (r, q) => { const t = one(r.qa_templates); return { id: s(r.id), href: `/qa/itp/${s(r.id)}${q}`, title: s(t.title), sub: [`${s(t.code)} rev ${s(t.revision)}`] }; } },
  { key: 'itps', label: 'Lots: test plans', screen: 'quality', page: '/quality', table: 'itps', select: 'id, code, title, revision, status', match: ['code', 'title', 'spec_reference'], own: ['itp', 'plan'], scope: 'job', order: 'created_at',
    hit: (r, q) => ({ id: s(r.id), href: `/quality/itp/${s(r.id)}${q}`, title: s(r.title), sub: [itpRef(s(r.code), Number(r.revision))] }) },
  { key: 'lots', label: 'Lots', screen: 'quality', page: '/quality', table: 'lots', select: 'id, seq, description, location', match: ['description', 'location'], ref: 'LOT', own: ['lot'], scope: 'job', order: 'seq',
    hit: (r, q) => ({ id: s(r.id), href: `/quality/lot/${s(r.id)}${q}`, title: cut(r.description), sub: [`${lotRef(Number(r.seq))} · ${s(r.location)}`] }) },
  { key: 'ncrs', label: 'Non-conformances', screen: 'quality', page: '/quality', table: 'ncrs', select: 'id, seq, observation, location, status', match: ['observation', 'location'], ref: 'NCR', own: ['ncr', 'non-conformance'], scope: 'job', order: 'seq',
    hit: (r, q) => ({ id: s(r.id), href: `/quality/ncr/${s(r.id)}${q}`, title: cut(r.observation), sub: [ncrRef(Number(r.seq))], mark: r.status === 'closed' ? { tone: 'ok', text: 'Closed' } : { tone: 'warn', text: 'Open' } }) },
  { key: 'actions', label: 'Actions', screen: 'actions', page: '/actions', table: 'action_register', select: 'id, origin, action, owner_name, due_on, done_at, project_id', match: ['action', 'detail', 'owner_name'], own: ['action'], scope: 'both', order: 'raised_at',
    hit: (r, q) => ({ id: `${s(r.origin)}-${s(r.id)}`, href: `/actions${q}${r.done_at ? '&show=done' : ''}`, title: cut(r.action), sub: [[s(r.owner_name), r.due_on ? `due ${day(r.due_on)}` : ''].filter(Boolean).join(' · ')], mark: r.done_at ? { tone: 'ok', text: 'Done' } : { tone: 'warn', text: 'Open' } }) },
  { key: 'risks', label: 'Risks', screen: 'risks', page: '/risks', table: 'risks', select: 'id, seq, profile_id, hazard, unwanted_event, status, risk_profiles!inner(name, project_id)', match: ['hazard', 'unwanted_event', 'task', 'step'], ref: 'RSK', own: ['risk'], scope: 'org', jobOn: 'risk_profiles', order: 'seq',
    hit: (r, q) => ({ id: s(r.id), href: `/risks/${s(r.profile_id)}${q}`, title: cut(r.hazard), sub: [cut(r.unwanted_event), `${riskRef(Number(r.seq))} · ${s(one(r.risk_profiles).name)}`] }) },
  // ---- Plant, orders, deliveries.
  { key: 'plant', label: 'Machines', screen: 'plant', page: '/plant', table: 'plant_register', select: 'id, name, kind, plant_no, make_model', match: ['name', 'plant_no', 'make_model', 'registration_no', 'kind'], own: ['machine', 'plant'], scope: 'org', where: [['active', 'eq', true]], order: 'name', oldestFirst: true,
    hit: (r, q) => ({ id: s(r.id), href: `/plant/machine/${s(r.id)}${q}`, title: s(r.name), sub: [[isPlantKind(s(r.kind)) ? label(PLANT_KIND_LABEL, r.kind) : s(r.kind), s(r.plant_no), s(r.make_model)].filter(Boolean).join(' · ')] }) },
  { key: 'assets', label: 'Equipment', screen: 'assets', page: '/assets', table: 'assets', select: 'id, name, asset_no, location, active', match: ['name', 'asset_no', 'serial_no', 'make_model', 'location', 'category', 'barcode'], own: ['equipment', 'asset'], scope: 'org', where: [['plant_id', 'is', null]], order: 'name', oldestFirst: true,
    hit: (r, q) => ({ id: s(r.id), href: `/assets/${s(r.id)}${q}`, title: s(r.name), sub: [[s(r.asset_no), s(r.location)].filter(Boolean).join(' · ')], mark: r.active ? null : { tone: 'none', text: 'No longer in use' } }) },
  { key: 'orders', label: 'Orders & plant issues', screen: 'orders', page: '/orders', table: 'orders', select: 'id, seq, kind, status, item, quantity, plant, supplier', match: ['item', 'plant', 'supplier', 'order_ref', 'notes'], ref: 'ORD', own: ['order', 'issue'], scope: 'job', order: 'seq',
    hit: (r, q) => ({ id: s(r.id), href: `/orders/${s(r.id)}${q}`, title: s(r.item), sub: [[s(r.quantity), s(r.plant), s(r.supplier)].filter(Boolean).join(' · '), `${orderRef(Number(r.seq))} · ${label(ORDER_KIND, r.kind)}`], mark: r.status === 'done' ? { tone: 'ok', text: 'Done' } : r.status === 'cancelled' ? { tone: 'none', text: 'Cancelled' } : { tone: 'warn', text: r.status === 'ordered' ? 'Ordered' : 'Open' } }) },
  { key: 'deliveries', label: 'Deliveries', screen: 'deliveries', page: '/deliveries', table: 'deliveries', select: 'id, booked_for, item, quantity, supplier, status', match: ['item', 'supplier', 'docket_ref', 'notes'], day: 'booked_for', own: ['delivery', 'deliveries'], scope: 'job', order: 'booked_for',
    hit: (r, q) => ({ id: s(r.id), href: `/deliveries${q}&month=${s(r.booked_for).slice(0, 7)}`, title: s(r.item), sub: [[day(r.booked_for), s(r.quantity), s(r.supplier)].filter(Boolean).join(' · ')], mark: r.status === 'received' ? { tone: 'ok', text: 'Received' } : r.status === 'cancelled' ? { tone: 'none', text: 'Cancelled' } : { tone: 'none', text: 'Booked' } }) },
  // ---- What the job is owed. No figure of any kind: the variation's own page decides who sees the money.
  { key: 'variations', label: 'Variations', screen: 'variations', page: '/variations', table: 'variation_register', select: 'id, seq, title, vr_ref, status', match: ['title', 'vr_ref'], ref: 'V', own: ['variation'], scope: 'job', order: 'seq',
    hit: (r, q) => ({ id: s(r.id), href: `/variations/${s(r.id)}${q}`, title: s(r.title), sub: [[r.seq != null ? `V-${String(r.seq).padStart(3, '0')}` : '', s(r.vr_ref)].filter(Boolean).join(' · ')], mark: { tone: 'none', text: label(VARIATION_STATUS, r.status) } }) },
  // ---- People and companies.
  { key: 'staff', label: 'Staff', screen: 'staff', page: '/staff', table: 'staff', select: 'id, name, role, active', match: ['name', 'role', 'employer'], own: ['staff', 'person'], scope: 'org', order: 'name', oldestFirst: true,
    hit: (r, q) => ({ id: s(r.id), href: `/staff${q}&person=${s(r.id)}`, title: s(r.name), sub: [s(r.role)], mark: r.active ? null : { tone: 'none', text: 'Left' } }) },
  { key: 'subcontractors', label: 'Subcontractors', screen: 'subcontractors', page: '/subcontractors', table: 'subcontractors', select: 'id, name, trade, active', match: ['name', 'trade', 'abn', 'contact_name'], own: ['subcontractor', 'subbie'], scope: 'org', order: 'name', oldestFirst: true,
    hit: (r, q) => ({ id: s(r.id), href: `/subcontractors/${s(r.id)}${q}`, title: s(r.name), sub: [s(r.trade)], mark: r.active ? null : { tone: 'none', text: 'No longer used' } }) },
];
