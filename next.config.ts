import type { NextConfig } from 'next';

const CHROMIUM = [
  './node_modules/playwright-core/**',
  './node_modules/@sparticuz/chromium/**',
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The setup board was "Start gate" for a day; Mitchell renamed it Mobilisation (README R92).
  // Bookmarks and the phone's history keep working; the query string travels with the redirect.
  // One address (README R119): once CANONICAL_HOST names it, every other host the deployment answers on —
  // kbsdailydiary.me, its www, the *.vercel.app names — sends the visitor there with the path intact.
  // Permanent, because the signed dockets already in people's hands say "verify at kbsdailydiary.me".
  // Unset, nothing redirects, so a build before the DNS switch is harmless.
  async redirects() {
    const canonical = process.env.CANONICAL_HOST?.trim();
    const toCanonical = canonical
      ? [{ source: '/:path*', has: [{ type: 'host' as const, value: `(?!${canonical.replace(/\./g, '\\.')}$).*` }], destination: `https://${canonical}/:path*`, permanent: true }]
      : [];
    return [
      ...toCanonical,
      { source: '/start-gate', destination: '/mobilisation', permanent: true },
      { source: '/start-gate/:path*', destination: '/mobilisation/:path*', permanent: true },
    ];
  },
  // The running build's identity, so an installed phone app can tell it is
  // behind. On Vercel this is the deployment id (set for CLI deploys as well
  // as git ones); locally a constant, so dev never reloads itself.
  env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_DEPLOYMENT_ID ?? 'dev' },
  // The record is written on site; never cache an authenticated response.
  poweredByHeader: false,
  // Playwright ships browser binaries and native bindings — bundling it breaks
  // the launcher's path resolution.
  // pdf.js likewise: bundled, its fake worker cannot find pdf.worker.mjs
  // beside itself. Left external, it loads from node_modules as shipped.
  serverExternalPackages: ['playwright', 'playwright-core', '@sparticuz/chromium', 'pdfjs-dist'],
  // Being external means Next does not follow the imports, so it never learns
  // that playwright-core reads browsers.json at runtime and the file is left
  // out of the deployment. The failure is a module-not-found for a JSON file,
  // hundreds of lines from anything that mentions PDFs.
  // Keyed by route glob rather than exact paths: the dynamic segment in the
  // PDF route was not matching as written ('/api/entries/[id]/pdf'), so the
  // files were traced into the ops function but not the one that renders
  // real dockets — which is why the probe passed while the button failed.
  // Only the functions that render a document carry Chromium (~80 MB with
  // Playwright), and only the document routes carry the PDF reader. Tracing
  // both into every API function put ~115 MB behind each of 36 routes on
  // every deployment, which is how a free team's 10 GB of Function Storage
  // filled up in a fortnight. A route missing from this list fails loudly
  // ("Chromium not found") — never silently — so add it here, not '/api/**'.
  outputFileTracingIncludes: {
    // Daily docket, client sheet, emailed PDF.
    '/api/entries/*/pdf': CHROMIUM,
    '/api/entries/*/client-sheet': CHROMIUM,
    '/api/entries/*/email': CHROMIUM,
    // Prestart and toolbox-talk PDFs.
    '/api/prestart/*/pdf': CHROMIUM,
    '/api/reports/weekly/prestarts': CHROMIUM,
    '/api/toolbox/*/pdf': CHROMIUM,
    '/api/plant/*/pdf': CHROMIUM,
    '/api/signin/pdf': CHROMIUM,
    '/api/timesheets/pdf': CHROMIUM,
    '/api/reports/company': CHROMIUM,
    '/api/swms/*/pdf': CHROMIUM,
    '/api/qa/record/*/pdf': CHROMIUM,
    '/api/incidents/*/pdf': CHROMIUM,
    '/api/inspections/*/pdf': CHROMIUM,
    '/api/forms/*/pdf': CHROMIUM,
    '/api/permits/*/pdf': CHROMIUM,
    '/api/gate/sign': CHROMIUM,
    '/api/training/pdf': CHROMIUM,
    // Training classes and the training report (README R188).
    '/api/training/classes/*/pdf': CHROMIUM,
    '/api/training/report/pdf': CHROMIUM,
    '/api/watering/pdf': CHROMIUM,
    // A variation's price sheet (README R194).
    '/api/variations/*/pdf': CHROMIUM,
    // The printed registers (README R117). The plant register is covered by '/api/plant/*/pdf' above.
    '/api/plant/register/pdf': CHROMIUM,
    // The asset register and its QR labels (README R186).
    '/api/assets/register/pdf': CHROMIUM,
    '/api/assets/labels': CHROMIUM,
    // The risk register (README R187).
    '/api/risks/pdf': CHROMIUM,
    '/api/chemicals/pdf': CHROMIUM,
    '/api/quality/equipment/pdf': CHROMIUM,
    '/api/safety/pdf': CHROMIUM,
    '/api/dayworks/pdf': CHROMIUM,
    // Weekly (both), monthly bundle, and the cron that generates them.
    '/api/reports/**': CHROMIUM,
    '/api/ops/check': CHROMIUM,
    // Job documents: typed PDFs are read with pdf.js.
    '/api/documents/**': ['./node_modules/pdfjs-dist/legacy/build/**'],
  },
};

export default nextConfig;
