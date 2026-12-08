// `.ts` on purpose: `src/lib/jobs.ts` is node-tested and loads this file directly.
import { canAuthorEntries, sees, type Access, type Screen } from './roles.ts';
import type { MemberRole } from '@/types/database';

/**
 * The one list of the app's sections. The home page draws it as the heading
 * bar with a panel under each heading, the phone's Menu drawer draws it as a
 * list, the desktop rail draws it as links.
 * Three drawings, one list — a section added here appears in all three, and a
 * label changed here changes everywhere at once.
 *
 * `screen` is what `canSee` judges; `when` covers the two doors that are not
 * a screen of their own: the crew pages (anyone who can write the diary) and
 * All jobs (anyone on more than one).
 *
 * Two parts, Site and Company (README R87, R111). A group's `scope` says which:
 * 'site' is this job's own record; 'company' is the office's — the same on
 * every job — with headings of its own, so nobody edits the company's list
 * believing it is this job's. A section that is honestly both (Plant: the
 * machines here, and the fleet behind them) stays with the job and labels its
 * company half on the page.
 */
/** What a job has that most do not (README R190): a door drawn only on the jobs that have it. */
export type JobFeature = 'watering';

export interface NavItem {
  href: string;
  name: string;
  /** The rail's shorter label, when the full name would wrap. */
  short?: string;
  what: string;
  screen?: Screen;
  when?: 'canRecord' | 'multiJob';
  /** Drawn only on a job that has this (README R190) — the role's screen still decides who. */
  feature?: JobFeature;
}

/** Two parts (README R111): the job you are standing on, and the company that runs every job. */
export type NavScope = 'site' | 'company';
export interface NavGroup { label: string; items: NavItem[]; scope: NavScope }

/** The two parts' names: the site's headings are captioned as this job's; the company's carry its name. */
export const SITE_LABEL = 'This job';
export const COMPANY_LABEL = 'The company';

export const HOME_ITEM: NavItem = { href: '/', name: 'Home', what: 'Today’s diary — record it, or type it in', screen: 'today' };

export const NAV_GROUPS: NavGroup[] = [
  // ---- Site: this job's own record ------------------------------------------------------------
  // Filed by what a thing IS, under a heading that says so (README R191): a door goes where someone who has never
  // seen the app would look for it, and the headings run in the order a job is worked — the day, the work, the
  // plant, then safety, health and environment, quality, the system's housekeeping, the money, the people.
  {
    // What happens every day on site, in the order it happens: the gate, the briefing, the diary and its photographs, and the week they roll up into.
    label: 'Each day', scope: 'site',
    items: [
      { href: '/signin', name: 'Site sign-in', what: 'Who is on site now — in and out at the gate', screen: 'signin' },
      { href: '/prestart', name: 'Prestarts', what: 'Morning briefing and sign-on — with each machine’s check', screen: 'prestart' },
      { href: '/prestart/sign', name: 'Sign on to the prestart', short: 'Sign on', what: 'Today’s briefing on your job — read it and sign on from your own phone', screen: 'prestart_sign' },
      { href: '/entries', name: 'Daily Diary', what: 'Every day’s diary — signed days and their PDFs', screen: 'entries' },
      { href: '/entries/photos', name: 'Photographs', short: 'Photos', what: 'Every photograph on the job in one place, by day — search by what it shows or when, download a month', screen: 'entries' },
      { href: '/reports/weekly', name: 'Weekly report', what: 'The week, rolled up', screen: 'weekly' },
    ],
  },
  {
    // The work itself: the plan, how far along it is, what is ordered and arriving, and the watering where a job has it.
    label: 'Site works', scope: 'site',
    items: [
      { href: '/programme', name: 'Programme', what: 'The construction programme as issued, and the two-week look-aheads', screen: 'programme' },
      { href: '/progress', name: 'Progress', what: 'How far along each area is', screen: 'progress' },
      { href: '/orders', name: 'Orders & plant issues', short: 'Orders', what: 'Diesel, consumables, anything to order — and a light out on a machine', screen: 'orders' },
      { href: '/deliveries', name: 'Calendar', what: 'Deliveries booked to arrive, day by day — on this job, or every job on one calendar', screen: 'deliveries' },
      { href: '/watering', name: 'Watering register', short: 'Watering', what: 'Each area, each day: how it was watered and for how many hours, supplementary watering, and the day’s maximum temperature', screen: 'watering', feature: 'watering' },
    ],
  },
  {
    // The machines and the gear: each machine's daily check, and everything the company owns or hires on this job.
    label: 'Plant & equipment', scope: 'site',
    items: [
      { href: '/plant', name: 'Plant prestarts', short: 'Plant', what: 'Each machine checked before use, daily — defects and the register', screen: 'plant' },
      { href: '/assets', name: 'Assets & equipment', short: 'Assets', what: 'Extinguishers, first-aid kits, leads, slings, harnesses, hired gear and the machines — where each is, who has it, and what is due on it', screen: 'assets' },
    ],
  },
  {
    // Working safely on site: what was reported, inspected, permitted and briefed.
    label: 'Safety', scope: 'site',
    items: [
      { href: '/safety', name: 'Safety dashboard', short: 'Safety', what: 'Open actions, expiring tickets, injuries and rates — read from the record', screen: 'safety' },
      { href: '/incidents', name: 'Hazards & incidents', what: 'Report it in a minute; actions until it is closed', screen: 'incidents' },
      { href: '/inspections', name: 'Inspections', what: 'Site walks, environmental and quality checks', screen: 'inspections' },
      { href: '/forms', name: 'Forms', what: 'The company’s checklists filled on the phone — fatigue, observations, hire, crack checks — and what they found', screen: 'forms' },
      { href: '/permits', name: 'Permits to work', what: 'Hot work, excavation, confined space, heights, electrical', screen: 'permits' },
      { href: '/swms', name: 'SWMS & JSA', what: 'Method statements — written here or filed as documents — and who has signed on', screen: 'swms' },
      { href: '/swms/sign', name: 'Sign on to a SWMS', short: 'Sign on', what: 'Read the method statement for your work and sign on from your own phone', screen: 'swms_sign' },
      { href: '/toolbox', name: 'Toolbox talks', what: 'Weekly talk and sign-on', screen: 'toolbox' },
      { href: '/emergency', name: 'Emergency plan', short: 'Emergency', what: 'Muster point, nearest hospital, who to call — and the drills that test it', screen: 'emergency' },
      { href: '/construction', name: 'Construction records', short: 'Construction', what: 'WHS management plan, services and trenches for each dig, white cards', screen: 'construction' },
    ],
  },
  {
    // What can harm people's health or the ground: chemicals, asbestos, and the environmental record.
    label: 'Health & environment', scope: 'site',
    items: [
      { href: '/chemicals', name: 'Chemicals & SDS', short: 'Chemicals', what: 'What is on site, and a current safety data sheet for each', screen: 'chemicals' },
      { href: '/asbestos', name: 'Asbestos', what: 'The site register, its management plan, the crew briefed, and any removal', screen: 'asbestos' },
      { href: '/environment', name: 'Environment', what: 'Aspects and impacts, legal register, compliance checks, monitoring, after-rain checks', screen: 'environment' },
    ],
  },
  {
    // Building it right: the inspection and test plans and the records filled in against them.
    label: 'Quality', scope: 'site',
    items: [
      { href: '/quality', name: 'Quality', what: 'Inspection and test plans, lots and hold points, non-conformances', screen: 'quality' },
      { href: '/qa', name: 'ITPs & ITRs', what: 'The job’s inspection and test plans, and the records filled in for every lot and pour', screen: 'qa' },
    ],
  },
  {
    // The management system's own housekeeping: what is to be done, what falls due, the risks, the audits.
    label: 'Compliance', scope: 'site',
    items: [
      { href: '/actions', name: 'Action register', short: 'Actions', what: 'Everything to be done, from every record and by hand — who holds it and when it is due', screen: 'actions' },
      { href: '/due', name: "What's due", what: 'Audits, reviews, drills, safety data sheets and tickets, in the order they need doing', screen: 'obligations' },
      { href: '/risks', name: 'Risk register', short: 'Risks', what: 'Risk profiles for the company, the job and its assets — each hazard rated before and after controls, the controls in place and planned', screen: 'risks' },
      { href: '/audits', name: 'Audits and reviews', short: 'Audits', what: 'Internal audits, management reviews, and their actions until closed', screen: 'audits' },
    ],
  },
  {
    // What the job is owed beyond the contract, and the notices that protect it.
    label: 'Claims', scope: 'site',
    items: [
      { href: '/claims', name: 'Claims', what: 'Delays, variations, dayworks', screen: 'claims' },
      { href: '/dayworks', name: 'Dayworks schedule', short: 'Dayworks', what: 'Works completed under daywork and the total hours, by period — printable', screen: 'claims' },
      { href: '/variations', name: 'Variation tracker', what: 'Each one walked from raised to paid — where it is, what it waits on', screen: 'variations' },
      { href: '/notices', name: 'Notices', what: 'Instructions and events from the diary, and the notices we send about them', screen: 'notices' },
    ],
  },
  {
    // Who is on the job, what they are trained for — and what is yours: your messages and your details. No "Your name"
    // item (Mitchell, 08/12): it only showed a name the office sets, which My details already shows. The /name page stays —
    // requireUser sends an account with no name there, once.
    label: 'People', scope: 'site',
    items: [
      { href: '/settings/members', name: 'Who is on this job', what: 'Crew, roles, access and inductions — the office manages people on the Staff page', when: 'canRecord' },
      { href: '/training', name: 'Training matrix', what: 'Who holds what, what each role needs, what is expiring — this job, or the whole company', screen: 'training' },
      { href: '/training/classes', name: 'Training classes', short: 'Classes', what: 'The courses the company runs and sends people to, the classes coming up, who is booked, who came — and the ticket a class earns', screen: 'training' },
      { href: '/inbox', name: 'Messages for you', short: 'Messages', what: 'What the office has sent you', screen: 'inbox' },
      { href: '/my-details', name: 'My details', what: 'What the company holds about you — your contact details, who to call, your tickets — and how to ask for a change' },
    ],
  },
  {
    label: 'Documents', scope: 'site',
    items: [
      { href: '/procedures', name: 'Policies & procedures', what: 'The company documents, versioned — what is waiting on you to read and sign, and who has signed what', screen: 'procedures' },
      { href: '/documents', name: 'Job documents', what: 'Spec, scope, contract, drawings', screen: 'documents' },
      { href: '/ask', name: 'Ask a question', short: 'Ask', what: 'From your diary and the job documents', screen: 'ask' },
    ],
  },
  {
    label: 'Job setup', scope: 'site',
    items: [
      { href: '/mobilisation', name: 'Mobilisation', what: 'What this job needs before and as it starts — stamped from the company’s templates', screen: 'start_gate' },
      { href: '/settings', name: 'Settings', what: 'Hours, emails, crew and plant lists', screen: 'settings' },
      { href: '/settings/vocabulary', name: 'Words and names', what: 'Names and site terms', when: 'canRecord' },
    ],
  },
  // ---- Company: the office's record, the same on every job ------------------------------------
  {
    label: 'Reports', scope: 'company',
    items: [
      { href: '/reports/company', name: 'Weekly report — all jobs', short: 'All jobs weekly', what: 'Every job’s week side by side, the company’s totals, everyone’s hours for pay', screen: 'company_weekly' },
      { href: '/portfolio', name: 'All jobs', what: 'Every active site at once', when: 'multiJob' },
    ],
  },
  {
    // The company's registers: the editable ones on one page, and the measuring equipment's calibration.
    label: 'Registers', scope: 'company',
    items: [
      { href: '/registers', name: 'All registers', short: 'Registers', what: 'Plant and equipment, chemicals and safety data sheets, calibration — one page, edited in place', screen: 'registers' },
      { href: '/quality/equipment', name: 'Calibration register', short: 'Calibration', what: 'The company’s measuring equipment and when each is due', screen: 'quality' },
    ],
  },
  {
    // Everyone who works for the company or under it: their records, their hours, and a message to any of them.
    label: 'Staff & subcontractors', scope: 'company',
    items: [
      { href: '/staff', name: 'Staff', what: 'Everyone who works for the company — logins, titles, jobs, tickets, inductions, who to call', screen: 'staff' },
      { href: '/staff/approvals', name: 'Approvals', what: 'People who have signed up, and changes people have asked for to their own details — nothing counts until you approve it', screen: 'staff' },
      { href: '/inductions', name: 'Inductions', what: 'Who is inducted on each job and who is not — record one here', screen: 'inductions' },
      { href: '/timesheets', name: 'Timesheets', what: 'Everyone’s hours for the week, across every job, on one sheet', screen: 'timesheets' },
      { href: '/health', name: 'Health monitoring', short: 'Health', what: 'Confidential — blood lead, asbestos and Schedule 14 monitoring, for named record keepers only', screen: 'health' },
      { href: '/subcontractors', name: 'Subcontractors', what: 'Insurances, SWMS and licences, chased before they lapse', screen: 'subcontractors' },
      { href: '/messages', name: 'Send a message', short: 'Messages', what: 'Tell someone something — it goes to their phone and stays on the record', screen: 'messages' },
    ],
  },
  {
    label: 'Money', scope: 'company',
    items: [
      { href: '/rates', name: 'Rates', what: 'What we charge for labour, plant and materials — the company’s, and a job’s own where its contract differs', screen: 'rates' },
    ],
  },
  {
    // What every job starts from: the templates and the company's own forms.
    label: 'Standards', scope: 'company',
    items: [
      { href: '/templates', name: 'Templates', what: 'What every job starts with — mobilisation items, hold points, submittals, consumables, risks, folders — by module', screen: 'templates' },
      { href: '/forms/design', name: 'Form designer', short: 'Forms', what: 'Write and issue the company’s checklists: sections, questions, scores, what raises an action', screen: 'forms_design' },
    ],
  },
];

/**
 * The sections every role has. Drawn while the role is still unknown (the
 * drawer and rail learn it a moment after they open), so nobody sees a door
 * that closes on them; the pages refuse anything a role should not reach anyway.
 */
export const EVERY_ROLE: Screen[] = ['today', 'entries', 'weekly', 'prestart', 'prestart_sign', 'plant', 'toolbox', 'signin', 'swms', 'swms_sign', 'incidents', 'inspections', 'forms', 'permits', 'procedures', 'safety', 'orders', 'chemicals', 'obligations', 'emergency', 'construction', 'quality', 'qa', 'audits', 'asbestos', 'environment'];

export interface NavViewer { role: MemberRole | null; screens?: readonly string[] | null; finance?: boolean | null; canRecord: boolean; multiJob: boolean; features?: readonly string[] | null }

/**
 * The groups this viewer gets, each holding only the doors they get; empty
 * groups dropped. The site's headings first, then the company's — the same
 * split in the drawer, the rail and the home page's bar, because they all
 * draw this. `partsFor` splits the result the way a two-tab drawing wants it.
 */
export function navFor(viewer: NavViewer): NavGroup[] {
  return NAV_GROUPS
    // The Company part is the office's — admin and PM (README R111, R136); the site's doors follow the role table as ever.
    .filter((g) => g.scope !== 'company' || viewer.role === 'admin' || viewer.role === 'pm')
    .map((g) => ({ ...g, items: g.items.filter((it) => showNav(it, viewer)) }))
    .filter((g) => g.items.length > 0);
}

export function partsFor(groups: NavGroup[]): { site: NavGroup[]; company: NavGroup[] } {
  return { site: groups.filter((g) => g.scope === 'site'), company: groups.filter((g) => g.scope === 'company') };
}

/** Whether this viewer gets this door. A null role means "not known yet". */
export function showNav(item: NavItem, viewer: NavViewer): boolean {
  const member: Access | null = viewer.role ? { role: viewer.role, screens: viewer.screens ?? null, finance: viewer.finance ?? null } : null;
  // A door only some jobs have (README R190): not drawn until the job is known to have it.
  if (item.feature && !(viewer.features ?? []).includes(item.feature)) return false;
  // The crew pages live under Settings: an authoring role gets them, unless Settings is unticked for this person.
  if (item.when === 'canRecord') return viewer.canRecord && (member ? sees(member, 'settings') : true);
  // All jobs is the owner's screen: several jobs, and a role that reads the record on them.
  if (item.when === 'multiJob') return viewer.multiJob && (viewer.role === 'admin' || viewer.role === 'pm');
  if (!item.screen) return true;
  return member ? sees(member, item.screen) : EVERY_ROLE.includes(item.screen);
}

/** The viewer a membership implies, for a server page that already knows it. */
export function viewerFor(member: Access, activeJobs: number): NavViewer {
  return { role: member.role, screens: member.screens ?? null, finance: member.finance ?? null, canRecord: canAuthorEntries(member.role), multiJob: activeJobs > 1 };
}
