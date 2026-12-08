// The Kooboolong HSE induction, as it is sat in Kooboolong IMS (README R198).
//
// Rewritten from KBS-HSE-TRN-IND-001 (the PowerPoint): the same rules and the same numbers, in plain words, one
// idea to a slide, sized for a phone. Everything that pointed at STEMS or Comply One now points at Kooboolong IMS,
// and only at things the app really does. Build it with `node scripts/induction-build.mjs`.
//
// A change to a RULE or a NUMBER here is a change to company policy — it is Mitchell's to make, not an edit.

const P = (h, items, x = {}) => ({ kind: 'points', h, items, ...x });
const ST = (h, items, x = {}) => ({ kind: 'steps', h, items, ...x });
const BIG = (h, text, x = {}) => ({ kind: 'big', h, text, ...x });
const C = (h, items, x = {}) => ({ kind: 'cards', h, items, ...x });
const DD = (h, dos, donts, x = {}) => ({ kind: 'dodont', h, dos, donts, ...x });
const R = (h, items, x = {}) => ({ kind: 'rules', h, items, ...x });
const H = (h, html, x = {}) => ({ kind: 'html', h, html, ...x });
const Q = (q, options, right) => ({ q, options, right });
const TF = (q, answer) => ({ q: `True or false: ${q}`, options: ['True', 'False'], right: answer ? 0 : 1 });

const TEAL = '#0e4f52', AMBER = '#c98a12', RED = '#b3261e', GREEN = '#2e6b4f', BLUE = '#1f5fa8';

const MATRIX = `<table class="mx">
<tr><th></th><th>Minimal</th><th>Minor</th><th>Moderate</th><th>Major</th><th>Catas-trophic</th></tr>
<tr><th>Almost certain</th><td class="H">H 11</td><td class="H">H 16</td><td class="E">E 20</td><td class="E">E 23</td><td class="E">E 25</td></tr>
<tr><th>Likely</th><td class="M">M 7</td><td class="H">H 12</td><td class="H">H 17</td><td class="E">E 21</td><td class="E">E 24</td></tr>
<tr><th>Possible</th><td class="L">L 4</td><td class="M">M 8</td><td class="H">H 13</td><td class="H">H 18</td><td class="E">E 22</td></tr>
<tr><th>Unlikely</th><td class="L">L 2</td><td class="L">L 5</td><td class="M">M 9</td><td class="H">H 14</td><td class="E">E 19</td></tr>
<tr><th>Rare</th><td class="L">L 1</td><td class="L">L 3</td><td class="M">M 6</td><td class="H">H 10</td><td class="H">H 15</td></tr>
</table>
<div class="key"><span class="L">L · Low</span><span class="M">M · Medium</span><span class="H">H · High</span><span class="E">E · Extreme</span></div>`;

const PYRAMID = `<div class="pyr">
<div style="background:#2e6b4f;width:100%"><span class="k">1 · Eliminate</span><span>Remove the hazard — change the way the work is done</span></div>
<div style="background:#3f7d5c;width:92%"><span class="k">2 · Substitute</span><span>Swap it for a process or material that is less hazardous</span></div>
<div style="background:#0e4f52;width:84%"><span class="k">3 · Isolate</span><span>Separate the plant or process from people</span></div>
<div style="background:#1f6a6e;width:76%"><span class="k">4 · Engineering</span><span>Fit a physical control, such as guarding</span></div>
<div style="background:#c98a12;width:68%"><span class="k">5 · Administrative</span><span>Procedures, job rotation, work instructions</span></div>
<div style="background:#b3261e;width:60%"><span class="k">6 · PPE</span><span>Hard hat, safety boots — the last line of defence</span></div>
</div>`;

const SYSTEM = `<div class="flow"><div>Commit</div><div>Plan</div><div>Do</div><div>Check</div><div>Act</div></div>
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

const SIGNS = `<div class="signs">
<div class="sign"><div class="ic" style="background:${BLUE};border-radius:50%">!</div><div><span class="k">Mandatory — blue circle, white symbol</span><span>You MUST do this. Usually PPE that has to be worn at all times.</span></div></div>
<div class="sign"><div class="ic" style="background:#fff;border:.32em solid ${RED};border-radius:50%;color:${RED}">⟋</div><div><span class="k">Prohibition — red circle with a line through it</span><span>You must NOT do what is shown inside the circle.</span></div></div>
<div class="sign"><div class="ic" style="background:#f2c200;color:#14201e;border-radius:8px">!</div><div><span class="k">Caution / warning — yellow and black</span><span>A hazard is in the area. Ignoring it could injure you.</span></div></div>
<div class="sign"><div class="ic" style="background:${GREEN};border-radius:8px">+</div><div><span class="k">Emergency — white symbol on green</span><span>Where the exits, first aid and safety equipment are.</span></div></div>
</div>`;

const OOS_TAG = `<div class="tag" style="background:#f2c200;color:#14201e"><div style="font-size:.7em">CAUTION</div><div style="font-size:1.3em">OUT OF SERVICE</div><div style="font-size:.6em;font-family:Plex;font-weight:400">Do not use or operate</div></div>`;
const DANGER_TAG = `<div class="tag" style="background:repeating-linear-gradient(135deg,#b3261e 0 26px,#fff 26px 52px);color:#14201e"><div style="background:#fff;border-radius:10px;padding:.3em .2em"><div style="font-size:.9em;color:#b3261e">DANGER</div><div style="font-size:1.25em">DO NOT OPERATE</div><div style="font-size:.6em;font-family:Plex;font-weight:400">Personal danger tag</div></div></div>`;

const SPEEDS = `<div class="tiles">
<div class="tile"><span class="k">110</span><small>km/h</small><span>Open highway — the most</span></div>
<div class="tile" style="background:${AMBER}"><span class="k">80</span><small>km/h</small><span>Gravel roads — no faster</span></div>
<div class="tile"><span class="k">100</span><small>km/h</small><span>Towing a trailer — the most</span></div>
</div>`;

const PASS = `<div class="rules">
<div class="rule"><span class="n">P</span><div><span class="k">Pull the pin</span></div></div>
<div class="rule"><span class="n">A</span><div><span class="k">Aim the nozzle at the base of the fire</span></div></div>
<div class="rule"><span class="n">S</span><div><span class="k">Squeeze the handle</span></div></div>
<div class="rule"><span class="n">S</span><div><span class="k">Sweep from side to side</span></div></div>
</div>`;

const THIRTY = `<div class="tiles" style="grid-template-columns:1fr 1fr">
<div class="tile" style="background:${AMBER}"><span class="k">30</span><small>seconds</small><span>Thunder within 30 seconds of the flash? Take cover — the storm is close enough to hurt you.</span></div>
<div class="tile"><span class="k">30</span><small>minutes</small><span>Stay under cover for 30 minutes after the last lightning or thunder.</span></div>
</div>`;

const TAG_COLOURS = `<div class="tiles" style="grid-template-columns:repeat(4,1fr)">
<div class="tile" style="background:${RED}"><span class="k" style="font-size:1em">Red</span><span>Dec – Feb</span></div>
<div class="tile" style="background:${GREEN}"><span class="k" style="font-size:1em">Green</span><span>Mar – May</span></div>
<div class="tile" style="background:${BLUE}"><span class="k" style="font-size:1em">Blue</span><span>Jun – Aug</span></div>
<div class="tile" style="background:#f2c200;color:#14201e"><span class="k" style="font-size:1em">Yellow</span><span>Sep – Nov</span></div>
</div>`;

export const DECK = {
  docNo: 'KBS-HSE-TRN-IND-001',
  title: 'HSE Induction',
  file: 'KBS-HSE-TRN-IND-001-HSE-Induction',
  sections: [
    {
      title: 'Welcome to Kooboolong',
      about: 'Who we are, what we stand for, and how this induction works.',
      covers: ['How to get through this induction', 'The Kooboolong story', 'Our commitment to health, safety and the environment'],
      slides: [
        ST('How this induction works', [
          'Read each slide, then tap **Next**.',
          'Each section ends with a few questions — true or false, or pick one answer.',
          'You need **every answer right** to pass a section.',
          'Got one wrong? Go back over the section and try again.',
          'At the end, type your name to sign off.',
        ], { note: { label: 'Not sure about something?', text: 'Ask your supervisor before you start work. There are no silly questions in safety.' } }),
        P('The Kooboolong story', [
          'A **Western Australian Indigenous** business, Supply Nation registered, created by **Matthew Hickey**.',
          'An honest, hard-working, high-quality civil construction contractor.',
          'We are relationship-based: strong working partnerships build the trust to get the job done right.',
          'Every project gets personal attention, from planning through to completion.',
        ], { note: { label: 'Why we are here', text: 'To create opportunities for local Indigenous people, through training and mentoring, on important infrastructure projects in Western Australia.' } }),
        C('Our vision and mission', [
          ['Our vision', 'To become one of Western Australia’s most reputable contractors, while keeping the values the company was founded on.'],
          ['Our mission', 'To strive for excellence and give the best value in our services — delivering every client’s project in the most productive and effective way.', AMBER],
        ]),
        P('Our people are our strength', [
          'From top to bottom, everyone shares the responsibility for finishing the job well.',
          'A keen eye for detail. Accommodating, accountable and adaptable.',
          'Skilled and trained, and acting with integrity.',
          'Well-maintained equipment — and health and safety first, at all times.',
        ], { note: { label: 'What clients get', text: 'A wide range of equipment for hire, fast mobilisation to any site, experienced people and supervision, and in-house mechanical support.' } }),
        BIG('Our commitment', 'Work health and safety comes first. Always.', {
          sub: 'Matt Hickey, Director',
          items: [
            'Incidents and injuries are **preventable**.',
            'Each of us is accountable for our own health and safety — and each other’s.',
            'We do not tolerate unsafe practices or conditions.',
            'We identify, assess and manage hazards.',
            'We keep improving how we work.',
          ],
        }),
        P('What we are focused on', [
          'HSE comes **before productivity**.',
          'Checking training, competency and fatal risks out in the field.',
          'Investigating properly, and sharing what we learn.',
          'Leaders in the field, talking with the crew.',
          'Golden Rules that everyone follows.',
          'A sound HSE integrated management system.',
        ]),
        P('Keeping safety front of mind', [
          'Our standards set the **minimum controls** for the most common risks.',
          'Every project then works out what more its own risks need.',
          'We talk about it every day: prestart meetings, toolbox talks, leaders discussing the risks of the job in the field.',
        ], { note: { label: 'The aim', text: 'No serious incidents — for our people, our company or our clients.' } }),
      ],
      questions: [
        Q('How many answers do you need right to pass a section of this induction?', ['About half', 'Most of them', 'Every one'], 2),
        TF('At Kooboolong, getting the job done quickly comes before health and safety.', false),
        Q('Who is accountable for health and safety at Kooboolong?', ['Only the supervisor', 'Only the Director', 'Every one of us'], 2),
      ],
    },
    {
      title: 'Our values and how we behave',
      about: 'What Kooboolong stands for, and what is expected of you — at work and away.',
      covers: ['Our shared values', 'The Code of Conduct and Integrity', 'Bullying, the media, and working away'],
      slides: [
        C('Our shared values', [
          ['Safety', 'Nothing is so important that it can’t be done safely.'],
          ['Family', 'Look out for your mates and yourself, so everyone goes home safe.'],
          ['Integrity', '“We do what we say.” Take responsibility and be accountable.'],
          ['Empowerment', 'The people in the field know the job best. Your input matters.'],
          ['Respect', 'Openness, trust, teamwork and diversity.'],
        ], { lead: 'There are nine. The first five:' }),
        C('Our shared values', [
          ['Enthusiasm', 'Lead the way. It builds confidence and a healthy safety culture.', AMBER],
          ['Simplicity', 'Put our effort into the things that matter most.', AMBER],
          ['Generate ideas', 'Be part of decisions. Bring ideas that make us better.', AMBER],
          ['Commitment to people', 'We trust and respect people, and back their development.', AMBER],
        ], { lead: 'And the other four:' }),
        P('Code of Conduct and Integrity', [
          'The Code is built on our values. It is how we do business.',
          '**Integrity means doing what is right** — every time.',
          'It covers how you act towards the company, each other, customers, suppliers, partners and government.',
          'When you act with integrity, it reflects well on all of us.',
        ]),
        P('Your part in the Code', [
          'Following the Code is a **condition of your employment**.',
          'Know it, and behave in line with it.',
          '**Speak up** if you see conduct that might breach the Code or company policy.',
          'Cooperate with any investigation or inquiry.',
        ], { note: { label: 'Managers', text: 'Lead with integrity, know the Code, and help anyone with a question — or point them to someone who can.' } }),
        P('Bullying and harassment', [
          'Everyone has the right to work without harassment, violence or bullying.',
          'If it happens to you, report it to your **Supervisor, General Manager or Director**.',
          'Complaints are kept confidential and investigated promptly.',
        ], { note: { tone: 'stop', label: 'Not tolerated', text: 'Anyone who breaches this policy faces disciplinary action — up to and including termination.' } }),
        DD('The media and social media', [
          'Send every enquiry from the media or the public to the **Managing Director**.',
          'Keep it confidential if there is an emergency or an issue in the business.',
        ], [
          'Comment to the media about an emergency or a crisis.',
          'Post work photos, videos or comments on social media without the Managing Director’s approval.',
        ]),
        P('Working away', [
          'When you live and work away, what you do reflects on **you and on Kooboolong**.',
          'We are proud of our reputation and our image.',
          'Help us keep it: promote a good image wherever you are.',
        ]),
        P('What we expect of you', [
          'Be **fit for work** every day, and get enough sleep.',
          'Drink and act responsibly: **mid-strength (3.5%) only, no more than 4 cans a day**.',
          'Treat everyone with courtesy and respect.',
          'No swearing in public places.',
          'Respect all the rules at any accommodation provided.',
        ]),
        P('What we expect of you', [
          'Keep yourself and your Kooboolong uniform clean and tidy.',
          'Keep vehicles, property and sites clean and tidy.',
          '**Never drive a company vehicle if you have had any alcohol.**',
          'Drive safely and within the law, always.',
          'Live our values of Safety and Family.',
        ]),
      ],
      questions: [
        Q('You are being bullied or harassed at work. What should you do?', ['Put up with it', 'Report it to your Supervisor, General Manager or Director', 'Post about it online'], 1),
        TF('You can post photos or videos of the work site on social media without asking anyone.', false),
        Q('When working away, what is the rule on alcohol?', ['Any drink, as long as you are off shift', 'Mid-strength (3.5%) only, no more than 4 cans a day', 'Full strength, no more than 4 cans a day'], 1),
        TF('Following the Code of Conduct is a condition of your employment.', true),
      ],
    },
    {
      title: 'The law and who is responsible',
      about: 'What the law asks of Kooboolong, what it asks of you, and the system we run to meet it.',
      covers: ['Kooboolong’s duties', 'Your duties', 'Our HSE management system'],
      slides: [
        P('What Kooboolong must do', [
          'Provide and maintain a **safe worksite, plant and equipment**, as far as practicable.',
          'Give you information, instruction, training and supervision.',
          'Consult and cooperate with workers on health and safety.',
          'Provide personal protective equipment.',
        ], { lead: 'Under work health and safety law, the company must:' }),
        P('What you must do', [
          'Take care of your **own** safety and health at work.',
          'Not put anyone else at risk — by what you do, or what you fail to do.',
          'Cooperate with Kooboolong so it can meet its obligations.',
        ], { lead: 'The law puts duties on you as well:', note: { tone: 'warn', label: 'Remember', text: 'These are legal duties. They apply to every worker, on every site.' } }),
        P('We are all responsible', [
          '**No business objective** takes priority over health, safety and the environment.',
          'Each of us is accountable — and empowered — to protect ourselves, our workmates, the public and the environment.',
          'Managers and field supervisors give visible leadership and the resources to work safely.',
          'Everyone, **visitors included**, follows our HSE standards and procedures at all times.',
        ]),
        H('Our HSE management system', SYSTEM, { lead: 'Fifteen parts, on one cycle that never stops:' }),
      ],
      questions: [
        TF('Only the company has legal duties for safety — workers have none.', false),
        Q('Which of these is one of YOUR duties under the law?', ['Writing the company’s procedures', 'Taking care of your own safety and not putting others at risk', 'Buying your own machinery'], 1),
        Q('Who must follow Kooboolong’s HSE standards and procedures on site?', ['Employees only', 'Supervisors only', 'Everyone, including visitors'], 2),
      ],
    },
    {
      title: 'Hazards and risk',
      about: 'How to spot what can hurt you, work out how serious it is, and do something about it.',
      covers: ['Hazard and risk — the difference', 'The risk matrix and the hierarchy of controls', 'The hazards of our work', 'When to stop the job'],
      slides: [
        C('Hazard or risk?', [
          ['A hazard', 'A source of danger: a condition or situation at work that could cause injury, harm to health, or damage.', RED],
          ['A risk', 'The chance that the hazard actually causes that injury, harm or loss.', AMBER],
        ], { note: { label: 'Example', text: 'Mud on a machine’s ladder is the hazard. Slipping off it is the risk.' } }),
        ST('Three steps, every time', [
          '**Identify** the hazard.',
          '**Assess** the risk.',
          '**Control** it.',
        ], { note: { tone: 'warn', label: 'Miss a step and the rest fails', text: 'If you don’t identify the hazard, you won’t assess the risk. If you don’t assess the risk, you won’t work out the control.' } }),
        P('Before anything new comes on site', [
          'Any new **machine, task, chemical or process** is assessed before it is brought in.',
          'The aim: it must not harm people or the environment.',
          'The assessment also shows what training, communication or changes are needed first.',
        ]),
        P('Rating a risk', [
          '**Likelihood** — how likely is it to happen? Judge it as if no controls were in place: the worst case.',
          '**Consequence** — how bad would it be if it did?',
          'Put the two together on the risk matrix to get the **risk level**.',
          'Risks change as the job changes. Look again when it does.',
        ]),
        C('How likely? How bad?', [
          ['Almost certain', 'About once a week.'],
          ['Likely', 'Between once a week and once a month.'],
          ['Possible', 'Between once a month and once a year.'],
          ['Unlikely', 'Between once a year and once in 10 years.'],
          ['Rare', 'About once in 100 years.'],
        ], { lead: '**Likelihood** — how often could it happen?' }),
        C('How likely? How bad?', [
          ['Minimal', 'No injury. Minimal environmental impact. Loss under $1k.', '#2e7d4f'],
          ['Minor', 'First aid treatment. Environmental impact under a month. Loss $1k–$20k.', '#2e7d4f'],
          ['Moderate', 'Medical treatment. Environmental impact of 1–6 months. Loss $20k–$50k.', '#c9a10f'],
          ['Major', 'Lost time injury. Environmental impact of 6–12 months. Loss $50k–$1m.', '#d2691e'],
          ['Catastrophic', 'Fatality or permanent disability. Permanent environmental impact. Loss over $1m.', '#b3261e'],
        ], { lead: '**Consequence** — how bad would it be?' }),
        H('The risk matrix', MATRIX, { lead: 'Find the row for how likely and the column for how bad. Where they meet is the risk level.', note: { label: 'Reading it', text: 'The higher the number, the more has to be done before the work goes on.' } }),
        H('The hierarchy of controls', PYRAMID, { lead: 'Start at the top. Only move down when the one above cannot be done.' }),
        P('Our major risks', [
          'Vehicles and travel',
          'Ergonomics — uneven and rough ground',
          'Manual handling',
          'Heat stress',
          'Working in isolation',
          'Not following the Golden Rules and procedures',
          'New operators',
        ]),
        P('Hazards you can see', [
          'Untidy housekeeping',
          'Missing machine guarding',
          'Broken or damaged ladders',
          'Damaged vehicles',
          'Blown or missing lights',
        ], { note: { label: 'See it?', text: 'Fix it or report it. Don’t leave it for the next person.' } }),
        P('Around plant and equipment', [
          'Hot parts — often unguarded',
          'Mud on ladders',
          'High-pressure hoses',
          'Noise and dust',
          'Slips, trips and falls',
          'An inexperienced crew',
        ], { lead: 'Operating plant is not a hazard in itself — but it puts you among these:' }),
        P('Out in the field', [
          'Light vehicles and driving',
          'Surface mobile equipment',
          'Unguarded hot and moving parts',
          'Fibrous materials and dust',
          'Insect and snake bites',
          'Ross River virus',
          'Sun, heat exhaustion and the cold',
        ]),
        DD('Things we must do', [
          'Clean up after the job, and stack and store things properly.',
          'Follow the safe work procedure.',
          'Hold the right licence or competency.',
          'Keep guards in place and barricade hazardous areas.',
          'Put up warning signs.',
        ], [
          'Walk away from a hazard. Fix it, report it, or tag it out.',
        ], { doLabel: 'Always', dontLabel: 'Never', note: { tone: 'warn', text: '**The standard you walk past is the standard you accept.**' } }),
        BIG('If the job feels unsafe', 'STOP.', {
          sub: 'Then find a safer way — together.',
          items: [
            'Talk it over with your supervisor and your workmates. Together you can find a safer way.',
            'Go back over your **Job Risk Assessment**.',
            'If things are not going to plan: stop, and re-start your day.',
          ],
        }),
      ],
      questions: [
        Q('What is a hazard?', ['The chance that something goes wrong', 'A source of danger that could cause injury, harm or damage', 'An injury that has already happened'], 1),
        Q('Which control comes FIRST in the hierarchy of controls?', ['PPE', 'Administrative controls', 'Eliminate the hazard'], 2),
        TF('PPE is the first thing to reach for when controlling a hazard.', false),
        Q('You find a hazard you cannot fix yourself. What do you do?', ['Walk past it', 'Report it, or tag it out', 'Leave it for the next shift'], 1),
        Q('You think the job you are doing is unsafe. What do you do?', ['Keep going, carefully', 'Stop, and talk with your supervisor and workmates', 'Finish the job, then mention it'], 1),
      ],
    },
    {
      title: 'Reporting and Kooboolong IMS',
      about: 'What to report, who to tell, and the app you do it in.',
      covers: ['What must be reported, and when', 'Kooboolong IMS — the app you are using now', 'How we talk about safety'],
      slides: [
        P('What do you report?', [
          '**Every hazard, near miss and incident** — straight away.',
          'Tell your direct Supervisor or the Operations Manager.',
          'Incidents also go immediately to the client, and to **Matt Hickey or Greg Scott**.',
        ], { note: { tone: 'warn', label: 'No such thing as too small', text: 'A near miss reported today is the injury that does not happen tomorrow.' } }),
        P('Kooboolong IMS', [
          'It is the app you are using **right now**.',
          'It is where Kooboolong keeps its safety, compliance and site records.',
          'You sign in with the email address the office has for you.',
          'Add it to your phone’s home screen, so it opens like any other app.',
        ], { lead: 'Our integrated management system — on your phone.' }),
        C('What you do in the app', [
          ['Hazards & incidents', 'Report a hazard, near miss or incident, with photos.'],
          ['Site sign-in', 'Sign in when you arrive on site, and out when you leave.'],
          ['Sign on to the prestart', 'Put your name to the day’s prestart meeting.'],
          ['Sign on to a SWMS', 'Read the safe work method statement and sign on to it.'],
          ['Policies & procedures', 'Read the ones sent to you, and sign that you have.'],
        ]),
        C('Also in the app', [
          ['Chemicals & SDS', 'The chemicals on your site, and the Safety Data Sheet for each.', AMBER],
          ['Emergency plan', 'Your site’s emergency plan and muster point.', AMBER],
          ['Messages for you', 'News and messages from the office.', AMBER],
          ['My details', 'Your contact details, who to call in an emergency, and your tickets.', AMBER],
        ]),
        ST('Reporting in the app', [
          'Open Kooboolong IMS and go to **Hazards & incidents**.',
          'Choose what it is: a hazard, a near miss or an incident.',
          'Say what happened and where. Add a photo if you can.',
          'Send it. No signal? It is kept on your phone and goes when you are back in range.',
          '**Tell your supervisor straight away as well.**',
        ]),
        P('How we talk about safety', [
          '**Prestart meeting** — every morning before the shift, with the client.',
          '**Toolbox meeting** — every fortnight in each workgroup: hazards and incidents.',
          '**Client safety meetings** — contract and HSE issues.',
          'The weekly managers’ meeting.',
          'The HSE notice board.',
          '**Messages** in Kooboolong IMS.',
        ]),
      ],
      questions: [
        Q('What must be reported?', ['Only injuries', 'Only damage to plant', 'Every hazard, near miss and incident'], 2),
        Q('When do you report an incident?', ['At the end of the week', 'Straight away', 'At the next toolbox meeting'], 1),
        Q('Where can you report a hazard yourself?', ['In Kooboolong IMS — and tell your supervisor as well', 'On social media', 'You can’t — only supervisors report'], 0),
        TF('The Safety Data Sheets for the chemicals on your site can be opened in Kooboolong IMS.', true),
      ],
    },
    {
      title: 'Fit for work',
      about: 'Turning up in a state to work safely — alcohol and drugs, fatigue, your health.',
      covers: ['Alcohol, drugs and testing', 'Fatigue', 'Mental health, illness and smoking'],
      slides: [
        P('Fit for work', [
          'Kooboolong is committed to a safe and productive workplace for every employee and visitor.',
          'Someone affected by **alcohol, drugs, fatigue or a medical condition** puts their own safety at risk — and everyone else’s.',
          'Being fit for work is your responsibility, every shift.',
        ]),
        BIG('The alcohol rule', 'Mid-strength only (3.5%). No more than 4 cans a day.', {
          items: [
            'Bring anything stronger than 3.5% onto site and you are **in breach of company procedure** — you could lose your job.',
            'Site rules apply too, including any rule against drinking in local townships.',
            'Never drive a company vehicle after any alcohol.',
          ],
        }),
        C('Drug and alcohol testing', [
          ['Random testing', 'Unannounced — before, during or just after work. Names are picked at random. The aim is to test everyone at least **twice a year**, as close to the start of shift as possible.'],
          ['For-cause testing', 'After a significant incident: a vehicle incident, an injury treated by a doctor, property damage, a reportable near miss, or aggressive, erratic or dangerous behaviour.', AMBER],
        ]),
        ST('The breath test', [
          'Test yourself first. If it shows a reading, **do not come to work** that shift.',
          'If you are selected, blow into the unit as instructed — at prestart or before the shift.',
          'A fail is tested again after **20 minutes**.',
          'Any reading above **0.00%** on the retest is recorded as a positive.',
          'On a positive you cannot return to work, and your vehicle stays where it is.',
        ]),
        BIG('Refusing a test', 'A refusal is treated as a positive result.', {
          items: [
            'It is dealt with under the Fitness for Work procedures.',
            'Continuing to refuse is treated like any other refusal to follow Kooboolong and client policy.',
          ],
        }),
        P('Fatigue', [
          'Fatigue is losing the alertness you need to work safely.',
          'It comes from too little or poor sleep, working when you would normally be asleep, or hard physical or mental work.',
          'What adds to it: shift length and rosters, night shift, the type of work, commuting, fly-in fly-out, and heat.',
        ]),
        P('Fatigue — the rules', [
          'Maximum working hours and minimum breaks are set, and enforced.',
          '**Tell your supervisor if you feel fatigued.**',
          'A shift that runs long gets extra breaks.',
          'A shift of **14 hours or more** needs a risk assessment and approval first.',
          'No other job while you are on a scheduled roster.',
        ]),
        P('Fatigue — what you can do', [
          'Get a good night’s sleep.',
          'Eat proper meals.',
          'Take your breaks.',
          'Plan and organise your work — and learn to say no.',
          'Rotate jobs where you can.',
          'Exercise, and keep up a hobby.',
        ]),
        P('Mental health and wellbeing', [
          'Good mental health means you can cope with the normal stresses of life, work well, and be part of your community.',
          'Every year Kooboolong runs an awareness program on anxiety, depression, anger, bipolar disorder, substance abuse and psychosocial hazards.',
        ], { note: { label: 'Not travelling well?', text: 'Talk to your supervisor. Looking out for each other includes this.' } }),
        DD('If you are sick', [
          'Tell your supervisor if you have a fever, a cough, trouble breathing or a respiratory illness.',
          'Stay home when you are sick.',
          'Wash your hands often — soap and water for 20 seconds.',
          'Cover your cough or sneeze.',
          'See your doctor if you are worried.',
        ], [
          'Come to work sick and pass it on to the crew.',
        ]),
        P('Smoking and vaping', [
          'Not within **5 metres** of an office, workshop, caravan, annexe, light vehicle or truck.',
          'Not in any vehicle that carries employees.',
          'Not in smoko huts, dining rooms or crib rooms.',
          'Not in enclosed buildings or structures.',
          '**Never** near anything flammable or explosive.',
        ], { note: { label: 'Where, then?', text: 'In the designated smoking area only.' } }),
      ],
      questions: [
        Q('What is the alcohol rule?', ['Full strength, 2 cans a day', 'Mid-strength (3.5%) only, no more than 4 cans a day', 'Any strength, no more than 4 cans a day'], 1),
        Q('You refuse a drug and alcohol test. How is that treated?', ['Nothing happens', 'As a positive result', 'You are tested the following week instead'], 1),
        Q('Your first breath test fails. What happens next?', ['You are tested again after 20 minutes', 'You are tested again tomorrow', 'Nothing — it is ignored'], 0),
        TF('If you feel fatigued, you should tell your supervisor.', true),
        Q('How close to an office, workshop or vehicle may you smoke or vape?', ['Right outside the door', 'No closer than 5 metres', 'No closer than 1 metre'], 1),
      ],
    },
    {
      title: 'The Golden Rules, isolation and tags',
      about: 'The rules that keep people alive, and how we lock out and tag plant.',
      covers: ['The HSE Golden Rules', 'Isolating plant and equipment', 'Out of Service tags and Personal Danger tags'],
      slides: [
        BIG('The HSE Golden Rules', 'They are about how we act — all of the time.', {
          sub: 'In every operation and every activity. No exceptions, no shortcuts.',
          items: ['Break one and you put a life at risk — yours or a workmate’s.', 'They apply to all of us, on every job.'],
        }),
        R('The Golden Rules', [
          [1, 'Licensed and authorised', 'I do not operate mobile plant unless I hold the correct, current licence, have been assessed (VOC) and am authorised. I obey all road, company and client rules.'],
          [2, 'No driving at night', 'I do not drive at night unless the Field Supervisor or the client has approved it. Night-shift project work is acceptable.'],
          [3, 'Vehicle monitoring', 'On MRL sites I do not tamper with the IVMS, speed, or leave the geo-fence. Breaches bring warnings; sustained speeding more than 30 km/h over is investigated and could end my employment.'],
        ]),
        R('The Golden Rules', [
          [4, 'Isolate first', 'Before I work on any plant or equipment I isolate and de-energise it. Servicing a light vehicle needs an Out of Service tag.'],
          [5, 'Working at height', 'I am trained before I work at height. Where I could fall from one level to another, I use fall protection and fill in the Permit to Work.'],
          [6, 'Suspended loads', 'I never stand, walk or work under a suspended load.'],
        ]),
        R('The Golden Rules', [
          [7, 'Report everything', 'I report every incident, event, damage and near miss to my Fielder, Field Supervisor, General Manager or Director.'],
          [8, 'Fit for work', 'I obey the Fitness for Work standards.'],
          [9, 'No mobile phone', 'I do not use a mobile phone while driving, operating plant, or doing earthworks tasks.'],
        ]),
        R('The Golden Rules', [
          [10, 'Look after each other', 'Health and safety is a team game. We all want to go home to our families.'],
          [11, 'Smoking', 'I smoke only in designated areas — never in plant or equipment.'],
        ]),
        P('When do you isolate?', [
          'Isolation stops injuries from an **uncontrolled release of energy**.',
          'Isolate for maintenance, commissioning, installation, inspection, testing and cleaning.',
          'Isolating means **stopping the flow of energy** and fitting a **hard barrier** so it stays stopped.',
        ]),
        ST('The isolation process', [
          'Identify and assess every energy source that could affect the work.',
          'Stop the flow of energy from all of them.',
          'Fit a hard barrier at each point.',
          'Padlock and tag each isolation point.',
          'Prove the isolation works, and cannot be undone by accident.',
          'In any doubt, get help.',
        ], { note: { tone: 'stop', text: 'Only **trained and authorised** people isolate.' } }),
        H('Out of Service tag', OOS_TAG, { items: [
          'The plant is **damaged, faulty or unsafe**. It must not be operated.',
          'Fit it to the main isolation point.',
          'Only supervisors and maintenance people remove it.',
          'It has no time limit — it can stay on past the end of the shift.',
          'It is not a substitute for a Personal Danger tag.',
        ] }),
        H('Personal Danger tag', DANGER_TAG, { items: [
          'It protects **you**, personally. You fit your own and you remove your own.',
          'The equipment is isolated and padlocked, with your tag on the lock.',
          '**Never operate** anything carrying a Danger tag.',
          '**Never remove someone else’s tag.** It is forbidden.',
          'Job done: take your tag off and destroy it. Shift over and the job unfinished: fit an Out of Service tag.',
        ] }),
      ],
      questions: [
        Q('When may you operate mobile plant?', ['Whenever the usual operator is busy', 'Only when you are licensed, assessed (VOC) and authorised', 'After watching someone else do it'], 1),
        TF('It is acceptable to walk under a suspended load if you are quick.', false),
        Q('Before working on plant or equipment you must…', ['Isolate and de-energise it', 'Leave it running so you can hear it', 'Just tell a workmate'], 0),
        Q('A machine has an Out of Service tag on it. May you operate it?', ['Yes, if you are careful', 'No — never', 'Yes, for a short job'], 1),
        Q('Who may remove your Personal Danger tag?', ['Your supervisor', 'Anyone, once the job looks finished', 'Only you'], 2),
      ],
    },
    {
      title: 'Driving and vehicles',
      about: 'Vehicles and travel are one of our biggest risks. This is how we drive.',
      covers: ['The hazards on the road', 'Speed limits', 'Staying in control and staying awake', 'Tickets and licences'],
      slides: [
        P('Driving hazards', [
          'Speeding',
          'Slippery roads, loose gravel, mud and oil',
          'Bad weather and sun glare',
          'Livestock and pedestrians',
          'Mechanical failure',
          'No Journey Management Plan',
        ]),
        H('Speed limits', SPEEDS, { items: ['These are limits, not targets. Drive to the conditions.', 'Stay within the posted limit wherever one is lower.'], note: { tone: 'warn', text: 'Obey the law. **You pay the fines.**' } }),
        P('Driving skills', [
          'Hold a current licence for the vehicle you are driving.',
          'Look ahead and check your mirrors often.',
          'Both hands on the wheel. Keep a safe distance.',
          'Indicate well before you turn.',
          'Overtake only when you can see clearly.',
          'Keep left. Assume nothing. Be courteous and patient.',
        ]),
        DD('Stay in control', [
          'Do a pre-start inspection every day.',
          'Slow down — more so on gravel and into corners.',
          'Keep well left over crests and around sharp corners.',
          'Accelerate gently on wet roads.',
          'Dip your high beam for oncoming drivers.',
        ], [
          'Drive at night.',
          'Brake suddenly, or run along the edge of the road.',
          'Make U-turns.',
        ], { dontLabel: 'Avoid' }),
        P('Don’t fall asleep at the wheel', [
          'Get plenty of sleep before you set out.',
          '**Stop every two hours** for a drink or a short walk, as your Journey Management Plan says.',
          '**Drowsy? Stop immediately** and have a nap.',
          'With a passenger, swap drivers every hour.',
          'Fresh air and the radio help — they do not replace rest.',
          'No alcohol or medication before or during the trip.',
        ]),
        P('Tickets and licences', [
          'You must hold the right **licence or ticket** to drive a vehicle or operate a machine.',
          '**Lost your licence? Tell your supervisor.** Management must know.',
          'Licences are checked every three months.',
          'Secure your load.',
        ], { note: { label: 'Your tickets in the app', text: 'The tickets Kooboolong holds for you are under **My details** in Kooboolong IMS. If one is missing or out of date, send the new one from there.' } }),
      ],
      questions: [
        Q('What is the most you may drive on a gravel road?', ['110 km/h', '100 km/h', '80 km/h'], 2),
        Q('What is the most you may drive when towing a trailer?', ['80 km/h', '100 km/h', '110 km/h'], 1),
        Q('On a long drive, how often should you stop for a break?', ['Every two hours', 'Every four hours', 'Only when you arrive'], 0),
        Q('You feel drowsy while driving. What do you do?', ['Turn the radio up and keep going', 'Stop immediately and have a nap', 'Speed up to get there sooner'], 1),
        TF('If you lose your driver’s licence, you must tell your supervisor.', true),
      ],
    },
    {
      title: 'PPE and looking after your body',
      about: 'The gear that protects you, and the two things that injure people most: lifting and heat.',
      covers: ['Personal protective equipment', 'Respirators and hearing protection', 'Manual handling', 'Heat stress'],
      slides: [
        P('Personal protective equipment', [
          'PPE is **supplied by the company**.',
          'Wear it on site **at all times**.',
          'Keep it clean, in good condition, and worn correctly.',
          'A hi-vis vest is worn at all times in the yard — staff and visitors.',
          'Need a replacement? See the Field Supervisor.',
        ], { note: { label: 'Not sure how to use it?', text: 'Ask your supervisor, Senior Fielder or Fielder.' } }),
        C('What you may need', [
          ['Safety boots', 'Lace-up, steel cap, to Australian Standards.'],
          ['Long sleeves, long pants', 'Hi-vis shirt and long pants.'],
          ['Hard hat', ''],
          ['Eye and hearing protection', 'Safety glasses to Australian Standards.'],
          ['Sun protection', 'Wide-brim hat and 30+ sunscreen.'],
          ['Gloves', 'For any manual handling.'],
        ], { two: true, lead: 'The job decides the PPE. Sites show what is mandatory at the entry.' }),
        P('Respirators', [
          'They protect you from airborne viruses, toxic dust, and harmful gases and vapours.',
          'Three kinds of air-purifying respirator: **disposable**, **reusable half mask**, **reusable full face**.',
          'You must be **clean shaven** to wear a P2 dust mask.',
          'A disposable one is thrown away straight after use.',
        ]),
        P('Where NOT to use an air-purifying respirator', [
          'Where the oxygen is not at the normal 20.9%.',
          'Where escape is limited, or ventilation is poor.',
          'In manholes, vaults, silos, sewers and the like.',
          'Where there may be unknown gases — carbon monoxide, hydrogen sulphide, methane.',
        ], { note: { tone: 'stop', label: 'Danger', text: '**Never use an air-purifying respirator in a confined space.**' } }),
        ST('Checking your earplugs fit', [
          'Both ears open — listen to the noise around you.',
          'Plug your right ear — listen again.',
          'Plug both ears — listen again.',
        ], { note: { label: 'What you should hear', text: 'It gets clearly quieter at each step. If it doesn’t, take the plug out and fit it again.' } }),
        P('Manual handling', [
          'Manual handling injuries are **the most common injury** at work.',
          'It is any lifting, lowering, pushing, pulling, carrying or holding.',
        ], { note: { label: 'Before you lift, ask', text: 'Can I lift this safely on my own? Do I need a trolley or other aid? Is it an awkward shape? How far, and how high, does it have to go?' } }),
        ST('How to lift', [
          'Get a firm footing, feet apart.',
          'Bend your **knees** — not your waist.',
          'Tighten your stomach muscles.',
          'Lift with your **legs**.',
          'Keep the load close to your body.',
          'Keep your back upright. Don’t twist.',
        ]),
        P('Heat stress', [
          'Too much heat in the body. It runs from mild heat exhaustion all the way to **death from heat stroke**.',
          'In order of severity: heat rash, heat collapse, heat cramps, heat exhaustion, **heat stroke**.',
          'What brings it on: high temperature and humidity, heavy clothing, still air, hard physical work, and heat sources nearby.',
        ]),
        P('Who is more at risk?', [
          'Anyone who is dehydrated',
          'Anyone not yet used to the heat',
          'People who are unfit or overweight',
          'People with heart or circulation problems',
          'Age, medical conditions, and some medications or drugs',
        ]),
        BIG('Beating the heat', 'Drink ½ a litre of water every ½ hour.', {
          items: [
            'Keep an eye on yourself, your mates and the conditions.',
            'Take frequent rest breaks, in the shade.',
            'Move the hard work to the cooler part of the day.',
            'Get air moving where you can.',
            'Give your body time to get used to the heat.',
          ],
        }),
      ],
      questions: [
        Q('When must PPE be worn on site?', ['Only when the supervisor is watching', 'At all times', 'Only in the afternoon'], 1),
        TF('An air-purifying respirator can be used in a confined space.', false),
        Q('What is the right way to lift a load?', ['Bend at the waist with straight legs', 'Bend your knees, keep the load close, lift with your legs', 'Twist as you lift to save time'], 1),
        Q('Which is the most serious form of heat stress?', ['Heat rash', 'Heat cramps', 'Heat stroke'], 2),
        Q('How much water should you drink in the heat?', ['A cup at smoko', 'Half a litre every half hour', 'Only when you feel thirsty'], 1),
      ],
    },
    {
      title: 'High-risk work',
      about: 'Height, lifting gear, chemicals, electricity — and the signs that warn you.',
      covers: ['Working at height and dropped objects', 'Lifting equipment', 'Hazardous substances and electrical gear', 'Safety signs and site rules'],
      slides: [
        P('Working at height', [
          'On plant or a structure that is off the ground.',
          'Near an edge you could fall over.',
          'On or near a slippery, sloping or unstable surface.',
        ], { lead: 'You are at risk of a fall when you are:', note: { tone: 'stop', label: 'Before you go up', text: 'A nationally accredited working-at-heights course — for you **and the standby person** — and a Permit to Work.' } }),
        P('Why people fall', [
          'No harness — or the wrong one, or worn wrongly.',
          'No accredited training.',
          'Not enough of the right equipment.',
          'Poor planning and no job assessment.',
          'Unstable elevated work platforms.',
          'Holes, edges, voids, excavations and truck trays left unguarded.',
        ]),
        C('Fall arrest or fall restraint?', [
          ['Fall restraint', 'Stops you **reaching the edge** at all. A fixed-length lanyard and harness act like a leash.', GREEN],
          ['Fall arrest', 'Stops a fall that has **already happened**, before you hit the level below.', AMBER],
        ], { note: { label: 'Which is better?', text: 'Restraint. The best fall is the one that never starts.' } }),
        P('Dropped objects', [
          'An object falling from height **can kill**.',
          'Barricade and sign any area where something could fall.',
          'Always know what work is going on above you.',
          'Secure tools and materials so they cannot fall.',
          'Hard hats on, at all times, on the earthworks site.',
        ]),
        P('Lifting equipment', [
          '**Check before every use**: kinks, broken wires, wear, damage — slings, chains and shackles.',
          'No SWL stamped on a shackle? **Don’t use it.**',
          'Every sling carries its SWL / WLL tag.',
          'A wet nylon sling loses 10% of its strength.',
          'Slings are colour-tagged every quarter.',
          'Defective gear is tagged out and sent for repair or disposal.',
        ]),
        P('Hazardous substances', [
          'Every substance has a **Safety Data Sheet (SDS)**.',
          'Every SDS is on the site tablet and in **Kooboolong IMS**, under Chemicals & SDS.',
          'Wear the PPE the SDS calls for.',
          'Be trained before you use it.',
        ], { note: { label: 'What an SDS tells you', text: 'What the substance is, how it can harm you, how to handle and dispose of it safely, and what to do in an emergency — including first aid.' } }),
        H('Electrical gear: test and tag', TAG_COLOURS, { lead: 'The tag colour shows when it was last tested:', items: [
          'Electrical equipment — the office’s included — is **tested and tagged before use**.',
          'Tag missing or out of date? Fit an Out of Service tag and hand it in.',
          'Faulty equipment is not used: marked Out of Service and removed.',
          'Only qualified people repair, tag or install it, or work near live circuits.',
        ] }),
        H('Safety signs', SIGNS, { lead: 'Four kinds. The colour and shape tell you which:' }),
        P('Site warning signs and rules', [
          'Warning signs stand on the main access routes. Read them on the way in.',
          'Park **outside the coned work area**, reversed in.',
          'Stay out of the working zone around plant. **Radio ahead to the operator** and stay visible.',
          'Always on: hi-vis long sleeves and long pants, hard hat, safety glasses, hearing protection.',
          'As needed: dust mask, and gloves for manual handling.',
        ]),
      ],
      questions: [
        Q('Who needs accredited working-at-heights training?', ['Only the person in the harness', 'Everyone working at height, including the standby person', 'Nobody, if they are careful'], 1),
        Q('What does fall restraint do?', ['Stops you reaching the edge at all', 'Catches you after you have fallen', 'Holds your tools'], 0),
        TF('A shackle with no SWL stamped on it can still be used.', false),
        Q('Where do you find the Safety Data Sheet for a chemical on your site?', ['In Kooboolong IMS, under Chemicals & SDS', 'You guess from the label', 'They are not kept'], 0),
        Q('A blue circle sign with a white symbol means…', ['You must do this — usually wear PPE', 'An emergency exit', 'A hazard is nearby'], 0),
        Q('You need to walk up to a machine that is working. What do you do first?', ['Walk up from behind it', 'Radio ahead to the operator and stay visible', 'Wave from the blind side'], 1),
      ],
    },
    {
      title: 'Emergencies, first aid and injuries',
      about: 'What to do when it goes wrong — and how we get you back on your feet.',
      covers: ['The emergency procedure', 'Fire, first aid and lightning', 'If you are injured at work'],
      slides: [
        ST('In an emergency', [
          '**Make it safe** — yourself and the people near you. Shout a warning, hit the emergency stop, move away from the danger.',
          '**Report it** to your Supervisor immediately.',
          'Give help, if it is safe to.',
          'Set off any local alarm — fire alarm, evacuation siren.',
          'Wait by the radio or phone for instructions.',
          '**Stay calm.**',
        ]),
        ST('Making the emergency call', [
          'Say **“Emergency, emergency, emergency”**.',
          'Your name, and where the emergency is.',
          'What has happened — a fire, a vehicle accident.',
          'Whether anyone is hurt, trapped or in danger, and how many.',
          'Whether there is fire, or likely to be.',
          'What help you need.',
        ], { note: { label: 'In the app', text: 'Your site’s emergency plan and muster point are in Kooboolong IMS, under **Emergency plan**. Look at it on your first day.' } }),
        H('Using a fire extinguisher', PASS, { lead: 'Fire needs three things: **heat, fuel and oxygen**. Take one away and it goes out.', note: { tone: 'warn', label: 'First', text: 'Read the label. Use the right extinguisher for the fire.' } }),
        P('First aid', [
          'Each site has a **list of its first aiders**.',
          'First aid kits are in all plant and vehicles.',
          'First aid kits are at every work area.',
          'First aid training is given where it is required and approved.',
        ]),
        H('Lightning — the 30/30 rule', THIRTY, { lead: 'Count the seconds between the flash and the thunder.' }),
        ST('If you are injured at work', [
          '**Report it** to your supervisor straight away.',
          'Your supervisor goes with you to the doctor or medical centre, if one is available.',
          'Ask the doctor to talk through, with you both, any restrictions and what duties you can do.',
          'Ask the doctor to explain the first medical certificate.',
        ]),
        P('Getting you back to work', [
          'You are covered by **workers’ compensation** if you are injured at work.',
          'The claim form is at the depot office.',
          'A return-to-work program is set up so you are back on normal duties as soon as possible.',
        ], { note: { label: 'Alternative duties might be', text: 'Light cleaning, light-vehicle driving, stores and stocktake, office work, training courses, or site safety inspections.' } }),
      ],
      questions: [
        Q('What is the first thing to do in an emergency?', ['Film it on your phone', 'Make sure you and the people near you are safe, then report it', 'Carry on working'], 1),
        Q('In P.A.S.S., what does the P stand for?', ['Push the door open', 'Pull the pin', 'Phone the office'], 1),
        Q('Thunder comes 20 seconds after the lightning. What do you do?', ['Keep working', 'Take cover', 'Wait and count the next one'], 1),
        Q('After the last lightning or thunder, how long do you stay under cover?', ['5 minutes', '15 minutes', '30 minutes'], 2),
        TF('You are covered by workers’ compensation if you are injured at work.', true),
      ],
    },
    {
      title: 'Environment, housekeeping and leave',
      about: 'Looking after the ground we work on, keeping a tidy site, and taking time off.',
      covers: ['Your environmental duty', 'Flora, fauna and heritage', 'Waste, spills and housekeeping', 'Annual and sick leave'],
      slides: [
        P('The environment and the law', [
          'The law puts a duty of care on companies **and on individuals** not to pollute or harm the environment.',
          'Some sites run under an EPA licence, permit or consent. Their conditions are legally binding.',
          'Laws also cover controlled waste, waterways and conservation.',
          'The environmental licence is usually held by the client.',
        ]),
        P('Flora, fauna and heritage', [
          'Know the plants and animals on your site that are sensitive or protected — and **keep clear of them**.',
          'Relocate where that is possible, to preserve them.',
          'Know the areas and items of **historical and cultural significance**.',
        ], { note: { tone: 'stop', label: 'Found something?', text: 'Stop work, protect it, and report it. Do not move it.' } }),
        H('Waste', `<div class="flow"><div>Reduce</div><div>Reuse</div><div>Recycle</div></div>`, { items: [
          'Waste oil, grease, fuel, filters and anything contaminated with hydrocarbons is **disposed of the correct way**.',
          'The aim is to keep the impact on the environment as small as we can.',
        ] }),
        H('Spills', `<div class="flow"><div>Control</div><div>Contain</div><div>Clean up</div><div>Report</div></div>`, { items: [
          '**Control** — stop it at the source.',
          '**Contain** — stop it spreading.',
          '**Clean up** — and dispose of what you used properly.',
          '**Report** it.',
        ] }),
        P('Housekeeping', [
          'Keep your work area clean and tidy, **during and after** the job.',
          'Fix or report housekeeping hazards.',
          'Clear away anything someone could slip or trip on.',
          'Keep walkways clear.',
          'Clean up spills at once.',
          'Roll up ropes, cords and hoses and put them away.',
        ]),
        C('Taking leave', [
          ['Annual leave', 'Talk to your direct supervisor first. Fill out a leave form. Give it to your field supervisor or manager for approval.'],
          ['Sick leave (full-time employees)', 'Phone your direct supervisor as soon as you can. Fill out a leave form when you are back, and hand it to your supervisor.', AMBER],
        ]),
        BIG('Nearly done', 'One more set of questions, then sign off.', {
          sub: 'After the questions you type your name to say you have read and understood this induction.',
          items: [
            'Anything you were unsure of — ask your supervisor before you start work.',
            'Your site induction comes next, on site, with your supervisor.',
          ],
        }),
      ],
      questions: [
        Q('You spill fuel. What is the right order?', ['Report it, then walk away', 'Control, contain, clean up, report', 'Cover it with dirt and carry on'], 1),
        TF('Only the company can be held responsible for harming the environment — not individuals.', false),
        Q('You uncover what looks like a cultural artefact. What do you do?', ['Keep digging', 'Stop work, protect it and report it', 'Take it home'], 1),
        Q('You are sick and cannot come to work. What do you do?', ['Text a workmate', 'Phone your direct supervisor as soon as you can', 'Say nothing and explain later'], 1),
      ],
    },
  ],
};
