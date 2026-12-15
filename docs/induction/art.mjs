// The drawn things of the induction deck (README R198): the diagrams a slide carries instead of a paragraph.
// Markup only — the classes are styled in `scripts/induction-build.mjs`, the pictograms come from `icons.mjs`.
// Every number and word in a drawing is the deck's: a drawing never says more than the slide it sits on.
import { icon } from './icons.mjs';

const chip = (name, cls = '') => `<span class="chip${cls ? ` ${cls}` : ''}">${icon(name)}</span>`;
const GREEN = '#1f5c33', DEEP = '#143d22', AMBER = '#9a6a09', RED = '#b3261e', BLUE = '#1f5fa8', YELLOW = '#f2c200', INK = '#16211f';

export const MATRIX = `<table class="mx">
<tr><th></th><th>Minimal</th><th>Minor</th><th>Moderate</th><th>Major</th><th>Catas-trophic</th></tr>
<tr><th>Almost certain</th><td class="H">H 11</td><td class="H">H 16</td><td class="E">E 20</td><td class="E">E 23</td><td class="E">E 25</td></tr>
<tr><th>Likely</th><td class="M">M 7</td><td class="H">H 12</td><td class="H">H 17</td><td class="E">E 21</td><td class="E">E 24</td></tr>
<tr><th>Possible</th><td class="L">L 4</td><td class="M">M 8</td><td class="H">H 13</td><td class="H">H 18</td><td class="E">E 22</td></tr>
<tr><th>Unlikely</th><td class="L">L 2</td><td class="L">L 5</td><td class="M">M 9</td><td class="H">H 14</td><td class="E">E 19</td></tr>
<tr><th>Rare</th><td class="L">L 1</td><td class="L">L 3</td><td class="M">M 6</td><td class="H">H 10</td><td class="H">H 15</td></tr>
</table>
<div class="key"><span class="L">L · Low</span><span class="M">M · Medium</span><span class="H">H · High</span><span class="E">E · Extreme</span></div>`;

const level = (bg, w, ic, k, d) => `<div style="background:${bg};width:${w}%">${icon(ic)}<div><span class="k">${k}</span><span class="d">${d}</span></div></div>`;
export const PYRAMID = `<div class="pyr">
${level('#1f5c33', 100, 'ban', '1 · Eliminate', 'Remove the hazard — change the way the work is done')}
${level('#2f7446', 94, 'cycle', '2 · Substitute', 'Swap it for a process or material that is less hazardous')}
${level('#3d6f62', 88, 'alone', '3 · Isolate', 'Separate the plant or process from people')}
${level('#4c6a7a', 82, 'gear', '4 · Engineering', 'Fit a physical control, such as guarding')}
${level('#9a6a09', 76, 'doc', '5 · Administrative', 'Procedures, job rotation, work instructions')}
${level('#b3261e', 70, 'hardhat', '6 · PPE', 'Hard hat, safety boots — the last line of defence')}
</div>`;

export const flow = (steps) => `<div class="flow">${steps.map(([ic, label]) => `<div>${ic ? icon(ic) : ''}<span>${label}</span></div>`).join('')}</div>`;

export const SYSTEM = `${flow([[null, 'Commit'], [null, 'Plan'], [null, 'Do'], [null, 'Check'], [null, 'Act']])}
<div class="cols">
<div><i>1</i>Leadership and commitment</div>
<div><i>2</i>Planning, objectives and targets</div>
<div><i>3</i>HSE information management</div>
<div><i>4</i>People management</div>
<div><i>5</i>Communication and consultation</div>
<div><i>6</i>Risk management</div>
<div><i>7</i>Incident management</div>
<div><i>8</i>Hazard management and control</div>
<div><i>9</i>Planning and design — management of change</div>
<div><i>10</i>Contractors and suppliers</div>
<div><i>11</i>Emergency management</div>
<div><i>12</i>Health and fitness for work</div>
<div><i>13</i>Environmental effects and management</div>
<div><i>14</i>Performance measurement and reporting</div>
<div><i>15</i>Audit, assessment and review</div>
</div>`;

// The four kinds of safety sign, drawn the way they hang on a fence.
const sign = (glyph, k, d) => `<div class="sign">${glyph}<div><span class="k">${k}</span><span class="d">${d}</span></div></div>`;
export const SIGNS = `<div class="signs">
${sign(`<div class="sg" style="background:${BLUE};border-radius:50%;color:#fff;--ac:#fff">${icon('hardhat')}</div>`, 'Mandatory — blue circle, white symbol', 'You MUST do this. Usually PPE that has to be worn at all times.')}
${sign(`<div class="sg"><svg class="raw" viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="#fff" stroke="${RED}" stroke-width="12"/><g transform="translate(26 26) scale(2)" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.500 14.500h14v4h-14zM13 14.500v4M19.500 14.500v4M19.500 11.500c0-2-3-1.500-3-4s2-2.500 2-4"/></g><path d="M21 21l58 58" stroke="${RED}" stroke-width="12" stroke-linecap="round"/></svg></div>`, 'Prohibition — red circle with a line through it', 'You must NOT do what is shown inside the circle.')}
${sign(`<div class="sg"><svg class="raw" viewBox="0 0 100 100"><path d="M50 10 94 88H6z" fill="${YELLOW}" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/><path d="M50 40v24M50 76v1" stroke="${INK}" stroke-width="9" stroke-linecap="round"/></svg></div>`, 'Caution / warning — yellow and black', 'A hazard is in the area. Ignoring it could injure you.')}
${sign(`<div class="sg" style="background:${GREEN};border-radius:.3em;color:#fff;--ac:#fff">${icon('firstaid')}</div>`, 'Emergency — white symbol on green', 'Where the exits, first aid and safety equipment are.')}
</div>`;

export const OOS_TAG = `<div class="tag" style="background:${YELLOW};color:${INK}"><div style="font-size:.7em">CAUTION</div><div style="font-size:1.3em">OUT OF SERVICE</div><div style="font-size:.6em;font-family:Plex;font-weight:400">Do not use or operate</div></div>`;
export const DANGER_TAG = `<div class="tag" style="background:repeating-linear-gradient(135deg,${RED} 0 26px,#fff 26px 52px);color:${INK}"><div style="background:#fff;border-radius:10px;padding:.3em .2em"><div style="font-size:.9em;color:${RED}">DANGER</div><div style="font-size:1.25em">DO NOT OPERATE</div><div style="font-size:.6em;font-family:Plex;font-weight:400">Personal danger tag</div></div></div>`;

const speed = (n, k, d) => `<div class="speed"><div class="roundel">${n}</div><span class="k">${k}</span><span class="d">${d}</span></div>`;
export const SPEEDS = `<div class="speeds">
${speed(110, 'Open highway', '110 km/h — the most')}
${speed(80, 'Gravel roads', '80 km/h — no faster')}
${speed(100, 'Towing a trailer', '100 km/h — the most')}
</div>`;

const stat = (cls, ic, k, u, d) => `<div class="stat${cls ? ` ${cls}` : ''}">${ic ? icon(ic) : ''}<span class="k">${k}</span><span class="u">${u}</span><span class="d">${d}</span></div>`;
export const THIRTY = `<div class="stats">
${stat('am', 'bolt', '30', 'seconds', 'Thunder within 30 seconds of the flash? Take cover — the storm is close enough to hurt you.')}
${stat('', 'clock', '30', 'minutes', 'Stay under cover for 30 minutes after the last lightning or thunder.')}
</div>`;

const ttag = (bg, fg, k, d) => `<div class="ttag" style="background:${bg};color:${fg}">${k}<span class="d">${d}</span></div>`;
export const TAG_COLOURS = `<div class="ttags">
${ttag(RED, '#fff', 'Red', 'Dec – Feb')}
${ttag('#2e6b4f', '#fff', 'Green', 'Mar – May')}
${ttag(BLUE, '#fff', 'Blue', 'Jun – Aug')}
${ttag(YELLOW, INK, 'Yellow', 'Sep – Nov')}
</div>`;

/** Four cans and no fifth: the alcohol rule, counted. */
export const CANS = `<div class="cans">
${[1, 2, 3, 4].map((n) => `<div>${icon('can')}${n}</div>`).join('')}<div class="no">${icon('can')}5</div>
</div>`;

/** Five metres between the building and the smoke. */
export const FIVE_M = `<div class="dist">${chip('home')}<div class="ln">Not within 5 metres<i></i><small>of an office, workshop, caravan, annexe, light vehicle or truck</small></div>${chip('smoke')}</div>`;

/** Heat stress, mildest to worst. */
export const HEAT = `<div class="sev">
<div style="--w:60%;--c:#b08d0b">Heat rash</div>
<div style="--w:70%;--c:#c27c12">Heat collapse</div>
<div style="--w:80%;--c:#cc6a1a">Heat cramps</div>
<div style="--w:90%;--c:#c4451c">Heat exhaustion</div>
<div style="--w:100%;--c:${RED}">Heat stroke<small>the worst — it can kill</small></div>
</div>`;

// ── Figures. One round stroke, like the pictograms, so they read as the same hand. ─────────────────────────
const stroke = (c, w = 13) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

/** How to lift: the knees bend, the back does not. */
export const LIFT = `<div class="pair">
<div class="pane"><svg class="raw" viewBox="0 0 300 250">
<path d="M20 232h260" ${stroke('#b9c7bd', 8)}/>
<rect x="168" y="150" width="74" height="62" rx="8" fill="#fff" ${stroke(AMBER, 10).replace('fill="none" ', '')}/>
<g ${stroke(DEEP)}><circle cx="122" cy="52" r="20"/><path d="M112 84L94 160M94 160l66 18M160 178l-34 50M126 228h34M110 96l66 62"/></g>
</svg><span class="k">${chip('tick')}Bend your knees</span><span class="d">Back upright, load close to your body, lift with your legs.</span></div>
<div class="pane no"><svg class="raw" viewBox="0 0 300 250">
<path d="M20 232h260" ${stroke('#e3bdb9', 8)}/>
<rect x="188" y="166" width="74" height="62" rx="8" fill="#fff" ${stroke(AMBER, 10).replace('fill="none" ', '')}/>
<g ${stroke(RED)}><circle cx="214" cy="92" r="20"/><path d="M96 110l88 -14M96 110l8 118M104 228h34M176 104l44 58"/></g>
</svg><span class="k">${chip('cross')}Not your waist</span><span class="d">Don’t bend at the waist. Don’t twist.</span></div>
</div>`;

/** Restraint keeps you off the edge; arrest catches you after it. */
export const FALLS = `<div class="pair">
<div class="pane"><svg class="raw" viewBox="0 0 300 220">
<path d="M14 130h176v80" ${stroke('#7d8f84', 12)}/><path d="M40 130V52" ${stroke('#7d8f84', 10)}/>
<path d="M40 58L138 86" ${stroke(AMBER, 7)}/>
<g ${stroke(DEEP, 11)}><circle cx="140" cy="52" r="15"/><path d="M140 72v34M140 106l-12 24M140 106l12 24M140 82l-16 14M140 82l16 14"/></g>
</svg><span class="k">${chip('tick')}Fall restraint</span><span class="d">Stops you **reaching the edge** at all — a fixed-length lanyard and harness, like a leash.</span></div>
<div class="pane am"><svg class="raw" viewBox="0 0 300 220">
<path d="M14 130h176v80" ${stroke('#7d8f84', 12)}/><path d="M40 130V52" ${stroke('#7d8f84', 10)}/>
<path d="M40 58L192 124L236 150" ${stroke(AMBER, 7)}/>
<g ${stroke('#6b4a06', 11)}><circle cx="238" cy="128" r="15"/><path d="M238 148v32M238 180l-10 26M238 180l10 26M238 156l-17 -10M238 156l17 -10"/></g>
</svg><span class="k">${chip('alert')}Fall arrest</span><span class="d">Stops a fall that has **already happened**, before you hit the level below.</span></div>
</div>`.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

/** What you may need, on the person who wears it. Labels are the slide's own lines, large enough for a phone. */
export const PPE = (() => {
  const OX = 268, OY = 16, K = 1.2;            // where the worker stands, and how big
  const LX = 584;                               // the labels' left edge
  const label = (y, k, d, px, py) => {
    const lines = [].concat(d ?? []);
    const X = OX + K * px, Y = OY + K * py;
    return `<path d="M${LX - 16} ${y - 14}L${X} ${Y}" stroke="${AMBER}" stroke-width="4" stroke-linecap="round" fill="none"/>`
      + `<circle cx="${X}" cy="${Y}" r="10" fill="${AMBER}" stroke="#fff" stroke-width="3"/>`
      + `<text x="${LX}" y="${y}" font-family="PlexC" font-weight="600" font-size="46" fill="${DEEP}">${k}</text>`
      + lines.map((ln, n) => `<text x="${LX}" y="${y + 38 * (n + 1)}" font-family="Plex" font-size="32" fill="#33423e">${ln}</text>`).join('');
  };
  return `<div class="fig"><svg viewBox="0 0 1080 1000">
<g transform="translate(${OX} ${OY}) scale(${K})">
<ellipse cx="0" cy="772" rx="170" ry="12" fill="rgba(20,61,34,.1)"/>
<path d="M-96 716h68v50h-98v-10q0-26 30-40z" fill="#3b2a1c"/><path d="M28 716h68q30 14 30 40v10h-98z" fill="#3b2a1c"/>
<path d="M-104 470h208l-6 250h-80l-18-170l-18 170h-80z" fill="#24364f"/>
<rect x="-100" y="640" width="80" height="18" fill="#dfe5e3"/><rect x="20" y="640" width="80" height="18" fill="#dfe5e3"/>
<path d="M-118 292L-172 470" stroke="${YELLOW}" stroke-width="54" stroke-linecap="round" fill="none"/>
<path d="M118 292L172 470" stroke="${YELLOW}" stroke-width="54" stroke-linecap="round" fill="none"/>
<circle cx="-178" cy="492" r="33" fill="#a8743a"/><circle cx="178" cy="492" r="33" fill="#a8743a"/>
<path d="M-96 262h192q34 0 40 34l-22 190h-228l-22-190q6-34 40-34z" fill="${YELLOW}"/>
<rect x="-124" y="352" width="248" height="20" fill="#dfe5e3"/><rect x="-116" y="420" width="232" height="20" fill="#dfe5e3"/>
<rect x="-18" y="236" width="36" height="34" fill="${DEEP}"/>
<circle cx="0" cy="190" r="56" fill="${DEEP}"/>
<rect x="-44" y="178" width="88" height="26" rx="13" fill="#fff"/><path d="M0 178v26" stroke="${DEEP}" stroke-width="6"/>
<rect x="-74" y="164" width="24" height="56" rx="12" fill="${AMBER}"/><rect x="50" y="164" width="24" height="56" rx="12" fill="${AMBER}"/>
<path d="M-70 148a70 70 0 0 1 140 0z" fill="#fff" stroke="${DEEP}" stroke-width="8" stroke-linejoin="round"/>
<rect x="-88" y="142" width="176" height="20" rx="10" fill="#fff" stroke="${DEEP}" stroke-width="8"/>
<path d="M0 82v58" stroke="${AMBER}" stroke-width="10" stroke-linecap="round"/>
</g>
${label(120, 'Hard hat', null, 36, 104)}
${label(206, 'Sun protection', ['Wide-brim hat and 30+ sunscreen'], 86, 152)}
${label(326, 'Eye protection', ['Safety glasses to', 'Australian Standards'], 24, 191)}
${label(486, 'Hearing protection', null, 62, 204)}
${label(580, 'Long sleeves', ['Hi-vis shirt'], 150, 380)}
${label(700, 'Gloves', ['For any manual handling'], 190, 492)}
${label(816, 'Long pants', null, 70, 596)}
${label(900, 'Safety boots', ['Lace-up, steel cap, to', 'Australian Standards'], 104, 742)}
</svg></div>`;
})();

/** Fire needs all three sides. */
export const FIRE = `<svg class="raw" viewBox="-30 0 460 350">
<path d="M200 22 378 326H22z" fill="#fbe9c8" stroke="${RED}" stroke-width="16" stroke-linejoin="round"/>
<g transform="translate(140 130) scale(5)" fill="none" stroke="${RED}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.800c.5 3.500 5.500 5.500 5.500 11a5.500 5.500 0 0 1-11 0c0-2 .8-3.200 1.800-4.300.4 1.400 1 2 1.900 2.300C9.600 8.500 10.500 5 12 2.800z"/></g>
<text x="200" y="312" text-anchor="middle" font-family="PlexC" font-weight="600" font-size="34" fill="${INK}">OXYGEN</text>
<text transform="translate(74 186) rotate(-59.700)" text-anchor="middle" font-family="PlexC" font-weight="600" font-size="34" fill="${INK}">HEAT</text>
<text transform="translate(326 186) rotate(59.700)" text-anchor="middle" font-family="PlexC" font-weight="600" font-size="34" fill="${INK}">FUEL</text>
</svg>`;

const rule = (n, k) => `<div class="rule"><span class="n">${n}</span><div><span class="k">${k}</span></div><span></span></div>`;
export const PASS = `<div class="rules">
${rule('P', 'Pull the pin')}
${rule('A', 'Aim the nozzle at the base of the fire')}
${rule('S', 'Squeeze the handle')}
${rule('S', 'Sweep from side to side')}
</div>`;

export const CALL = `<div class="bubble">${icon('call')}<span>“Emergency, emergency, emergency”</span></div>`;
