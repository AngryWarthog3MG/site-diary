/**
 * The registers the Registers screen edits in place (README R118), and the
 * ones kept on their own screens that it points to. Pure.
 */

export const REGISTER_KINDS = [
  { key: 'plant', label: 'Machines', what: 'Excavators, trucks and trailers', pdf: '/api/plant/register/pdf' },
  { key: 'chemicals', label: 'Chemicals', what: 'And their safety data sheets', pdf: '/api/chemicals/pdf' },
  { key: 'calibration', label: 'Measuring gear', what: 'Gauges and levels, and their calibration', pdf: '/api/quality/equipment/pdf' },
] as const;

export type RegisterKind = (typeof REGISTER_KINDS)[number]['key'];

export function readKind(value: unknown): RegisterKind {
  return REGISTER_KINDS.some((k) => k.key === value) ? (value as RegisterKind) : 'plant';
}

/**
 * Registers whose lines are records in their own right — signed, numbered or
 * frozen — so they are kept where they are made and only pointed to from here.
 */
export const OTHER_REGISTERS: ReadonlyArray<{ href: string; label: string; what: string }> = [
  { href: '/assets', label: 'Assets & equipment', what: 'Everything owned or hired, and who has it' },
  { href: '/training', label: 'Training matrix', what: 'Tickets, and when they expire' },
  { href: '/subcontractors', label: 'Subcontractors', what: 'Insurances, SWMS and licences' },
  { href: '/swms', label: 'SWMS & JSA', what: 'Method statements and who signed' },
  { href: '/incidents', label: 'Hazards & incidents', what: 'Every report and its actions' },
  { href: '/permits', label: 'Permits to work', what: 'Issued, live and closed' },
  { href: '/quality', label: 'Lots, hold points & NCRs', what: 'The quality record' },
  { href: '/risks', label: 'Risk register', what: 'Hazards rated, and their controls' },
  { href: '/procedures', label: 'Policies & procedures', what: 'Versions, and who has signed' },
  { href: '/variations', label: 'Variation tracker', what: 'Each one from raised to paid' },
];
