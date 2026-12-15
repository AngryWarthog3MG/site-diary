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
import { icon } from '../docs/induction/icons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs/induction');
const peekAt = process.argv.indexOf('--peek');
const peek = peekAt >= 0 ? process.argv[peekAt + 1] : null;

const b64 = (p) => fs.readFileSync(path.join(root, p)).toString('base64');
const font = (family, weight, file) =>
  `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${b64(`src/lib/pdf/fonts/${file}`)}) format('woff2');}`;
const frog = `data:image/png;base64,${b64('public/brand/frog.png')}`;
const wave = `data:image/jpeg;base64,${b64('public/brand/wave.jpg')}`;

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
/** Plain text with **bold** — nothing else is markup. */
const t = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

const CSS = `
${font('Plex', 400, 'ibmplexsans-400.woff2')}
${font('PlexC', 600, 'ibmplexsanscondensed-600.woff2')}
@page { size: 1200px 1600px; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
:root { --g: #1f5c33; --gd: #143d22; --gt: #e2f4e7; --am: #9a6a09; --amb: #e0a531; --amt: #f8f0dd; --rd: #b3261e; --rdd: #8f1d17; --rdt: #f9e3e0; --ink: #16211f; --soft: #33423e; --mut: #5a6763; --line: #d8e0da; --paper: #fdfdfc; }
html, body { background: #fff; }
body { font-family: 'Plex', Arial, sans-serif; color: var(--ink); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
b, h1, h2, .k { font-family: 'PlexC', Arial, sans-serif; font-weight: 600; }
/* A pictogram: the colour of the text around it, its accent in amber. */
.i { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; display: block; flex: none; }
.i .a { stroke: var(--ac, var(--am)); }
.chip { width: 1.9em; height: 1.9em; border-radius: .46em; background: var(--gt); color: var(--gd); display: flex; align-items: center; justify-content: center; flex: none; }
.chip .i { width: 64%; height: 64%; }

.s { width: 1200px; height: 1600px; position: relative; overflow: hidden; background: var(--paper); page-break-after: always; break-after: page; display: flex; flex-direction: column; }
.s::before { content: ''; display: block; height: 18px; flex: none; background: linear-gradient(90deg, var(--g) 0%, var(--g) 62%, var(--am) 62%, var(--am) 66%, var(--gt) 66%); }
.top { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 24px 64px 0; font-size: 27px; letter-spacing: .07em; text-transform: uppercase; color: var(--mut); }
.top .n { display: inline-flex; align-items: center; justify-content: center; min-width: 1.75em; height: 1.75em; padding: 0 .3em; border-radius: .5em; background: var(--g); color: #fff; font-family: 'PlexC'; font-weight: 600; margin-right: .6em; letter-spacing: 0; }
.top img { height: 70px; display: block; }
.body { flex: 1 1 auto; min-height: 0; padding: 26px 64px 0; display: flex; flex-direction: column; font-size: calc(46px * var(--fs, 1)); line-height: 1.28; overflow: hidden; }
.fit { display: flex; flex-direction: column; gap: .6em; }
.s.done .fit { flex: 1 1 auto; min-height: 0; }
.foot { flex: none; display: flex; justify-content: space-between; padding: 18px 64px 28px; font-size: 23px; color: #7f8b87; letter-spacing: .04em; }

/* The head of a slide: its title, and its pictogram — small beside the title, or large under it when there is room. */
.head { display: grid; grid-template-columns: 1fr auto; gap: 28px; align-items: center; }
.kick { display: block; font-family: 'PlexC'; font-weight: 600; font-size: 28px; letter-spacing: .1em; text-transform: uppercase; color: var(--am); margin-bottom: 8px; }
h1 { font-size: calc(84px * min(var(--fs, 1), 1.08)); line-height: 1.04; color: var(--gd); letter-spacing: -.005em; }
.badge { width: 164px; height: 164px; border-radius: 40px; background: var(--gt); color: var(--gd); display: flex; align-items: center; justify-content: center; }
.badge .i { width: 104px; height: 104px; }
.hero { display: none; }
.s.hasHero .badge { display: none; }
.s.hasHero .head { grid-template-columns: 1fr; }
.s.hasHero .hero { display: flex; flex: none; height: var(--hero); border-radius: 36px; background: var(--gd); color: #fff; --ac: var(--amb); align-items: center; justify-content: center; gap: 44px; position: relative; overflow: hidden; }
.hero::before, .hero::after { content: ''; position: absolute; border-radius: 50%; border: 54px solid rgba(255,255,255,.05); }
.hero::before { width: 560px; height: 560px; left: -190px; bottom: -300px; }
.hero::after { width: 420px; height: 420px; right: -150px; top: -230px; }
.disc { width: var(--disc); height: var(--disc); border-radius: 50%; background: rgba(255,255,255,.1); display: flex; align-items: center; justify-content: center; position: relative; z-index: 1; }
.disc .i { width: 60%; height: 60%; }
.s.warn .badge { background: var(--amt); color: #6b4a06; }
.s.stop .badge { background: var(--rdt); color: var(--rd); --ac: var(--rd); }
.s.warn .hero { background: #7a5208; --ac: #ffe2a3; }
.s.stop .hero { background: var(--rdd); --ac: #ffd0cb; }

.lead { font-size: 1em; color: var(--soft); }
ul.pts { list-style: none; display: flex; flex-direction: column; gap: .5em; }
ul.pts li { position: relative; padding-left: 1.05em; }
ul.pts li::before { content: ''; position: absolute; left: 0; top: .44em; width: .4em; height: .4em; background: var(--am); border-radius: .1em; }
ul.pts.ic { gap: .4em; }
ul.pts.ic li { padding-left: 0; display: grid; grid-template-columns: auto 1fr; gap: .55em; align-items: center; }
ul.pts.ic li::before { display: none; }
ol.steps { list-style: none; display: flex; flex-direction: column; gap: .5em; counter-reset: n; position: relative; }
ol.steps::before { content: ''; position: absolute; left: calc(.607em - 3px); top: .8em; bottom: .8em; width: 6px; background: var(--line); border-radius: 3px; }
ol.steps li { counter-increment: n; position: relative; padding-left: 1.8em; min-height: 1.3em; }
ol.steps li::before { content: counter(n); position: absolute; left: 0; top: -.02em; width: 1.32em; height: 1.32em; border-radius: 50%; background: var(--g); color: #fff; font-family: 'PlexC'; font-weight: 600; display: flex; align-items: center; justify-content: center; font-size: .92em; box-shadow: 0 0 0 6px var(--paper); }

.note { margin-top: auto; margin-bottom: 6px; display: grid; grid-template-columns: auto 1fr; gap: .5em; align-items: start; background: var(--gt); border-radius: .42em; padding: .5em .6em; font-size: .92em; }
.note .chip { width: 1.5em; height: 1.5em; border-radius: 50%; background: var(--g); color: #fff; --ac: #fff; }
.note .k { display: block; font-size: .68em; letter-spacing: .08em; text-transform: uppercase; color: var(--g); margin-bottom: .1em; }
.note.warn { background: var(--amt); } .note.warn .chip { background: var(--am); } .note.warn .k { color: #7a5208; }
.note.stop { background: var(--rdt); } .note.stop .chip { background: var(--rd); } .note.stop .k { color: var(--rd); }

.big { background: var(--gd); color: #fff; --ac: var(--amb); border-radius: .5em; padding: .62em .7em; display: grid; grid-template-columns: 1fr auto; gap: .5em; align-items: center; position: relative; overflow: hidden; }
.big .t { font-family: 'PlexC'; font-weight: 600; font-size: 1.5em; line-height: 1.1; }
.big small { display: block; font-family: 'Plex'; font-weight: 400; font-size: .52em; line-height: 1.3; margin-top: .5em; color: #cfe6d6; }
.big > .i { width: 2.7em; height: 2.7em; }
.s.hasHero .big { grid-template-columns: 1fr; } .s.hasHero .big > .i { display: none; }
.s.stop .big { background: var(--rdd); } .s.stop .big small { color: #ffd9d5; }

.cards { display: grid; grid-template-columns: 1fr; gap: .38em; }
.cards.two { grid-template-columns: 1fr 1fr; }
.card { background: #fff; border: 2px solid var(--line); border-left: .24em solid var(--c, var(--g)); border-radius: .36em; padding: .4em .55em; display: grid; grid-template-columns: auto 1fr; column-gap: .5em; align-items: center; }
.card.plain { grid-template-columns: 1fr; }
.card .chip { width: 1.9em; height: 1.9em; background: color-mix(in srgb, var(--c, var(--g)) 14%, #fff); color: var(--c, var(--gd)); --ac: var(--c, var(--am)); }
.card .k { display: block; color: var(--c, var(--gd)); font-size: 1.02em; line-height: 1.15; }
.card .d { display: block; font-size: .84em; line-height: 1.25; color: var(--soft); }

.tl { display: grid; grid-template-columns: 1fr 1fr; gap: .36em; }
.tl.c3 { grid-template-columns: repeat(3, 1fr); }
.tile { background: #fff; border: 2px solid var(--line); border-radius: .42em; padding: .5em .55em; display: grid; gap: .32em; align-content: start; }
.tile .chip { width: 2.3em; height: 2.3em; }
.tile .k { display: block; font-size: .92em; line-height: 1.14; color: var(--gd); }
.tile .d { display: block; margin-top: .14em; font-size: .74em; line-height: 1.24; color: var(--soft); }
.tl:not(.c3) .tile.wide { grid-column: 1 / -1; grid-template-columns: auto 1fr; align-items: center; column-gap: .55em; }

.dd { display: grid; gap: .42em; }
.dd > div { border-radius: .42em; padding: .5em .62em; }
.dd .do { background: var(--gt); } .dd .dont { background: var(--rdt); }
.dd .k { display: flex; align-items: center; gap: .45em; font-size: .8em; letter-spacing: .08em; text-transform: uppercase; margin-bottom: .34em; }
.dd .do .k { color: var(--g); } .dd .dont .k { color: var(--rd); }
.dd .k .chip { width: 1.55em; height: 1.55em; border-radius: 50%; color: #fff; }
.dd .do .chip { background: var(--g); } .dd .dont .chip { background: var(--rd); }
.dd .chip .i { stroke-width: 3; }
.dd ul { list-style: none; display: grid; gap: .28em; font-size: .9em; }
.dd li { padding-left: 1.3em; position: relative; }
.dd li .i { position: absolute; left: 0; top: .2em; width: .9em; height: .9em; stroke-width: 3.2; }
.dd .do li .i { color: var(--g); } .dd .dont li .i { color: var(--rd); }

.rules { display: grid; gap: .4em; }
.rule { display: grid; grid-template-columns: auto 1fr auto; gap: .55em; align-items: center; background: #fff; border: 2px solid var(--line); border-radius: .42em; padding: .45em .55em; }
.rule .n { width: 1.6em; height: 1.6em; border-radius: .4em; background: var(--am); color: #fff; font-family: 'PlexC'; font-weight: 600; font-size: 1.15em; display: flex; align-items: center; justify-content: center; align-self: start; }
.rule .k { display: block; font-size: 1.04em; color: var(--gd); line-height: 1.15; }
.rule .d { display: block; font-size: .82em; line-height: 1.26; margin-top: .12em; color: var(--soft); }
.rule .chip { width: 2em; height: 2em; align-self: start; }

/* The cover of a section: the company's own wave along the foot of it. */
.s.cover { background: #fff; }
.s.cover .wave { position: absolute; left: 0; right: 0; bottom: 0; height: 675px; background: url(${wave}) bottom / 100% auto no-repeat; }
.s.cover .top, .s.cover .body { position: relative; z-index: 1; }
.s.cover .body { padding-bottom: 330px; }
.s.cover .fit { gap: .55em; }
.s.cover .of { display: flex; align-items: center; gap: 22px; font-size: 30px; letter-spacing: .1em; text-transform: uppercase; color: var(--mut); }
.dots { display: flex; gap: 9px; align-items: center; }
.dots i { width: 16px; height: 16px; border-radius: 50%; background: var(--line); }
.dots i.on { background: var(--g); }
.dots i.now { width: 44px; border-radius: 8px; background: var(--am); }
.s.cover .hd { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 30px; }
.s.cover .num { font-family: 'PlexC'; font-weight: 600; font-size: 250px; line-height: .86; color: var(--g); }
.cbadge { width: 250px; height: 250px; border-radius: 62px; background: var(--gd); color: #fff; --ac: var(--amb); display: flex; align-items: center; justify-content: center; }
.cbadge .i { width: 152px; height: 152px; }
.s.cover h1 { font-size: calc(108px * var(--fs, 1)); }
.s.cover .in { list-style: none; display: grid; gap: .34em; max-width: 860px; }
.s.cover .in li { display: grid; grid-template-columns: auto 1fr; gap: .5em; align-items: center; }
.s.cover .in .chip { width: 1.25em; height: 1.25em; border-radius: 50%; background: var(--g); color: #fff; }
.s.cover .in .chip .i { stroke-width: 3; }
.end { align-self: flex-start; display: inline-grid; grid-template-columns: auto 1fr; gap: .5em; align-items: center; background: var(--gd); color: #fff; border-radius: 999px; padding: .32em .9em .32em .36em; font-size: .8em; max-width: 860px; }
.end .chip { width: 1.6em; height: 1.6em; border-radius: 50%; background: var(--amb); color: var(--gd); --ac: var(--gd); }

/* Drawn things. */
table.mx { border-collapse: separate; border-spacing: 6px; width: 100%; font-size: .68em; line-height: 1.1; table-layout: fixed; }
table.mx th, table.mx td { padding: .7em .1em; text-align: center; border-radius: 10px; }
table.mx th { background: #e9edea; font-family: 'PlexC', Arial, sans-serif; font-weight: 600; color: var(--ink); font-size: .8em; }
table.mx td { color: #fff; font-family: 'PlexC', Arial, sans-serif; font-weight: 600; font-size: 1.15em; }
.key { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; font-family: 'PlexC', Arial, sans-serif; font-weight: 600; font-size: .62em; color: #fff; text-align: center; }
.key span { border-radius: 10px; padding: .4em .1em; }
.L { background: #2e7d4f; } .M { background: #c9a10f; } .H { background: #d2691e; } .E { background: #b3261e; }
.pyr { display: grid; gap: .2em; justify-items: center; }
.pyr > div { color: #fff; border-radius: .3em; padding: .3em .55em; line-height: 1.12; display: grid; grid-template-columns: auto 1fr; gap: .5em; align-items: center; text-align: left; --ac: #fff; }
.pyr .i { width: 1.5em; height: 1.5em; }
.pyr .k { display: block; font-size: 1em; } .pyr .d { font-size: .68em; display: block; }
.flow { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: .12em; }
.flow > div { background: var(--g); color: #fff; --ac: var(--amb); padding: .55em .5em .55em .75em; font-family: 'PlexC'; font-weight: 600; font-size: .84em; line-height: 1.1; display: flex; flex-direction: column; gap: .3em; align-items: center; justify-content: center; text-align: center; clip-path: polygon(0 0, calc(100% - .55em) 0, 100% 50%, calc(100% - .55em) 100%, 0 100%, .55em 50%); }
.flow > div:first-child { clip-path: polygon(0 0, calc(100% - .55em) 0, 100% 50%, calc(100% - .55em) 100%, 0 100%); padding-left: .4em; border-radius: .3em 0 0 .3em; }
.flow .i { width: 1.7em; height: 1.7em; }
.cols { display: grid; grid-template-columns: 1fr; gap: .2em; font-size: .86em; line-height: 1.2; }
.cols div { padding-left: 1.7em; position: relative; }
.cols div i { position: absolute; left: 0; font-style: normal; font-family: 'PlexC'; font-weight: 600; color: var(--am); }
.signs { display: grid; grid-template-columns: 1fr; gap: .4em; }
.sign { display: grid; grid-template-columns: 2.9em 1fr; gap: .6em; align-items: center; background: #fff; border: 2px solid var(--line); border-radius: .42em; padding: .4em .55em; }
.sign .k { display: block; line-height: 1.1; color: var(--gd); } .sign .d { font-size: .8em; line-height: 1.22; display: block; color: var(--soft); }
.sg { width: 2.9em; height: 2.9em; display: flex; align-items: center; justify-content: center; position: relative; }
.sg .i { width: 62%; height: 62%; }
.sg svg.raw { width: 100%; height: 100%; display: block; }
.tag { justify-self: center; align-self: center; width: 48%; border-radius: 18px; padding: .5em .5em .6em; text-align: center; font-family: 'PlexC'; font-weight: 600; line-height: 1.05; position: relative; box-shadow: 0 10px 0 rgba(20,61,34,.12); }
.tag::before { content: ''; display: block; width: .6em; height: .6em; border-radius: 50%; background: var(--paper); border: 5px solid #55625f; margin: 0 auto .35em; }
.speeds { display: grid; grid-template-columns: repeat(3, 1fr); gap: .4em; }
.speed { display: grid; justify-items: center; align-content: start; gap: .28em; text-align: center; background: #fff; border: 2px solid var(--line); border-radius: .42em; padding: .5em .3em; }
.roundel { width: 3.1em; height: 3.1em; border-radius: 50%; background: #fff; border: .34em solid var(--rd); display: flex; align-items: center; justify-content: center; font-family: 'PlexC'; font-weight: 600; font-size: 1.3em; color: var(--ink); }
.speed .k { font-size: .86em; line-height: 1.1; color: var(--gd); } .speed .d { font-size: .68em; line-height: 1.2; color: var(--soft); }
.stats { display: grid; grid-template-columns: 1fr 1fr; gap: .4em; }
.stat { border-radius: .45em; padding: .55em .6em; color: #fff; background: var(--gd); --ac: var(--amb); display: grid; gap: .16em; align-content: start; }
.stat.am { background: #7a5208; --ac: #ffe2a3; } .stat.rd { background: var(--rdd); --ac: #ffd0cb; }
.stat .i { width: 1.7em; height: 1.7em; margin-bottom: .1em; }
.stat .k { font-size: 2.4em; line-height: .95; } .stat .u { font-size: .62em; letter-spacing: .08em; text-transform: uppercase; opacity: .85; }
.stat .d { font-size: .74em; line-height: 1.26; margin-top: .25em; }
.stat.row { grid-template-columns: auto 1fr; column-gap: .6em; align-items: center; }
.stat.row .k { font-size: 2em; }
.ttags { display: grid; grid-template-columns: repeat(4, 1fr); gap: .35em; }
.ttag { padding: 1.15em .2em .55em; text-align: center; color: #fff; position: relative; font-family: 'PlexC'; font-weight: 600; clip-path: polygon(24% 0, 76% 0, 100% 20%, 100% 100%, 0 100%, 0 20%); }
.ttag::before { content: ''; position: absolute; left: 50%; top: .35em; width: .5em; height: .5em; margin-left: -.25em; border-radius: 50%; background: var(--paper); }
.ttag .d { display: block; font-family: 'Plex'; font-weight: 400; font-size: .66em; }
.cans { display: grid; grid-template-columns: repeat(5, 1fr); gap: .3em; }
.cans > div { border-radius: .42em; background: var(--gt); color: var(--gd); display: grid; justify-items: center; gap: .1em; padding: .4em .1em .35em; font-family: 'PlexC'; font-weight: 600; font-size: .8em; position: relative; }
.cans .i { width: 2.5em; height: 2.5em; }
.cans > div.no { background: var(--rdt); color: var(--rd); --ac: var(--rd); }
.cans > div.no::after { content: ''; position: absolute; left: 14%; right: 14%; top: 43%; height: .2em; border-radius: .1em; background: var(--rd); transform: rotate(-38deg); }
.dist { display: grid; grid-template-columns: auto 1fr auto; gap: .4em; align-items: center; background: #fff; border: 2px solid var(--line); border-radius: .42em; padding: .45em .55em; }
.dist .chip { width: 2.3em; height: 2.3em; }
.dist .chip.no { background: var(--rdt); color: var(--rd); --ac: var(--rd); }
.dist .ln { text-align: center; font-family: 'PlexC'; font-weight: 600; color: var(--gd); line-height: 1.1; }
.dist .ln i { display: block; height: 6px; border-radius: 3px; background: var(--am); margin-top: .25em; position: relative; }
.dist .ln i::before, .dist .ln i::after { content: ''; position: absolute; top: -9px; width: 6px; height: 24px; border-radius: 3px; background: var(--am); }
.dist .ln i::before { left: 0; } .dist .ln i::after { right: 0; }
.dist .ln small { display: block; font-family: 'Plex'; font-weight: 400; font-size: .66em; color: var(--soft); margin-top: .35em; }
.sev { display: grid; gap: .16em; }
.sev > div { width: var(--w); background: var(--c); color: #fff; border-radius: .28em; padding: .26em .55em; font-family: 'PlexC'; font-weight: 600; font-size: .9em; line-height: 1.15; display: flex; justify-content: space-between; align-items: center; gap: .5em; }
.sev small { font-family: 'Plex'; font-weight: 400; font-size: .74em; opacity: .92; }
.pair { display: grid; grid-template-columns: 1fr 1fr; gap: .4em; }
.pane { border-radius: .42em; padding: .35em .4em .45em; display: grid; gap: .1em; justify-items: center; align-content: start; text-align: center; background: var(--gt); color: var(--gd); }
.pane.no { background: var(--rdt); color: var(--rd); }
.pane.am { background: var(--amt); color: #6b4a06; }
.pane svg.raw { width: 100%; height: auto; display: block; }
.pane .k { font-size: .9em; line-height: 1.12; display: flex; align-items: center; gap: .35em; }
.pane .k .chip { width: 1.3em; height: 1.3em; border-radius: 50%; background: currentColor; }
.pane .k .chip .i { color: #fff; stroke-width: 3.2; }
.pane .d { font-size: .7em; line-height: 1.22; color: var(--soft); }
.fig svg { width: 100%; height: auto; display: block; }
.bubble { background: var(--gd); color: #fff; border-radius: .5em; padding: .5em .65em; font-family: 'PlexC'; font-weight: 600; font-size: 1.2em; line-height: 1.12; position: relative; display: grid; grid-template-columns: auto 1fr; gap: .5em; align-items: center; --ac: var(--amb); }
.bubble .i { width: 1.9em; height: 1.9em; }
.bubble::after { content: ''; position: absolute; left: 1.4em; bottom: -.42em; width: .9em; height: .9em; background: var(--gd); transform: rotate(45deg); border-radius: .12em; }
.split { display: grid; grid-template-columns: 38% 1fr; gap: .5em; align-items: center; }
.split svg.raw { width: 100%; height: auto; display: block; }
`;

const chip = (name, cls = '') => `<span class="chip${cls ? ` ${cls}` : ''}">${icon(name)}</span>`;
/** A list of points: plain, or — when the items are [icon, text] — each with its pictogram. */
const pts = (items) => {
  if (!items?.length) return '';
  const drawn = Array.isArray(items[0]);
  return `<ul class="pts${drawn ? ' ic' : ''}">${items.map((i) => (drawn ? `<li>${chip(i[0])}<span>${t(i[1])}</span></li>` : `<li>${t(i)}</li>`)).join('')}</ul>`;
};
const NOTE_ICON = { warn: 'alert', stop: 'stop' };
const note = (n) => {
  if (!n) return '';
  const o = typeof n === 'string' ? { text: n } : n;
  return `<div class="note${o.tone ? ` ${o.tone}` : ''}">${chip(o.icon ?? NOTE_ICON[o.tone] ?? 'info')}<div>${o.label ? `<span class="k">${esc(o.label)}</span>` : ''}${t(o.text)}</div></div>`;
};

function main(slide) {
  switch (slide.kind) {
    case 'points': return pts(slide.items);
    case 'steps': return `<ol class="steps">${slide.items.map((i) => `<li>${t(i)}</li>`).join('')}</ol>`;
    case 'big': return `<div class="big"><div class="t">${t(slide.text)}${slide.sub ? `<small>${t(slide.sub)}</small>` : ''}</div>${slide.bigIcon ? icon(slide.bigIcon) : ''}</div>${slide.mid ?? ''}${pts(slide.items)}`;
    case 'cards': return `<div class="cards${slide.two ? ' two' : ''}">${slide.items.map(([k, v, c, ic]) => `<div class="card${ic ? '' : ' plain'}"${c ? ` style="--c:${c}"` : ''}>${ic ? chip(ic) : ''}<div><span class="k">${t(k)}</span>${v ? `<span class="d">${t(v)}</span>` : ''}</div></div>`).join('')}</div>`;
    case 'tiles': {
      const odd = !slide.three && slide.items.length % 2 === 1;
      return `<div class="tl${slide.three ? ' c3' : ''}">${slide.items.map(([ic, k, v], i) => `<div class="tile${odd && i === slide.items.length - 1 ? ' wide' : ''}">${chip(ic)}<div><span class="k">${t(k)}</span>${v ? `<span class="d">${t(v)}</span>` : ''}</div></div>`).join('')}</div>`;
    }
    case 'dodont': {
      const list = (items, mark) => `<ul>${items.map((i) => `<li>${icon(mark)}${t(i)}</li>`).join('')}</ul>`;
      return `<div class="dd"><div class="do"><span class="k">${chip('tick')}${esc(slide.doLabel ?? 'Do')}</span>${list(slide.dos, 'tick')}</div><div class="dont"><span class="k">${chip('cross')}${esc(slide.dontLabel ?? 'Don’t')}</span>${list(slide.donts, 'cross')}</div></div>`;
    }
    case 'rules': return `<div class="rules">${slide.items.map(([n, k, v, ic]) => `<div class="rule"><span class="n">${n}</span><div><span class="k">${t(k)}</span>${v ? `<span class="d">${t(v)}</span>` : ''}</div>${ic ? chip(ic) : '<span></span>'}</div>`).join('')}</div>`;
    case 'html': return `${slide.html}${pts(slide.items)}`;
    default: throw new Error(`Unknown slide kind: ${slide.kind}`);
  }
}

function inner(slide) {
  const lead = slide.lead ? `<p class="lead">${t(slide.lead)}</p>` : '';
  return `${lead}${slide.pre ?? ''}${main(slide)}${slide.post ?? ''}${note(slide.note)}`;
}

// Lay the deck out: a cover per section, then its slides.
const pages = [];
DECK.sections.forEach((sec, si) => {
  const count = sec.slides.length + 1;
  pages.push({ si, sec, n: 1, count, cover: true });
  sec.slides.forEach((slide, i) => pages.push({ si, sec, n: i + 2, count, slide }));
});

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${pages.map((p) => {
  const top = `<div class="top"><span><span class="n">${p.si + 1}</span>${esc(p.sec.title)}</span><img src="${frog}" alt=""></div>`;
  const foot = `<div class="foot"><span>${esc(DECK.docNo)} · ${esc(DECK.title)}</span><span>${p.n} / ${p.count}</span></div>`;
  if (p.cover) {
    const q = p.sec.questions.length;
    const dots = DECK.sections.map((_, i) => `<i class="${i < p.si ? 'on' : i === p.si ? 'now' : ''}"></i>`).join('');
    return `<section class="s cover"><div class="wave"></div>${top}<div class="body"><div class="fit">`
      + `<div class="of"><span>Section ${p.si + 1} of ${DECK.sections.length}</span><span class="dots">${dots}</span></div>`
      + `<div class="hd"><div class="num">${p.si + 1}</div><div class="cbadge">${icon(p.sec.icon)}</div></div>`
      + `<h1>${esc(p.sec.title)}</h1><p class="lead">${t(p.sec.about)}</p>`
      + `<ul class="in">${p.sec.covers.map((c) => `<li>${chip('tick')}<span>${t(c)}</span></li>`).join('')}</ul>`
      + `<div class="end">${chip('question')}<span>${q} question${q === 1 ? '' : 's'} at the end. You need every one right — you can go back and try again.</span></div>`
      + `</div></div></section>`;
  }
  const s = p.slide;
  if (!s.icon) throw new Error(`Slide "${s.h}" has no pictogram.`);
  const icons = [].concat(s.icon);
  const kick = s.kick ? `<span class="kick">${esc(s.kick)}</span>` : '';
  return `<section class="s${s.tone ? ` ${s.tone}` : ''}"${s.hero === false ? ' data-hero="off"' : ''} data-icons="${icons.length}">${top}<div class="body"><div class="fit">`
    + `<div class="head"><div>${kick}<h1>${t(s.h)}</h1></div><div class="badge">${icon(icons[0])}</div></div>`
    + `<div class="hero">${icons.map((n) => `<div class="disc">${icon(n)}</div>`).join('')}</div>`
    + `${inner(s)}</div></div>${foot}</section>`;
}).join('')}</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  // A slide that runs over is shrunk a step at a time; anything shrunk hard is named, to be rewritten shorter.
  // One with room to spare first grows its type a little, and then, if there is still room, its pictogram is
  // drawn large under the title instead of small beside it — so a short slide is a picture and a few words, not
  // a few words and a blank.
  const shrunk = await page.evaluate((process_all) => {
    const report = [];
    document.querySelectorAll('.s').forEach((s, i) => {
      const body = s.querySelector('.body'), fit = s.querySelector('.fit');
      const cover = s.classList.contains('cover');
      const cs = getComputedStyle(body);
      const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      let fs = 1;
      const room = () => body.clientHeight - pad - fit.offsetHeight;
      const set = (v) => { fs = v; s.style.setProperty('--fs', String(v)); };
      if (room() < 0) { while (room() < 0 && fs > 0.6) set(fs - 0.02); }
      else {
        const max = cover ? 1.12 : 1.22;
        while (room() >= 0 && fs < max) set(fs + 0.02);
        if (room() < 0) set(fs - 0.02);
      }
      if (!cover && s.dataset.hero !== 'off' && room() >= 290) {
        const n = Number(s.dataset.icons) || 1;
        const h = Math.min(room() - 30, 620);
        s.style.setProperty('--hero', `${h}px`);
        s.style.setProperty('--disc', `${Math.min(h * 0.76, (fit.clientWidth - 120 - (n - 1) * 44) / n)}px`);
        s.classList.add('hasHero');
        while (room() < 0 && fs > 0.6) set(fs - 0.02);
      }
      s.classList.add('done');
      const over = body.scrollHeight > body.clientHeight + 1 || room() < -1;
      if (fs < 0.999 || over || process_all) report.push({ page: i + 1, fs: Math.round(fs * 100), over, hero: s.classList.contains('hasHero'), h: s.querySelector('h1')?.textContent ?? '' });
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
  for (const r of shrunk) if (r.fs < 100 || r.over || process.argv.includes('--sizes')) console.log(`  ${r.over ? 'OVER ' : r.fs < 85 ? 'tight' : 'fit  '} p${r.page} at ${r.fs}% — ${r.h}`);
} finally {
  await browser.close();
}
