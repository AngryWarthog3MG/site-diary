// The Kooboolong HSE induction, as it is sat in Kooboolong IMS (README R198).
//
// Rewritten from KBS-HSE-TRN-IND-001 (the PowerPoint): the same rules and the same numbers, in plain words, one
// idea to a slide, sized for a phone. Everything that pointed at STEMS or Comply One now points at Kooboolong IMS,
// and only at things the app really does. Build it with `node scripts/induction-build.mjs`.
//
// Every slide carries a pictogram (`icon`, from icons.mjs): beside the title, or large under it when the slide
// has the room. A list is drawn rather than bulleted wherever a picture says it faster — tiles, numbered rules, a
// figure — and the diagrams are in art.mjs. The questions are in questions.mjs, apart from how the slides look.
//
// A change to a RULE or a NUMBER here is a change to company policy — it is Mitchell's to make, not an edit.
import { QUESTIONS } from './questions.mjs';
import { CALL, CANS, DANGER_TAG, FALLS, FIRE, FIVE_M, HEAT, LIFT, MATRIX, OOS_TAG, PASS, PPE, PYRAMID, SIGNS, SPEEDS, SYSTEM, TAG_COLOURS, THIRTY, flow } from './art.mjs';

const P = (h, items, x = {}) => ({ kind: 'points', h, items, ...x });
const ST = (h, items, x = {}) => ({ kind: 'steps', h, items, ...x });
const BIG = (h, text, x = {}) => ({ kind: 'big', h, text, ...x });
const C = (h, items, x = {}) => ({ kind: 'cards', h, items, ...x });
const T = (h, items, x = {}) => ({ kind: 'tiles', h, items, ...x });
const DD = (h, dos, donts, x = {}) => ({ kind: 'dodont', h, dos, donts, ...x });
const R = (h, items, x = {}) => ({ kind: 'rules', h, items, ...x });
const H = (h, html, x = {}) => ({ kind: 'html', h, html, ...x });

const AMBER = '#9a6a09', RED = '#b3261e', GREEN = '#1f5c33';

export const DECK = {
  docNo: 'KBS-HSE-TRN-IND-001',
  title: 'HSE Induction',
  file: 'KBS-HSE-TRN-IND-001-HSE-Induction',
  sections: [
    {
      title: 'Welcome to Kooboolong',
      icon: 'people',
      about: 'Who we are, what we stand for, and how this induction works.',
      covers: ['How to get through this induction', 'The Kooboolong story', 'Our commitment to health, safety and the environment'],
      slides: [
        ST('How this induction works', [
          'Read each slide, then tap **Next**.',
          'Each section ends with a few questions — true or false, or pick one answer.',
          'You need **every answer right** to pass a section.',
          'Got one wrong? Go back over the section and try again.',
          'At the end, type your name to sign off.',
        ], { icon: 'phone', note: { icon: 'question', label: 'Not sure about something?', text: 'Ask your supervisor before you start work. There are no silly questions in safety.' } }),
        P('The Kooboolong story', [
          ['pin', 'A **Western Australian Indigenous** business, Supply Nation registered, created by **Matthew Hickey**.'],
          ['star', 'An honest, hard-working, high-quality civil construction contractor.'],
          ['people', 'Relationship-based: strong working partnerships build the trust to get the job done right.'],
          ['eye', 'Every project gets personal attention, from planning through to completion.'],
        ], { icon: 'flag', note: { label: 'Why we are here', text: 'To create opportunities for local Indigenous people, through training and mentoring, on important infrastructure projects in Western Australia.' } }),
        C('Our vision and mission', [
          ['Our vision', 'To become one of Western Australia’s most reputable contractors, while keeping the values the company was founded on.', GREEN, 'eye'],
          ['Our mission', 'To strive for excellence and give the best value in our services — delivering every client’s project in the most productive and effective way.', AMBER, 'target'],
        ], { icon: 'target' }),
        P('Our people are our strength', [
          ['people', 'From top to bottom, everyone shares the responsibility for finishing the job well.'],
          ['search', 'A keen eye for detail. Accommodating, accountable and adaptable.'],
          ['shield', 'Skilled and trained, and acting with integrity.'],
          ['wrench', 'Well-maintained equipment — and health and safety first, at all times.'],
        ], { icon: 'people', note: { label: 'What clients get', text: 'A wide range of equipment for hire, fast mobilisation to any site, experienced people and supervision, and in-house mechanical support.' } }),
        BIG('Our commitment', 'Work health and safety comes first. Always.', {
          icon: 'shield',
          bigIcon: 'shield',
          sub: 'Matt Hickey, Director',
          items: [
            'Incidents and injuries are **preventable**.',
            'Each of us is accountable for our own health and safety — and each other’s.',
            'We do not tolerate unsafe practices or conditions.',
            'We identify, assess and manage hazards.',
            'We keep improving how we work.',
          ],
        }),
        T('What we are focused on', [
          ['shield', 'HSE comes **before productivity**'],
          ['clipboard', 'Checks out in the field', 'Training, competency and fatal risks.'],
          ['search', 'Investigating properly', 'And sharing what we learn.'],
          ['talk', 'Leaders in the field', 'Talking with the crew.'],
          ['star', 'Golden Rules', 'That everyone follows.'],
          ['cycle', 'A sound system', 'Our HSE integrated management system.'],
        ], { icon: 'target' }),
        P('Keeping safety front of mind', [
          ['doc', 'Our standards set the **minimum controls** for the most common risks.'],
          ['search', 'Every project then works out what more its own risks need.'],
          ['talk', 'We talk about it every day: prestart meetings, toolbox talks, leaders discussing the risks of the job in the field.'],
        ], { icon: 'eye', note: { label: 'The aim', text: 'No serious incidents — for our people, our company or our clients.' } }),
      ],
      questions: QUESTIONS[0],
    },
    {
      title: 'Our values and how we behave',
      icon: 'heart',
      about: 'What Kooboolong stands for, and what is expected of you — at work and away.',
      covers: ['Our shared values', 'The Code of Conduct and Integrity', 'Bullying, the media, and working away'],
      slides: [
        C('Our shared values', [
          ['Safety', 'Nothing is so important that it can’t be done safely.', GREEN, 'shield'],
          ['Family', 'Look out for your mates and yourself, so everyone goes home safe.', GREEN, 'heart'],
          ['Integrity', '“We do what we say.” Take responsibility and be accountable.', GREEN, 'scale'],
          ['Empowerment', 'The people in the field know the job best. Your input matters.', GREEN, 'megaphone'],
          ['Respect', 'Openness, trust, teamwork and diversity.', GREEN, 'people'],
        ], { icon: 'heart', kick: 'Nine values · the first five', hero: false }),
        C('Our shared values', [
          ['Enthusiasm', 'Lead the way. It builds confidence and a healthy safety culture.', AMBER, 'star'],
          ['Simplicity', 'Put our effort into the things that matter most.', AMBER, 'target'],
          ['Generate ideas', 'Be part of decisions. Bring ideas that make us better.', AMBER, 'bulb'],
          ['Commitment to people', 'We trust and respect people, and back their development.', AMBER, 'person'],
        ], { icon: 'heart', kick: 'Nine values · the other four' }),
        P('Code of Conduct and Integrity', [
          'The Code is built on our values. It is how we do business.',
          '**Integrity means doing what is right** — every time.',
          'It covers how you act towards the company, each other, customers, suppliers, partners and government.',
          'When you act with integrity, it reflects well on all of us.',
        ], { icon: 'scale' }),
        P('Your part in the Code', [
          ['clipboard', 'Following the Code is a **condition of your employment**.'],
          ['book', 'Know it, and behave in line with it.'],
          ['megaphone', '**Speak up** if you see conduct that might breach the Code or company policy.'],
          ['people', 'Cooperate with any investigation or inquiry.'],
        ], { icon: 'book', note: { label: 'Managers', text: 'Lead with integrity, know the Code, and help anyone with a question — or point them to someone who can.' } }),
        P('Bullying and harassment', [
          'Everyone has the right to work without harassment, violence or bullying.',
          'If it happens to you, report it to your **Supervisor, General Manager or Director**.',
          'Complaints are kept confidential and investigated promptly.',
        ], { icon: 'hand', tone: 'stop', note: { tone: 'stop', label: 'Not tolerated', text: 'Anyone who breaches this policy faces disciplinary action — up to and including termination.' } }),
        DD('The media and social media', [
          'Send every enquiry from the media or the public to the **Managing Director**.',
          'Keep it confidential if there is an emergency or an issue in the business.',
        ], [
          'Comment to the media about an emergency or a crisis.',
          'Post work photos, videos or comments on social media without the Managing Director’s approval.',
        ], { icon: ['megaphone', 'nocamera'] }),
        P('Working away', [
          'When you live and work away, what you do reflects on **you and on Kooboolong**.',
          'We are proud of our reputation and our image.',
          'Help us keep it: promote a good image wherever you are.',
        ], { icon: 'suitcase' }),
        P('What we expect of you', [
          ['bed', 'Be **fit for work** every day, and get enough sleep.'],
          ['can', 'Drink and act responsibly: **mid-strength (3.5%) only, no more than 4 cans a day**.'],
          ['people', 'Treat everyone with courtesy and respect.'],
          ['talk', 'No swearing in public places.'],
          ['home', 'Respect all the rules at any accommodation provided.'],
        ], { icon: 'check', kick: 'When you work away · 1 of 2' }),
        P('What we expect of you', [
          ['shirt', 'Keep yourself and your Kooboolong uniform clean and tidy.'],
          ['broom', 'Keep vehicles, property and sites clean and tidy.'],
          ['ban', '**Never drive a company vehicle if you have had any alcohol.**'],
          ['ute', 'Drive safely and within the law, always.'],
          ['heart', 'Live our values of Safety and Family.'],
        ], { icon: 'check', kick: 'When you work away · 2 of 2' }),
      ],
      questions: QUESTIONS[1],
    },
    {
      title: 'The law and who is responsible',
      icon: 'scale',
      about: 'What the law asks of Kooboolong, what it asks of you, and the system we run to meet it.',
      covers: ['Kooboolong’s duties', 'Your duties', 'Our HSE management system'],
      slides: [
        P('What Kooboolong must do', [
          ['shield', 'Provide and maintain a **safe worksite, plant and equipment**, as far as practicable.'],
          ['book', 'Give you information, instruction, training and supervision.'],
          ['talk', 'Consult and cooperate with workers on health and safety.'],
          ['hardhat', 'Provide personal protective equipment.'],
        ], { icon: 'scale', lead: 'Under work health and safety law, the company must:' }),
        P('What you must do', [
          ['person', 'Take care of your **own** safety and health at work.'],
          ['people', 'Not put anyone else at risk — by what you do, or what you fail to do.'],
          ['check', 'Cooperate with Kooboolong so it can meet its obligations.'],
        ], { icon: 'person', lead: 'The law puts duties on you as well:', note: { tone: 'warn', label: 'Remember', text: 'These are legal duties. They apply to every worker, on every site.' } }),
        P('We are all responsible', [
          '**No business objective** takes priority over health, safety and the environment.',
          'Each of us is accountable — and empowered — to protect ourselves, our workmates, the public and the environment.',
          'Managers and field supervisors give visible leadership and the resources to work safely.',
          'Everyone, **visitors included**, follows our HSE standards and procedures at all times.',
        ], { icon: 'people' }),
        H('Our HSE management system', SYSTEM, { icon: 'cycle', hero: false, lead: 'Fifteen parts, on one cycle that never stops:' }),
      ],
      questions: QUESTIONS[2],
    },
    {
      title: 'Hazards and risk',
      icon: 'alert',
      about: 'How to spot what can hurt you, work out how serious it is, and do something about it.',
      covers: ['Hazard and risk — the difference', 'The risk matrix and the hierarchy of controls', 'The hazards of our work', 'When to stop the job'],
      slides: [
        C('Hazard or risk?', [
          ['A hazard', 'A source of danger: a condition or situation at work that could cause injury, harm to health, or damage.', RED, 'alert'],
          ['A risk', 'The chance that the hazard actually causes that injury, harm or loss.', AMBER, 'gauge'],
        ], { icon: ['ladder', 'slip'], note: { label: 'Example', text: 'Mud on a machine’s ladder is the hazard. Slipping off it is the risk.' } }),
        R('Three steps, every time', [
          [1, 'Identify the hazard', '', 'search'],
          [2, 'Assess the risk', '', 'gauge'],
          [3, 'Control it', '', 'shield'],
        ], { icon: 'search', note: { tone: 'warn', label: 'Miss a step and the rest fails', text: 'If you don’t identify the hazard, you won’t assess the risk. If you don’t assess the risk, you won’t work out the control.' } }),
        P('Before anything new comes on site', [
          'Any new **machine, task, chemical or process** is assessed before it is brought in.',
          'The aim: it must not harm people or the environment.',
          'The assessment also shows what training, communication or changes are needed first.',
        ], { icon: 'package' }),
        P('Rating a risk', [
          ['clock', '**Likelihood** — how likely is it to happen? Judge it as if no controls were in place: the worst case.'],
          ['alert', '**Consequence** — how bad would it be if it did?'],
          ['grid', 'Put the two together on the risk matrix to get the **risk level**.'],
          ['cycle', 'Risks change as the job changes. Look again when it does.'],
        ], { icon: 'gauge' }),
        C('How likely?', [
          ['Almost certain', 'About once a week.'],
          ['Likely', 'Between once a week and once a month.'],
          ['Possible', 'Between once a month and once a year.'],
          ['Unlikely', 'Between once a year and once in 10 years.'],
          ['Rare', 'About once in 100 years.'],
        ], { icon: 'clock', lead: '**Likelihood** — how often could it happen?' }),
        C('How bad?', [
          ['Minimal', 'No injury. Minimal environmental impact. Loss under $1k.', '#2e7d4f'],
          ['Minor', 'First aid treatment. Environmental impact under a month. Loss $1k–$20k.', '#2e7d4f'],
          ['Moderate', 'Medical treatment. Environmental impact of 1–6 months. Loss $20k–$50k.', '#a8860c'],
          ['Major', 'Lost time injury. Environmental impact of 6–12 months. Loss $50k–$1m.', '#d2691e'],
          ['Catastrophic', 'Fatality or permanent disability. Permanent environmental impact. Loss over $1m.', '#b3261e'],
        ], { icon: 'alert', hero: false, lead: '**Consequence** — how bad would it be?' }),
        H('The risk matrix', MATRIX, { icon: 'grid', hero: false, lead: 'Find the row for how likely and the column for how bad. Where they meet is the risk level.', note: { label: 'Reading it', text: 'The higher the number, the more has to be done before the work goes on.' } }),
        H('The hierarchy of controls', PYRAMID, { icon: 'pyramid', hero: false, lead: 'Start at the top. Only move down when the one above cannot be done.' }),
        T('Our major risks', [
          ['ute', 'Vehicles and travel'],
          ['terrain', 'Ergonomics', 'Uneven and rough ground.'],
          ['liftbox', 'Manual handling'],
          ['sun', 'Heat stress'],
          ['alone', 'Working in isolation'],
          ['learner', 'New operators'],
          ['book', 'Not following the Golden Rules and procedures'],
        ], { icon: 'alert' }),
        T('Hazards you can see', [
          ['broom', 'Untidy housekeeping'],
          ['gear', 'Missing machine guarding'],
          ['ladder', 'Broken or damaged ladders'],
          ['ute', 'Damaged vehicles'],
          ['bulb', 'Blown or missing lights'],
        ], { icon: 'eye', note: { label: 'See it?', text: 'Fix it or report it. Don’t leave it for the next person.' } }),
        T('Around plant and equipment', [
          ['flame', 'Hot parts', 'Often unguarded.'],
          ['ladder', 'Mud on ladders'],
          ['droplet', 'High-pressure hoses'],
          ['wind', 'Noise and dust'],
          ['slip', 'Slips, trips and falls'],
          ['people', 'An inexperienced crew'],
        ], { icon: 'digger', lead: 'Operating plant is not a hazard in itself — but it puts you among these:' }),
        T('Out in the field', [
          ['ute', 'Light vehicles and driving'],
          ['digger', 'Surface mobile equipment'],
          ['gear', 'Unguarded hot and moving parts'],
          ['mask', 'Fibrous materials and dust'],
          ['bug', 'Insect and snake bites'],
          ['pulse', 'Ross River virus'],
          ['sun', 'Sun, heat exhaustion and the cold'],
        ], { icon: 'terrain' }),
        DD('Things we must do', [
          'Clean up after the job, and stack and store things properly.',
          'Follow the safe work procedure.',
          'Hold the right licence or competency.',
          'Keep guards in place and barricade hazardous areas.',
          'Put up warning signs.',
        ], [
          'Walk away from a hazard. Fix it, report it, or tag it out.',
        ], { icon: 'clipboard', doLabel: 'Always', dontLabel: 'Never', note: { tone: 'warn', text: '**The standard you walk past is the standard you accept.**' } }),
        BIG('If the job feels unsafe', 'STOP.', {
          icon: 'hand',
          bigIcon: 'hand',
          tone: 'stop',
          hero: false,
          sub: 'Then find a safer way — together.',
          items: [
            ['talk', 'Talk it over with your supervisor and your workmates. Together you can find a safer way.'],
            ['clipboard', 'Go back over your **Job Risk Assessment**.'],
            ['back', 'If things are not going to plan: stop, and re-start your day.'],
          ],
        }),
      ],
      questions: QUESTIONS[3],
    },
    {
      title: 'Reporting and Kooboolong IMS',
      icon: 'report',
      about: 'What to report, who to tell, and the app you do it in.',
      covers: ['What must be reported, and when', 'Kooboolong IMS — the app you are using now', 'How we talk about safety'],
      slides: [
        P('What do you report?', [
          ['report', '**Every hazard, near miss and incident** — straight away.'],
          ['person', 'Tell your direct Supervisor or the Operations Manager.'],
          ['call', 'Incidents also go immediately to the client, and to **Matt Hickey or Greg Scott**.'],
        ], { icon: 'report', note: { tone: 'warn', label: 'No such thing as too small', text: 'A near miss reported today is the injury that does not happen tomorrow.' } }),
        P('Kooboolong IMS', [
          'It is the app you are using **right now**.',
          'It is where Kooboolong keeps its safety, compliance and site records.',
          'You sign in with the email address the office has for you.',
          'Add it to your phone’s home screen, so it opens like any other app.',
        ], { icon: 'phone', lead: 'Our integrated management system — on your phone.' }),
        C('What you do in the app', [
          ['Hazards & incidents', 'Report a hazard, near miss or incident, with photos.', GREEN, 'report'],
          ['Site sign-in', 'Sign in when you arrive on site, and out when you leave.', GREEN, 'gate'],
          ['Sign on to the prestart', 'Put your name to the day’s prestart meeting.', GREEN, 'pen'],
          ['Sign on to a SWMS', 'Read the safe work method statement and sign on to it.', GREEN, 'doc'],
          ['Policies & procedures', 'Read the ones sent to you, and sign that you have.', GREEN, 'book'],
        ], { icon: 'phone', hero: false }),
        C('Also in the app', [
          ['Chemicals & SDS', 'The chemicals on your site, and the Safety Data Sheet for each.', AMBER, 'flask'],
          ['Emergency plan', 'Your site’s emergency plan and muster point.', AMBER, 'muster'],
          ['Messages for you', 'News and messages from the office.', AMBER, 'mail'],
          ['My details', 'Your contact details, who to call in an emergency, and your tickets.', AMBER, 'id'],
        ], { icon: 'phone' }),
        ST('Reporting in the app', [
          'Open Kooboolong IMS and go to **Hazards & incidents**.',
          'Choose what it is: a hazard, a near miss or an incident.',
          'Say what happened and where. Add a photo if you can.',
          'Send it. No signal? It is kept on your phone and goes when you are back in range.',
          '**Tell your supervisor straight away as well.**',
        ], { icon: 'camera' }),
        P('How we talk about safety', [
          ['sun', '**Prestart meeting** — every morning before the shift, with the client.'],
          ['talk', '**Toolbox meeting** — every fortnight in each workgroup: hazards and incidents.'],
          ['people', '**Client safety meetings** — contract and HSE issues.'],
          ['calendar', 'The weekly managers’ meeting.'],
          ['board', 'The HSE notice board.'],
          ['mail', '**Messages** in Kooboolong IMS.'],
        ], { icon: 'talk' }),
      ],
      questions: QUESTIONS[4],
    },
    {
      title: 'Fit for work',
      icon: 'pulse',
      about: 'Turning up in a state to work safely — alcohol and drugs, fatigue, your health.',
      covers: ['Alcohol, drugs and testing', 'Fatigue', 'Mental health, illness and smoking'],
      slides: [
        P('Fit for work', [
          'Kooboolong is committed to a safe and productive workplace for every employee and visitor.',
          'Someone affected by **alcohol, drugs, fatigue or a medical condition** puts their own safety at risk — and everyone else’s.',
          'Being fit for work is your responsibility, every shift.',
        ], { icon: 'pulse' }),
        BIG('The alcohol rule', 'Mid-strength only (3.5%). No more than 4 cans a day.', {
          icon: 'can',
          hero: false,
          mid: CANS,
          items: [
            'Bring anything stronger than 3.5% onto site and you are **in breach of company procedure** — you could lose your job.',
            'Site rules apply too, including any rule against drinking in local townships.',
            'Never drive a company vehicle after any alcohol.',
          ],
        }),
        C('Drug and alcohol testing', [
          ['Random testing', 'Unannounced — before, during or just after work. Names are picked at random. The aim is to test everyone at least **twice a year**, as close to the start of shift as possible.', GREEN, 'search'],
          ['For-cause testing', 'After a significant incident: a vehicle incident, an injury treated by a doctor, property damage, a reportable near miss, or aggressive, erratic or dangerous behaviour.', AMBER, 'alert'],
        ], { icon: 'clipboard' }),
        ST('The breath test', [
          'Test yourself first. If it shows a reading, **do not come to work** that shift.',
          'If you are selected, blow into the unit as instructed — at prestart or before the shift.',
          'A fail is tested again after **20 minutes**.',
          'Any reading above **0.00%** on the retest is recorded as a positive.',
          'On a positive you cannot return to work, and your vehicle stays where it is.',
        ], { icon: 'gauge' }),
        BIG('Refusing a test', 'A refusal is treated as a positive result.', {
          icon: 'ban',
          tone: 'stop',
          items: [
            'It is dealt with under the Fitness for Work procedures.',
            'Continuing to refuse is treated like any other refusal to follow Kooboolong and client policy.',
          ],
        }),
        P('Fatigue', [
          'Fatigue is losing the alertness you need to work safely.',
          'It comes from too little or poor sleep, working when you would normally be asleep, or hard physical or mental work.',
          'What adds to it: shift length and rosters, night shift, the type of work, commuting, fly-in fly-out, and heat.',
        ], { icon: 'bed' }),
        P('Fatigue — the rules', [
          ['clock', 'Maximum working hours and minimum breaks are set, and enforced.'],
          ['talk', '**Tell your supervisor if you feel fatigued.**'],
          ['cup', 'A shift that runs long gets extra breaks.'],
          ['alert', 'A shift of **14 hours or more** needs a risk assessment and approval first.'],
          ['ban', 'No other job while you are on a scheduled roster.'],
        ], { icon: 'clock' }),
        T('Fatigue — what you can do', [
          ['bed', 'Get a good night’s sleep'],
          ['meal', 'Eat proper meals'],
          ['cup', 'Take your breaks'],
          ['calendar', 'Plan and organise your work', 'And learn to say no.'],
          ['cycle', 'Rotate jobs where you can'],
          ['pulse', 'Exercise, and keep up a hobby'],
        ], { icon: 'bed' }),
        P('Mental health and wellbeing', [
          'Good mental health means you can cope with the normal stresses of life, work well, and be part of your community.',
          'Every year Kooboolong runs an awareness program on anxiety, depression, anger, bipolar disorder, substance abuse and psychosocial hazards.',
        ], { icon: 'mind', note: { icon: 'talk', label: 'Not travelling well?', text: 'Talk to your supervisor. Looking out for each other includes this.' } }),
        DD('If you are sick', [
          'Tell your supervisor if you have a fever, a cough, trouble breathing or a respiratory illness.',
          'Stay home when you are sick.',
          'Wash your hands often — soap and water for 20 seconds.',
          'Cover your cough or sneeze.',
          'See your doctor if you are worried.',
        ], [
          'Come to work sick and pass it on to the crew.',
        ], { icon: 'thermo' }),
        P('Smoking and vaping', [
          'Not in any vehicle that carries employees.',
          'Not in smoko huts, dining rooms or crib rooms.',
          'Not in enclosed buildings or structures.',
          '**Never** near anything flammable or explosive.',
        ], { icon: 'nosmoke', hero: false, pre: FIVE_M, note: { label: 'Where, then?', text: 'In the designated smoking area only.' } }),
      ],
      questions: QUESTIONS[5],
    },
    {
      title: 'The Golden Rules, isolation and tags',
      icon: 'star',
      about: 'The rules that keep people alive, and how we lock out and tag plant.',
      covers: ['The HSE Golden Rules', 'Isolating plant and equipment', 'Out of Service tags and Personal Danger tags'],
      slides: [
        BIG('The HSE Golden Rules', 'They are about how we act — all of the time.', {
          icon: 'star',
          bigIcon: 'star',
          sub: 'In every operation and every activity. No exceptions, no shortcuts.',
          items: ['Break one and you put a life at risk — yours or a workmate’s.', 'They apply to all of us, on every job.'],
        }),
        R('The Golden Rules', [
          [1, 'Licensed and authorised', 'I do not operate mobile plant unless I hold the correct, current licence, have been assessed (VOC) and am authorised. I obey all road, company and client rules.', 'licence'],
          [2, 'No driving at night', 'I do not drive at night unless the Field Supervisor or the client has approved it. Night-shift project work is acceptable.', 'moon'],
          [3, 'Vehicle monitoring', 'On MRL sites I do not tamper with the IVMS, speed, or leave the geo-fence. Breaches bring warnings; sustained speeding more than 30 km/h over is investigated and could end my employment.', 'tracker'],
        ], { icon: 'star', kick: 'Rules 1 to 3 of 11', hero: false }),
        R('The Golden Rules', [
          [4, 'Isolate first', 'Before I work on any plant or equipment I isolate and de-energise it. Servicing a light vehicle needs an Out of Service tag.', 'lock'],
          [5, 'Working at height', 'I am trained before I work at height. Where I could fall from one level to another, I use fall protection and fill in the Permit to Work.', 'height'],
          [6, 'Suspended loads', 'I never stand, walk or work under a suspended load.', 'load'],
        ], { icon: 'star', kick: 'Rules 4 to 6 of 11', hero: false }),
        R('The Golden Rules', [
          [7, 'Report everything', 'I report every incident, event, damage and near miss to my Fielder, Field Supervisor, General Manager or Director.', 'report'],
          [8, 'Fit for work', 'I obey the Fitness for Work standards.', 'pulse'],
          [9, 'No mobile phone', 'I do not use a mobile phone while driving, operating plant, or doing earthworks tasks.', 'nophone'],
        ], { icon: 'star', kick: 'Rules 7 to 9 of 11' }),
        R('The Golden Rules', [
          [10, 'Look after each other', 'Health and safety is a team game. We all want to go home to our families.', 'people'],
          [11, 'Smoking', 'I smoke only in designated areas — never in plant or equipment.', 'smoke'],
        ], { icon: 'star', kick: 'Rules 10 and 11 of 11' }),
        P('When do you isolate?', [
          'Isolation stops injuries from an **uncontrolled release of energy**.',
          'Isolate for maintenance, commissioning, installation, inspection, testing and cleaning.',
          'Isolating means **stopping the flow of energy** and fitting a **hard barrier** so it stays stopped.',
        ], { icon: ['bolt', 'lock'] }),
        ST('The isolation process', [
          'Identify and assess every energy source that could affect the work.',
          'Stop the flow of energy from all of them.',
          'Fit a hard barrier at each point.',
          'Padlock and tag each isolation point.',
          'Prove the isolation works, and cannot be undone by accident.',
          'In any doubt, get help.',
        ], { icon: 'lock', note: { tone: 'stop', text: 'Only **trained and authorised** people isolate.' } }),
        H('Out of Service tag', OOS_TAG, { icon: 'tag', tone: 'warn', hero: false, items: [
          'The plant is **damaged, faulty or unsafe**. It must not be operated.',
          'Fit it to the main isolation point.',
          'Only supervisors and maintenance people remove it.',
          'It has no time limit — it can stay on past the end of the shift.',
          'It is not a substitute for a Personal Danger tag.',
        ] }),
        H('Personal Danger tag', DANGER_TAG, { icon: 'tag', tone: 'stop', hero: false, items: [
          'It protects **you**, personally. You fit your own and you remove your own.',
          'The equipment is isolated and padlocked, with your tag on the lock.',
          '**Never operate** anything carrying a Danger tag.',
          '**Never remove someone else’s tag.** It is forbidden.',
          'Job done: take your tag off and destroy it. Shift over and the job unfinished: fit an Out of Service tag.',
        ] }),
      ],
      questions: QUESTIONS[6],
    },
    {
      title: 'Driving and vehicles',
      icon: 'ute',
      about: 'Vehicles and travel are one of our biggest risks. This is how we drive.',
      covers: ['The hazards on the road', 'Speed limits', 'Staying in control and staying awake', 'Tickets and licences'],
      slides: [
        T('Driving hazards', [
          ['gauge', 'Speeding'],
          ['road', 'Slippery roads, loose gravel, mud and oil'],
          ['sun', 'Bad weather and sun glare'],
          ['paw', 'Livestock and pedestrians'],
          ['wrench', 'Mechanical failure'],
          ['route', 'No Journey Management Plan'],
        ], { icon: 'road' }),
        H('Speed limits', SPEEDS, { icon: 'gauge', items: ['These are limits, not targets. Drive to the conditions.', 'Stay within the posted limit wherever one is lower.'], note: { tone: 'warn', text: 'Obey the law. **You pay the fines.**' } }),
        P('Driving skills', [
          ['licence', 'Hold a current licence for the vehicle you are driving.'],
          ['eye', 'Look ahead and check your mirrors often.'],
          ['wheel', 'Both hands on the wheel. Keep a safe distance.'],
          ['next', 'Indicate well before you turn.'],
          ['search', 'Overtake only when you can see clearly.'],
          ['road', 'Keep left. Assume nothing. Be courteous and patient.'],
        ], { icon: 'wheel' }),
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
        ], { icon: 'wheel', dontLabel: 'Avoid' }),
        P('Don’t fall asleep at the wheel', [
          ['bed', 'Get plenty of sleep before you set out.'],
          ['clock', '**Stop every two hours** for a drink or a short walk, as your Journey Management Plan says.'],
          ['alert', '**Drowsy? Stop immediately** and have a nap.'],
          ['people', 'With a passenger, swap drivers every hour.'],
          ['wind', 'Fresh air and the radio help — they do not replace rest.'],
          ['ban', 'No alcohol or medication before or during the trip.'],
        ], { icon: 'bed' }),
        P('Tickets and licences', [
          ['licence', 'You must hold the right **licence or ticket** to drive a vehicle or operate a machine.'],
          ['talk', '**Lost your licence? Tell your supervisor.** Management must know.'],
          ['calendar', 'Licences are checked every three months.'],
          ['truck', 'Secure your load.'],
        ], { icon: 'licence', note: { icon: 'id', label: 'Your tickets in the app', text: 'The tickets Kooboolong holds for you are under **My details** in Kooboolong IMS. If one is missing or out of date, send the new one from there.' } }),
      ],
      questions: QUESTIONS[7],
    },
    {
      title: 'PPE and looking after your body',
      icon: 'hardhat',
      about: 'The gear that protects you, and the two things that injure people most: lifting and heat.',
      covers: ['Personal protective equipment', 'Respirators and hearing protection', 'Manual handling', 'Heat stress'],
      slides: [
        P('Personal protective equipment', [
          ['package', 'PPE is **supplied by the company**.'],
          ['clock', 'Wear it on site **at all times**.'],
          ['check', 'Keep it clean, in good condition, and worn correctly.'],
          ['vest', 'A hi-vis vest is worn at all times in the yard — staff and visitors.'],
          ['person', 'Need a replacement? See the Field Supervisor.'],
        ], { icon: 'hardhat', note: { icon: 'question', label: 'Not sure how to use it?', text: 'Ask your supervisor, Senior Fielder or Fielder.' } }),
        H('What you may need', PPE, { icon: 'vest', hero: false, lead: 'The job decides the PPE. Sites show what is mandatory at the entry.' }),
        T('Respirators', [
          ['mask', 'Disposable', 'Thrown away straight after use.'],
          ['mask', 'Reusable half mask'],
          ['mask', 'Reusable full face'],
        ], { icon: 'mask', three: true, lead: 'They protect you from airborne viruses, toxic dust, and harmful gases and vapours. Three kinds of air-purifying respirator:', note: { tone: 'warn', label: 'P2 dust mask', text: 'You must be **clean shaven** to wear one.' } }),
        P('Where NOT to use an air-purifying respirator', [
          'Where the oxygen is not at the normal 20.9%.',
          'Where escape is limited, or ventilation is poor.',
          'In manholes, vaults, silos, sewers and the like.',
          'Where there may be unknown gases — carbon monoxide, hydrogen sulphide, methane.',
        ], { icon: 'manhole', tone: 'stop', note: { tone: 'stop', label: 'Danger', text: '**Never use an air-purifying respirator in a confined space.**' } }),
        ST('Checking your earplugs fit', [
          'Both ears open — listen to the noise around you.',
          'Plug your right ear — listen again.',
          'Plug both ears — listen again.',
        ], { icon: 'ear', note: { label: 'What you should hear', text: 'It gets clearly quieter at each step. If it doesn’t, take the plug out and fit it again.' } }),
        P('Manual handling', [
          'Manual handling injuries are **the most common injury** at work.',
          'It is any lifting, lowering, pushing, pulling, carrying or holding.',
        ], { icon: 'liftbox', note: { icon: 'question', label: 'Before you lift, ask', text: 'Can I lift this safely on my own? Do I need a trolley or other aid? Is it an awkward shape? How far, and how high, does it have to go?' } }),
        ST('How to lift', [
          'Get a firm footing, feet apart.',
          'Bend your **knees** — not your waist.',
          'Tighten your stomach muscles.',
          'Lift with your **legs**.',
          'Keep the load close to your body.',
          'Keep your back upright. Don’t twist.',
        ], { icon: 'liftbox', hero: false, pre: LIFT }),
        P('Heat stress', [
          'Too much heat in the body. It runs from mild heat exhaustion all the way to **death from heat stroke**.',
          'What brings it on: high temperature and humidity, heavy clothing, still air, hard physical work, and heat sources nearby.',
        ], { icon: 'sun', tone: 'warn', hero: false, post: `<p class="lead">In order of severity:</p>${HEAT}` }),
        T('Who is more at risk?', [
          ['droplet', 'Anyone who is dehydrated'],
          ['sun', 'Anyone not yet used to the heat'],
          ['pulse', 'People who are unfit or overweight'],
          ['heart', 'People with heart or circulation problems'],
          ['doctor', 'Age, medical conditions, and some medications or drugs'],
        ], { icon: 'thermo', tone: 'warn' }),
        BIG('Beating the heat', 'Drink ½ a litre of water every ½ hour.', {
          icon: 'bottle',
          bigIcon: 'bottle',
          hero: false,
          items: [
            ['eye', 'Keep an eye on yourself, your mates and the conditions.'],
            ['cup', 'Take frequent rest breaks, in the shade.'],
            ['clock', 'Move the hard work to the cooler part of the day.'],
            ['wind', 'Get air moving where you can.'],
            ['calendar', 'Give your body time to get used to the heat.'],
          ],
        }),
      ],
      questions: QUESTIONS[8],
    },
    {
      title: 'High-risk work',
      icon: 'height',
      about: 'Height, lifting gear, chemicals, electricity — and the signs that warn you.',
      covers: ['Working at height and dropped objects', 'Lifting equipment', 'Hazardous substances and electrical gear', 'Safety signs and site rules'],
      slides: [
        P('Working at height', [
          'On plant or a structure that is off the ground.',
          'Near an edge you could fall over.',
          'On or near a slippery, sloping or unstable surface.',
        ], { icon: 'height', lead: 'You are at risk of a fall when you are:', note: { tone: 'stop', label: 'Before you go up', text: 'A nationally accredited working-at-heights course — for you **and the standby person** — and a Permit to Work.' } }),
        P('Why people fall', [
          'No harness — or the wrong one, or worn wrongly.',
          'No accredited training.',
          'Not enough of the right equipment.',
          'Poor planning and no job assessment.',
          'Unstable elevated work platforms.',
          'Holes, edges, voids, excavations and truck trays left unguarded.',
        ], { icon: 'slip', tone: 'stop' }),
        H('Fall arrest or fall restraint?', FALLS, { icon: 'height', hero: false, note: { label: 'Which is better?', text: 'Restraint. The best fall is the one that never starts.' } }),
        P('Dropped objects', [
          ['alert', 'An object falling from height **can kill**.'],
          ['cone', 'Barricade and sign any area where something could fall.'],
          ['eye', 'Always know what work is going on above you.'],
          ['lock', 'Secure tools and materials so they cannot fall.'],
          ['hardhat', 'Hard hats on, at all times, on the earthworks site.'],
        ], { icon: 'falling', tone: 'stop' }),
        P('Lifting equipment', [
          ['search', '**Check before every use**: kinks, broken wires, wear, damage — slings, chains and shackles.'],
          ['ban', 'No SWL stamped on a shackle? **Don’t use it.**'],
          ['tag', 'Every sling carries its SWL / WLL tag.'],
          ['droplet', 'A wet nylon sling loses 10% of its strength.'],
          ['calendar', 'Slings are colour-tagged every quarter.'],
          ['wrench', 'Defective gear is tagged out and sent for repair or disposal.'],
        ], { icon: 'shackle' }),
        P('Hazardous substances', [
          ['doc', 'Every substance has a **Safety Data Sheet (SDS)**.'],
          ['phone', 'Every SDS is on the site tablet and in **Kooboolong IMS**, under Chemicals & SDS.'],
          ['mask', 'Wear the PPE the SDS calls for.'],
          ['book', 'Be trained before you use it.'],
        ], { icon: 'flask', note: { label: 'What an SDS tells you', text: 'What the substance is, how it can harm you, how to handle and dispose of it safely, and what to do in an emergency — including first aid.' } }),
        H('Electrical gear: test and tag', TAG_COLOURS, { icon: 'plug', hero: false, lead: 'The tag colour shows when it was last tested:', items: [
          'Electrical equipment — the office’s included — is **tested and tagged before use**.',
          'Tag missing or out of date? Fit an Out of Service tag and hand it in.',
          'Faulty equipment is not used: marked Out of Service and removed.',
          'Only qualified people repair, tag or install it, or work near live circuits.',
        ] }),
        H('Safety signs', SIGNS, { icon: 'alert', hero: false, lead: 'Four kinds. The colour and shape tell you which:' }),
        P('Site warning signs and rules', [
          ['alert', 'Warning signs stand on the main access routes. Read them on the way in.'],
          ['cone', 'Park **outside the coned work area**, reversed in.'],
          ['radio', 'Stay out of the working zone around plant. **Radio ahead to the operator** and stay visible.'],
          ['vest', 'Always on: hi-vis long sleeves and long pants, hard hat, safety glasses, hearing protection.'],
          ['gloves', 'As needed: dust mask, and gloves for manual handling.'],
        ], { icon: 'cone' }),
      ],
      questions: QUESTIONS[9],
    },
    {
      title: 'Emergencies, first aid and injuries',
      icon: 'siren',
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
        ], { icon: 'siren', tone: 'stop' }),
        ST('Making the emergency call', [
          'Your name, and where the emergency is.',
          'What has happened — a fire, a vehicle accident.',
          'Whether anyone is hurt, trapped or in danger, and how many.',
          'Whether there is fire, or likely to be.',
          'What help you need.',
        ], { icon: 'call', hero: false, lead: 'Start by saying:', pre: `${CALL}<p class="lead">Then give:</p>`, note: { icon: 'muster', label: 'In the app', text: 'Your site’s emergency plan and muster point are in Kooboolong IMS, under **Emergency plan**. Look at it on your first day.' } }),
        H('Using a fire extinguisher', `<div class="split">${FIRE}<p class="lead">Fire needs three things: <b>heat, fuel and oxygen</b>. Take one away and it goes out.</p></div>${PASS}`, { icon: 'extinguisher', hero: false, note: { tone: 'warn', label: 'First', text: 'Read the label. Use the right extinguisher for the fire.' } }),
        P('First aid', [
          ['clipboard', 'Each site has a **list of its first aiders**.'],
          ['ute', 'First aid kits are in all plant and vehicles.'],
          ['pin', 'First aid kits are at every work area.'],
          ['book', 'First aid training is given where it is required and approved.'],
        ], { icon: 'firstaid' }),
        H('Lightning — the 30/30 rule', THIRTY, { icon: 'bolt', tone: 'warn', lead: 'Count the seconds between the flash and the thunder.' }),
        ST('If you are injured at work', [
          '**Report it** to your supervisor straight away.',
          'Your supervisor goes with you to the doctor or medical centre, if one is available.',
          'Ask the doctor to talk through, with you both, any restrictions and what duties you can do.',
          'Ask the doctor to explain the first medical certificate.',
        ], { icon: 'doctor' }),
        P('Getting you back to work', [
          ['shield', 'You are covered by **workers’ compensation** if you are injured at work.'],
          ['doc', 'The claim form is at the depot office.'],
          ['back', 'A return-to-work program is set up so you are back on normal duties as soon as possible.'],
        ], { icon: 'back', note: { label: 'Alternative duties might be', text: 'Light cleaning, light-vehicle driving, stores and stocktake, office work, training courses, or site safety inspections.' } }),
      ],
      questions: QUESTIONS[10],
    },
    {
      title: 'Environment, housekeeping and leave',
      icon: 'leaf',
      about: 'Looking after the ground we work on, keeping a tidy site, and taking time off.',
      covers: ['Your environmental duty', 'Flora, fauna and heritage', 'Waste, spills and housekeeping', 'Annual and sick leave'],
      slides: [
        P('The environment and the law', [
          'The law puts a duty of care on companies **and on individuals** not to pollute or harm the environment.',
          'Some sites run under an EPA licence, permit or consent. Their conditions are legally binding.',
          'Laws also cover controlled waste, waterways and conservation.',
          'The environmental licence is usually held by the client.',
        ], { icon: ['leaf', 'scale'] }),
        P('Flora, fauna and heritage', [
          'Know the plants and animals on your site that are sensitive or protected — and **keep clear of them**.',
          'Relocate where that is possible, to preserve them.',
          'Know the areas and items of **historical and cultural significance**.',
        ], { icon: ['tree', 'paw', 'landmark'], note: { tone: 'stop', label: 'Found something?', text: 'Stop work, protect it, and report it. Do not move it.' } }),
        H('Waste', flow([['ban', 'Reduce'], ['cycle', 'Reuse'], ['bin', 'Recycle']]), { icon: 'bin', items: [
          'Waste oil, grease, fuel, filters and anything contaminated with hydrocarbons is **disposed of the correct way**.',
          'The aim is to keep the impact on the environment as small as we can.',
        ] }),
        R('Spills', [
          [1, 'Control', 'Stop it at the source.', 'hand'],
          [2, 'Contain', 'Stop it spreading.', 'cone'],
          [3, 'Clean up', 'And dispose of what you used properly.', 'broom'],
          [4, 'Report it', '', 'report'],
        ], { icon: 'spill', tone: 'warn' }),
        P('Housekeeping', [
          ['broom', 'Keep your work area clean and tidy, **during and after** the job.'],
          ['report', 'Fix or report housekeeping hazards.'],
          ['slip', 'Clear away anything someone could slip or trip on.'],
          ['road', 'Keep walkways clear.'],
          ['spill', 'Clean up spills at once.'],
          ['cycle', 'Roll up ropes, cords and hoses and put them away.'],
        ], { icon: 'broom' }),
        C('Taking leave', [
          ['Annual leave', 'Talk to your direct supervisor first. Fill out a leave form. Give it to your field supervisor or manager for approval.', GREEN, 'umbrella'],
          ['Sick leave (full-time employees)', 'Phone your direct supervisor as soon as you can. Fill out a leave form when you are back, and hand it to your supervisor.', AMBER, 'thermo'],
        ], { icon: 'calendar' }),
        BIG('Nearly done', 'One more set of questions, then sign off.', {
          icon: 'check',
          bigIcon: 'pen',
          sub: 'After the questions you type your name to say you have read and understood this induction.',
          items: [
            'Anything you were unsure of — ask your supervisor before you start work.',
            'Your site induction comes next, on site, with your supervisor.',
          ],
        }),
      ],
      questions: QUESTIONS[11],
    },
  ],
};
