import { HOME_ITEM, navFor, showNav, type NavItem, type NavViewer } from '../nav.ts';

/**
 * The pages Search can find (README R204). Pure, node-tested. The doors come from `nav.ts` and nowhere else; this adds
 * what the menu does not draw — the pages behind a page, the tabs inside one — and the words people use for each.
 * Everything here is filtered by the same question the menu asks, so nothing is offered that will not open.
 */
export interface FoundPage { href: string; title: string; what: string; under: string; find: string }

/** A page or a tab the menu has no door for. `office`: admin and PM only. */
export interface InnerPage extends NavItem { under: string; office?: boolean }

export const INNER_PAGES: InnerPage[] = [
  { href: '/environment#rain', name: 'After-rain checks', under: 'Environment', what: 'Days of heavy rain still waiting on a check', screen: 'environment' },
  { href: '/environment#aspects', name: 'What we could harm', under: 'Environment', what: 'Aspects and impacts, and which are significant', screen: 'environment' },
  { href: '/environment#legal', name: 'Environmental rules that apply', under: 'Environment', what: 'The legal register', screen: 'environment' },
  { href: '/environment#evaluations', name: 'Are we complying', under: 'Environment', what: 'Evaluations of compliance', screen: 'environment' },
  { href: '/environment#monitoring', name: 'Dust, noise and water readings', under: 'Environment', what: 'Monitoring against the limits', screen: 'environment' },
  { href: '/construction#digs', name: 'Excavations', under: 'WHS plan & excavations', what: 'Services located and trench controls for each dig', screen: 'construction' },
  { href: '/construction#cards', name: 'White cards', under: 'WHS plan & excavations', what: 'Who on the crew has one recorded', screen: 'construction' },
  { href: '/claims#time', name: 'Time lost', under: 'Claims summary', what: 'Delays and standdown', screen: 'claims' },
  { href: '/dayworks#approval', name: 'Client approval of dayworks', under: 'Dayworks schedule', what: 'What the head contractor has signed for', screen: 'claims' },
  { href: '/safety#injuries', name: 'Injuries and rates', under: 'Safety dashboard', what: 'The last twelve months', screen: 'safety' },
  { href: '/safety#paperwork', name: 'Safety paperwork to chase', under: 'Safety dashboard', what: 'Expired tickets, insurances, sheets and sign-ons', screen: 'safety' },
  { href: '/timesheets#gate', name: 'Hours at the gate', under: 'Timesheets', what: 'In and out times for the week', screen: 'timesheets', office: true },
  { href: '/timesheets#add', name: 'Add time', under: 'Timesheets', what: 'A day with no diary: office, yard, training', screen: 'timesheets', office: true },
  { href: '/timesheets#names', name: 'Same person, two names', under: 'Timesheets', what: 'Put one person’s two names together', screen: 'timesheets', office: true },
  { href: '/inductions#site', name: 'Site inductions', under: 'Inductions', what: 'Who is inducted on each job', screen: 'inductions', office: true },
  { href: '/registers?r=plant', name: 'Machines register', under: 'All registers', what: 'The company’s excavators, trucks and trailers', screen: 'registers', office: true },
  { href: '/registers?r=chemicals', name: 'Chemicals register', under: 'All registers', what: 'Every product and its safety data sheet', screen: 'registers', office: true },
  { href: '/training/requirements', name: 'What each role must hold', under: 'Training matrix', what: 'The tickets a role needs', screen: 'training' },
  { href: '/training/courses', name: 'Courses', under: 'Training classes', what: 'What the company teaches or sends people to', screen: 'training' },
  { href: '/training/report', name: 'Training report', under: 'Training classes', what: 'Who was trained, the hours and the result', screen: 'training' },
  { href: '/forms/calendar', name: 'Forms calendar', under: 'Forms & checklists', what: 'What is due, and how often', screen: 'forms' },
  { href: '/forms/non-compliance', name: 'Non-compliance register', under: 'Forms & checklists', what: 'Everything that failed on a form', screen: 'forms' },
  { href: '/incidents/new', name: 'Report a hazard or incident', under: 'Hazards & incidents', what: 'Takes a minute, with photos', screen: 'incidents' },
  { href: '/inspections/templates', name: 'Inspection checklists', under: 'Inspections', what: 'The company’s lists, one item a line', screen: 'inspections' },
  { href: '/procedures/compliance', name: 'Who has signed what', under: 'Policies & procedures', what: 'Sign-offs outstanding, by document and person', screen: 'procedures', office: true },
  { href: '/signin/gate', name: 'Gate QR code and sign', under: 'Site sign-in', what: 'Print the sign visitors scan', screen: 'settings' },
  { href: '/security', name: 'Two-factor sign-in', under: 'Settings', what: 'The six-digit code that opens the money' },
];

/** The words people use for a page that are not in its name or its line. Only words, never a promise of what is there. */
const WORDS: Record<string, string> = {
  '/signin': 'gate roll call attendance on site visitor sign out',
  '/prestart': 'pre-start morning toolbox briefing',
  '/entries': 'docket diaries signed pdf record today',
  '/entries/photos': 'pictures images photographs gallery',
  '/reports/weekly': 'reports week pdf',
  '/plant': 'machines machinery excavator truck equipment pre-start checks defects',
  '/assets': 'tools gear fire extinguisher first aid tag test harness sling',
  '/orders': 'buy purchase materials consumables diesel fuel broken repair',
  '/deliveries': 'delivery calendar booked arriving',
  '/incidents': 'near miss accident injury report hazard',
  '/toolbox': 'tool box talk meeting',
  '/inspections': 'site walk audit checklist',
  '/forms': 'form checklist fatigue observation hire',
  '/emergency': 'muster hospital 000 evacuation drill first aid',
  '/chemicals': 'msds sds safety data sheet hazardous product',
  '/environment': 'iso 14001 dust noise sediment rain',
  '/safety': 'statistics stats ltifr mti whs ohs',
  '/swms': 'safe work method statement jsa jha',
  '/permits': 'permit hot work confined space heights',
  '/construction': 'whs management plan trench dial before you dig byda services',
  '/qa': 'itp itr inspection test plan concrete pour lot record quality qa',
  '/quality': 'non-conformance ncr lot hold point',
  '/actions': 'to do task corrective',
  '/due': 'overdue reminder calendar schedule expiry',
  '/risks': 'risk assessment matrix',
  '/programme': 'schedule gantt lookahead look-ahead',
  '/claims': 'eot extension of time delay standdown',
  '/dayworks': 'day works t&m time and materials docket',
  '/variations': 'variation vr price quote',
  '/notices': 'letter head contractor instruction notice',
  '/settings/members': 'add person access crew login role',
  '/training': 'tickets licence high risk voc competency',
  '/documents': 'files upload drawings specification scope contract pdf',
  '/procedures': 'policy policies procedure sign read',
  '/ask': 'question chat ai assistant',
  '/mobilisation': 'start up setup closeout job start',
  '/settings/vocabulary': 'spelling vocabulary nickname',
  '/settings': 'project job email hours weather station',
  '/my-details': 'phone address emergency contact medical licence',
  '/inbox': 'message notification',
  '/staff': 'people employee password phone contact add person',
  '/staff/approvals': 'sign up new starter request',
  '/inductions': 'induction onboarding new starter',
  '/timesheets': 'pay payroll hours wages time sheet',
  '/subcontractors': 'subbie insurance public liability workers comp',
  '/quality/equipment': 'laser level gauge certificate',
  '/rates': 'price cost charge money labour rate',
};

const office = (v: NavViewer) => v.role === 'admin' || v.role === 'pm';

export function pagesFor(viewer: NavViewer): FoundPage[] {
  const doors = navFor(viewer).flatMap((g) => g.items.map((it) => ({ href: it.href, title: it.name, what: it.what, under: g.label, find: [it.short, WORDS[it.href]].filter(Boolean).join(' ') })));
  const inner = INNER_PAGES.filter((p) => (!p.office || office(viewer)) && showNav(p, viewer))
    .map((p) => ({ href: p.href, title: p.name, what: p.what, under: p.under, find: '' }));
  return [{ href: HOME_ITEM.href, title: HOME_ITEM.name, what: HOME_ITEM.what, under: 'Home', find: 'today start' }, ...doors, ...inner];
}

/** The best first: the name starts with what was typed, then the name holds it, then the words around it do. */
export function findPages(pages: readonly FoundPage[], words: readonly string[], max = 8): FoundPage[] {
  if (words.length === 0) return [];
  const scored = pages.flatMap((p, i) => {
    const title = p.title.toLowerCase();
    const all = `${title} ${p.find} ${p.what} ${p.under}`.toLowerCase();
    if (!words.every((w) => all.includes(w))) return [];
    const starts = title.split(/[^\p{L}\p{N}]+/u);
    const score = words.reduce((n, w) => n + (title.startsWith(w) ? 5 : starts.some((t) => t.startsWith(w)) ? 4 : title.includes(w) ? 3 : p.find.toLowerCase().includes(w) ? 2 : 0), 0);
    return [{ p, i, score }];
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).map((s) => s.p);
}

/** A page's address on this job: the job goes before a tab's `#`, and joins whatever the address already asks. */
export function pageHref(href: string, jobId: string | null | undefined): string {
  if (!jobId || href === '/portfolio' || href === '/security') return href;
  const [path, hash] = href.split('#');
  return `${path}${path.includes('?') ? '&' : '?'}project=${jobId}${hash ? `#${hash}` : ''}`;
}
