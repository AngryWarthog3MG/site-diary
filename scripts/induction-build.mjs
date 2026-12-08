// Builds the company induction deck (README R198) from docs/induction/deck.mjs:
//
//   node scripts/induction-build.mjs            # the PDF and the questions file, into docs/induction/
//   node scripts/induction-build.mjs --peek DIR # also a PNG of every slide into DIR, to look at
//
// The deck is the SOURCE; the PDF is what the office uploads on the Inductions page (each page becomes a slide)
// and the questions file is what "Load sections and questions" reads there. Slides are portrait, 3:4, because the
// induction is sat on a phone: the type is sized to read at a phone's width, and a slide that does not fit is
// shrunk a little and reported rather than clipped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { DECK } from '../docs/induction/deck.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs/induction');
const peekAt = process.argv.indexOf('--peek');
const peek = peekAt >= 0 ? process.argv[peekAt + 1] : null;

const b64 = (p) => fs.readFileSync(path.join(root, p)).toString('base64');
const font = (family, weight, file) =>
  `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${b64(`src/lib/pdf/fonts/${file}`)}) format('woff2');}`;
const frog = `data:image/png;base64,${b64('public/brand/frog.png')}`;

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
/** Plain text with **bold** — nothing else is markup. */
const t = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

const CSS = `
${font('Plex', 400, 'ibmplexsans-400.woff2')}
${font('PlexC', 600, 'ibmplexsanscondensed-600.woff2')}
@page { size: 1200px 1600px; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #fff; }
body { font-family: 'Plex', Arial, sans-serif; color: #14201e; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
b, h1, h2, .k { font-family: 'PlexC', Arial, sans-serif; font-weight: 600; }
.s { width: 1200px; height: 1600px; position: relative; overflow: hidden; background: #fbfbf8; page-break-after: always; break-after: page; display: flex; flex-direction: column; }
.s::before { content: ''; display: block; height: 18px; flex: none; background: linear-gradient(90deg, #0e4f52 0%, #0e4f52 62%, #c98a12 62%, #c98a12 66%, #d6e6e4 66%); }
.top { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 30px 64px 0; font-size: 28px; letter-spacing: .06em; text-transform: uppercase; color: #55625f; }
.top .k { color: #0e4f52; }
.brand { display: flex; align-items: center; gap: 14px; }
.brand img { height: 72px; background: #fff; border-radius: 12px; padding: 5px; }
.body { flex: 1 1 auto; min-height: 0; padding: 34px 64px 0; display: flex; flex-direction: column; gap: 30px; font-size: calc(46px * var(--fs, 1)); line-height: 1.28; overflow: hidden; }
h1 { font-size: calc(86px * min(var(--fs, 1), 1.12)); line-height: 1.04; color: #0a3a3c; letter-spacing: -.005em; }
.lead { font-size: 1em; color: #2b3a37; }
.foot { flex: none; display: flex; justify-content: space-between; padding: 20px 64px 30px; font-size: 24px; color: #7a8683; letter-spacing: .04em; }
ul.pts { list-style: none; display: flex; flex-direction: column; gap: .52em; }
ul.pts li { position: relative; padding-left: 1.05em; }
ul.pts li::before { content: ''; position: absolute; left: 0; top: .42em; width: .42em; height: .42em; background: #c98a12; border-radius: 3px; }
ol.steps { list-style: none; display: flex; flex-direction: column; gap: .5em; counter-reset: n; }
ol.steps li { counter-increment: n; position: relative; padding-left: 1.75em; min-height: 1.3em; }
ol.steps li::before { content: counter(n); position: absolute; left: 0; top: -.02em; width: 1.32em; height: 1.32em; border-radius: 50%; background: #0e4f52; color: #fff; font-family: 'PlexC'; font-weight: 600; display: flex; align-items: center; justify-content: center; font-size: .92em; }
.note { margin-top: auto; margin-bottom: 6px; background: #e6f0ef; border-left: 12px solid #0e4f52; border-radius: 10px; padding: .55em .7em; font-size: .92em; }
.note.warn { background: #fbefd9; border-color: #c98a12; }
.note.stop { background: #f9e3e0; border-color: #b3261e; }
.note .k { display: block; font-size: .7em; letter-spacing: .08em; text-transform: uppercase; color: #0e4f52; margin-bottom: .1em; }
.note.warn .k { color: #8a5a00; } .note.stop .k { color: #b3261e; }
.big { background: #0e4f52; color: #fff; border-radius: 18px; padding: .7em .75em; font-family: 'PlexC'; font-weight: 600; font-size: 1.5em; line-height: 1.12; }
.big small { display: block; font-family: 'Plex'; font-weight: 400; font-size: .52em; line-height: 1.3; margin-top: .5em; color: #d6e6e4; }
.cards { display: grid; grid-template-columns: 1fr; gap: .42em; }
.cards.two { grid-template-columns: 1fr 1fr; }
.card { background: #fff; border: 2px solid #d9dfdc; border-radius: 14px; padding: .42em .6em; border-left: 12px solid var(--c, #0e4f52); }
.card .k { display: block; color: var(--c, #0e4f52); font-size: 1.02em; line-height: 1.15; }
.card span { display: block; font-size: .84em; line-height: 1.25; color: #2b3a37; }
.dd { display: grid; gap: .5em; }
.dd > div { border-radius: 14px; padding: .5em .65em; }
.dd .do { background: #e3f1ea; border-left: 12px solid #2e6b4f; } .dd .dont { background: #f9e3e0; border-left: 12px solid #b3261e; }
.dd .k { display: block; font-size: .78em; letter-spacing: .08em; text-transform: uppercase; margin-bottom: .2em; }
.dd .do .k { color: #2e6b4f; } .dd .dont .k { color: #b3261e; }
.dd ul { list-style: none; display: grid; gap: .26em; font-size: .9em; }
.dd li { padding-left: 1.1em; position: relative; }
.dd .do li::before { content: '✓'; position: absolute; left: 0; color: #2e6b4f; font-weight: 700; }
.dd .dont li::before { content: '✕'; position: absolute; left: 0; color: #b3261e; font-weight: 700; }
.rule { display: grid; grid-template-columns: auto 1fr; gap: .55em; align-items: start; background: #fff; border: 2px solid #d9dfdc; border-radius: 16px; padding: .5em .6em; }
.rule .n { width: 1.7em; height: 1.7em; border-radius: 12px; background: #c98a12; color: #fff; font-family: 'PlexC'; font-weight: 600; font-size: 1.15em; display: flex; align-items: center; justify-content: center; }
.rule .k { display: block; font-size: 1.05em; color: #0a3a3c; line-height: 1.15; }
.rule span { display: block; font-size: .84em; line-height: 1.26; margin-top: .12em; }
.rules { display: grid; gap: .45em; }
/* The cover of a section. */
.s.cover { background: #0e4f52; color: #fff; }
.s.cover::before { background: linear-gradient(90deg, #c98a12 0%, #c98a12 66%, #0a3a3c 66%); }
.s.cover .top, .s.cover .foot { color: #a9c6c3; } .s.cover .top .k { color: #fff; }
.s.cover .num { font-family: 'PlexC'; font-weight: 600; font-size: 250px; line-height: .9; color: #e0a531; }
.s.cover .of { font-size: 34px; letter-spacing: .1em; text-transform: uppercase; color: #a9c6c3; }
.s.cover h1 { color: #fff; font-size: calc(112px * var(--fs, 1)); }
.s.cover .lead { color: #d6e6e4; }
.s.cover ul.pts li::before { background: #e0a531; }
.s.cover .note { background: #0a3a3c; border-color: #e0a531; color: #fff; } .s.cover .note .k { color: #e0a531; }
/* Drawn things. */
table.mx { border-collapse: separate; border-spacing: 6px; width: 100%; font-size: .68em; line-height: 1.1; table-layout: fixed; }
table.mx th, table.mx td { padding: .7em .1em; text-align: center; border-radius: 10px; }
table.mx th { background: #e9edea; font-family: 'PlexC', Arial, sans-serif; font-weight: 600; color: #14201e; font-size: .8em; }
table.mx td { color: #fff; font-family: 'PlexC', Arial, sans-serif; font-weight: 600; font-size: 1.15em; }
.key { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; font-family: 'PlexC', Arial, sans-serif; font-weight: 600; font-size: .62em; color: #fff; text-align: center; }
.key span { border-radius: 10px; padding: .4em .1em; }
.L { background: #2e7d4f; } .M { background: #c9a10f; } .H { background: #d2691e; } .E { background: #b3261e; }
.pyr { display: grid; gap: .22em; justify-items: center; }
.pyr div { color: #fff; border-radius: 10px; padding: .3em .5em; text-align: center; line-height: 1.12; }
.pyr .k { display: block; font-size: 1em; } .pyr span { font-size: .68em; display: block; }
.signs { display: grid; grid-template-columns: 1fr; gap: .42em; }
.sign { display: grid; grid-template-columns: 2.6em 1fr; gap: .6em; align-items: center; background: #fff; border: 2px solid #d9dfdc; border-radius: 14px; padding: .4em .55em; }
.sign .k { display: block; line-height: 1.1; } .sign span { font-size: .8em; line-height: 1.22; display: block; }
.ic { width: 2.6em; height: 2.6em; display: flex; align-items: center; justify-content: center; font-family: 'PlexC'; font-weight: 600; color: #fff; }
.tag { justify-self: center; width: 46%; border-radius: 16px; padding: .5em .5em .6em; text-align: center; font-family: 'PlexC'; font-weight: 600; line-height: 1.05; position: relative; margin-top: .2em; }
.tag::before { content: ''; display: block; width: .55em; height: .55em; border-radius: 50%; background: #fbfbf8; border: 4px solid #55625f; margin: 0 auto .35em; }
.tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: .4em; }
.tile { background: #0e4f52; color: #fff; border-radius: 16px; padding: .5em .3em; text-align: center; }
.tile .k { display: block; font-size: 1.75em; line-height: 1; } .tile small { display: block; font-size: .5em; letter-spacing: .06em; text-transform: uppercase; color: #d6e6e4; } .tile span { display: block; font-size: .68em; line-height: 1.2; margin-top: .3em; }
.flow { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: .3em; align-items: stretch; }
.flow div { background: #0e4f52; color: #fff; border-radius: 12px; padding: .45em .2em; text-align: center; font-family: 'PlexC'; font-weight: 600; font-size: .82em; line-height: 1.1; display: flex; align-items: center; justify-content: center; }
.cols { display: grid; grid-template-columns: 1fr; gap: .2em; font-size: .86em; line-height: 1.2; }
.cols div { padding-left: 1.7em; position: relative; }
.cols div i { position: absolute; left: 0; font-style: normal; font-family: 'PlexC'; font-weight: 600; color: #c98a12; }
`;

const pts = (items) => `<ul class="pts">${items.map((i) => `<li>${t(i)}</li>`).join('')}</ul>`;
const note = (n) => {
  if (!n) return '';
  const o = typeof n === 'string' ? { text: n } : n;
  return `<div class="note${o.tone ? ` ${o.tone}` : ''}">${o.label ? `<span class="k">${esc(o.label)}</span>` : ''}${t(o.text)}</div>`;
};

function inner(slide) {
  const lead = slide.lead ? `<p class="lead">${t(slide.lead)}</p>` : '';
  switch (slide.kind) {
    case 'points': return `${lead}${pts(slide.items)}${note(slide.note)}`;
    case 'steps': return `${lead}<ol class="steps">${slide.items.map((i) => `<li>${t(i)}</li>`).join('')}</ol>${note(slide.note)}`;
    case 'big': return `${lead}<div class="big">${t(slide.text)}${slide.sub ? `<small>${t(slide.sub)}</small>` : ''}</div>${slide.items ? pts(slide.items) : ''}${note(slide.note)}`;
    case 'cards': return `${lead}<div class="cards${slide.two ? ' two' : ''}">${slide.items.map(([k, v, c]) => `<div class="card"${c ? ` style="--c:${c}"` : ''}><span class="k">${t(k)}</span>${v ? `<span>${t(v)}</span>` : ''}</div>`).join('')}</div>${note(slide.note)}`;
    case 'dodont': return `${lead}<div class="dd"><div class="do"><span class="k">${esc(slide.doLabel ?? 'Do')}</span><ul>${slide.dos.map((i) => `<li>${t(i)}</li>`).join('')}</ul></div><div class="dont"><span class="k">${esc(slide.dontLabel ?? 'Don’t')}</span><ul>${slide.donts.map((i) => `<li>${t(i)}</li>`).join('')}</ul></div></div>${note(slide.note)}`;
    case 'rules': return `${lead}<div class="rules">${slide.items.map(([n, k, v]) => `<div class="rule"><span class="n">${n}</span><div><span class="k">${t(k)}</span><span>${t(v)}</span></div></div>`).join('')}</div>${note(slide.note)}`;
    case 'html': return `${lead}${slide.html}${slide.items ? pts(slide.items) : ''}${note(slide.note)}`;
    default: throw new Error(`Unknown slide kind: ${slide.kind}`);
  }
}

// Lay the deck out: a cover per section, then its slides.
const pages = [];
DECK.sections.forEach((sec, si) => {
  const count = sec.slides.length + 1;
  pages.push({ si, sec, n: 1, count, cover: true });
  sec.slides.forEach((slide, i) => pages.push({ si, sec, n: i + 2, count, slide }));
});

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${pages.map((p) => {
  const top = `<div class="top"><span><span class="k">${p.si + 1}</span> &nbsp;${esc(p.sec.title)}</span><span class="brand"><img src="${frog}" alt=""></span></div>`;
  const foot = `<div class="foot"><span>${esc(DECK.docNo)} · ${esc(DECK.title)}</span><span>${p.n} / ${p.count}</span></div>`;
  if (p.cover) {
    const q = p.sec.questions.length;
    return `<section class="s cover">${top}<div class="body"><div><div class="of">Section ${p.si + 1} of ${DECK.sections.length}</div><div class="num">${p.si + 1}</div></div><h1>${esc(p.sec.title)}</h1><p class="lead">${t(p.sec.about)}</p>${pts(p.sec.covers)}<div class="note"><span class="k">At the end</span>${q} question${q === 1 ? '' : 's'}. You need every answer right — you can go back and try again.</div></div>${foot}</section>`;
  }
  return `<section class="s">${top}<div class="body"><h1>${t(p.slide.h)}</h1>${inner(p.slide)}</div>${foot}</section>`;
}).join('')}</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  // A slide that runs over is shrunk a step at a time; anything shrunk hard is named, to be rewritten shorter.
  const shrunk = await page.evaluate((process_all) => {
    const report = [];
    document.querySelectorAll('.s').forEach((s, i) => {
      const body = s.querySelector('.body');
      let fs = 1;
      const over = () => body.scrollHeight > body.clientHeight + 1;
      const set = (v) => { fs = v; s.style.setProperty('--fs', String(v)); };
      if (over()) { while (over() && fs > 0.6) set(fs - 0.03); }
      else {
        // Room to spare: the type grows to use it — a slide is read on a phone, and bigger is easier.
        const max = s.classList.contains('cover') ? 1.15 : 1.45;
        while (!over() && fs < max) set(fs + 0.03);
        if (over()) set(fs - 0.03);
      }
      if (fs < 0.999 || process_all) report.push({ page: i + 1, fs: Math.round(fs * 100), over: over(), h: s.querySelector('h1')?.textContent ?? '' });
    });
    return report;
  }, process.argv.includes('--sizes'));
  fs.mkdirSync(out, { recursive: true });
  const pdfPath = path.join(out, `${DECK.file}.pdf`);
  await page.pdf({ path: pdfPath, width: '1200px', height: '1600px', printBackground: true, preferCSSPageSize: true });

  // The questions file: what the Inductions page reads to fill the sections in. The last slide of each section.
  let last = 0;
  const sections = DECK.sections.map((sec) => {
    last += sec.slides.length + 1;
    return {
      title: sec.title,
      last_page: last,
      questions: sec.questions.map((q) => ({ prompt: q.q, options: q.options, correct_index: q.right })),
    };
  });
  for (const s of sections) for (const q of s.questions) {
    if (!(q.correct_index >= 0 && q.correct_index < q.options.length)) throw new Error(`Bad right answer: ${q.prompt}`);
  }
  fs.writeFileSync(path.join(out, `${DECK.file}-questions.json`), `${JSON.stringify({ title: DECK.title, slides: pages.length, sections }, null, 2)}\n`);

  if (peek) {
    fs.mkdirSync(peek, { recursive: true });
    const els = await page.$$('.s');
    for (let i = 0; i < els.length; i++) await els[i].screenshot({ path: path.join(peek, `p-${String(i + 1).padStart(3, '0')}.png`) });
  }
  console.log(`${pages.length} slides, ${sections.length} sections, ${sections.reduce((n, s) => n + s.questions.length, 0)} questions → ${path.relative(root, pdfPath)} (${Math.round(fs.statSync(pdfPath).size / 1024)} KB)`);
  for (const r of shrunk) if (r.fs < 100 || process.argv.includes('--sizes')) console.log(`  ${r.over ? 'OVER ' : r.fs < 85 ? 'tight' : 'fit  '} p${r.page} at ${r.fs}% — ${r.h}`);
} finally {
  await browser.close();
}
