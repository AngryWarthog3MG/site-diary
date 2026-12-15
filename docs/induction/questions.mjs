// The questions of the induction (README R198), a set for each section in the order the sections run. They are
// kept apart from the slides so that a change to how a slide LOOKS cannot touch what a person is asked. A change
// here is a change to the induction itself: it is Mitchell's to make, and the slides must still say the answer.
const Q = (q, options, right) => ({ q, options, right });
const TF = (q, answer) => ({ q: `True or false: ${q}`, options: ['True', 'False'], right: answer ? 0 : 1 });

export const QUESTIONS = [
  // Welcome to Kooboolong
  [
    Q('How many answers do you need right to pass a section of this induction?', ['About half', 'Most of them', 'Every one'], 2),
    TF('At Kooboolong, getting the job done quickly comes before health and safety.', false),
    Q('Who is accountable for health and safety at Kooboolong?', ['Only the supervisor', 'Only the Director', 'Every one of us'], 2),
  ],
  // Our values and how we behave
  [
    Q('You are being bullied or harassed at work. What should you do?', ['Put up with it', 'Report it to your Supervisor, General Manager or Director', 'Post about it online'], 1),
    TF('You can post photos or videos of the work site on social media without asking anyone.', false),
    Q('When working away, what is the rule on alcohol?', ['Any drink, as long as you are off shift', 'Mid-strength (3.5%) only, no more than 4 cans a day', 'Full strength, no more than 4 cans a day'], 1),
    TF('Following the Code of Conduct is a condition of your employment.', true),
  ],
  // The law and who is responsible
  [
    TF('Only the company has legal duties for safety — workers have none.', false),
    Q('Which of these is one of YOUR duties under the law?', ['Writing the company’s procedures', 'Taking care of your own safety and not putting others at risk', 'Buying your own machinery'], 1),
    Q('Who must follow Kooboolong’s HSE standards and procedures on site?', ['Employees only', 'Supervisors only', 'Everyone, including visitors'], 2),
  ],
  // Hazards and risk
  [
    Q('What is a hazard?', ['The chance that something goes wrong', 'A source of danger that could cause injury, harm or damage', 'An injury that has already happened'], 1),
    Q('Which control comes FIRST in the hierarchy of controls?', ['PPE', 'Administrative controls', 'Eliminate the hazard'], 2),
    TF('PPE is the first thing to reach for when controlling a hazard.', false),
    Q('You find a hazard you cannot fix yourself. What do you do?', ['Walk past it', 'Report it, or tag it out', 'Leave it for the next shift'], 1),
    Q('You think the job you are doing is unsafe. What do you do?', ['Keep going, carefully', 'Stop, and talk with your supervisor and workmates', 'Finish the job, then mention it'], 1),
  ],
  // Reporting and Kooboolong IMS
  [
    Q('What must be reported?', ['Only injuries', 'Only damage to plant', 'Every hazard, near miss and incident'], 2),
    Q('When do you report an incident?', ['At the end of the week', 'Straight away', 'At the next toolbox meeting'], 1),
    Q('Where can you report a hazard yourself?', ['In Kooboolong IMS — and tell your supervisor as well', 'On social media', 'You can’t — only supervisors report'], 0),
    TF('The Safety Data Sheets for the chemicals on your site can be opened in Kooboolong IMS.', true),
  ],
  // Fit for work
  [
    Q('What is the alcohol rule?', ['Full strength, 2 cans a day', 'Mid-strength (3.5%) only, no more than 4 cans a day', 'Any strength, no more than 4 cans a day'], 1),
    Q('You refuse a drug and alcohol test. How is that treated?', ['Nothing happens', 'As a positive result', 'You are tested the following week instead'], 1),
    Q('Your first breath test fails. What happens next?', ['You are tested again after 20 minutes', 'You are tested again tomorrow', 'Nothing — it is ignored'], 0),
    TF('If you feel fatigued, you should tell your supervisor.', true),
    Q('How close to an office, workshop or vehicle may you smoke or vape?', ['Right outside the door', 'No closer than 5 metres', 'No closer than 1 metre'], 1),
  ],
  // The Golden Rules, isolation and tags
  [
    Q('When may you operate mobile plant?', ['Whenever the usual operator is busy', 'Only when you are licensed, assessed (VOC) and authorised', 'After watching someone else do it'], 1),
    TF('It is acceptable to walk under a suspended load if you are quick.', false),
    Q('Before working on plant or equipment you must…', ['Isolate and de-energise it', 'Leave it running so you can hear it', 'Just tell a workmate'], 0),
    Q('A machine has an Out of Service tag on it. May you operate it?', ['Yes, if you are careful', 'No — never', 'Yes, for a short job'], 1),
    Q('Who may remove your Personal Danger tag?', ['Your supervisor', 'Anyone, once the job looks finished', 'Only you'], 2),
  ],
  // Driving and vehicles
  [
    Q('What is the most you may drive on a gravel road?', ['110 km/h', '100 km/h', '80 km/h'], 2),
    Q('What is the most you may drive when towing a trailer?', ['80 km/h', '100 km/h', '110 km/h'], 1),
    Q('On a long drive, how often should you stop for a break?', ['Every two hours', 'Every four hours', 'Only when you arrive'], 0),
    Q('You feel drowsy while driving. What do you do?', ['Turn the radio up and keep going', 'Stop immediately and have a nap', 'Speed up to get there sooner'], 1),
    TF('If you lose your driver’s licence, you must tell your supervisor.', true),
  ],
  // PPE and looking after your body
  [
    Q('When must PPE be worn on site?', ['Only when the supervisor is watching', 'At all times', 'Only in the afternoon'], 1),
    TF('An air-purifying respirator can be used in a confined space.', false),
    Q('What is the right way to lift a load?', ['Bend at the waist with straight legs', 'Bend your knees, keep the load close, lift with your legs', 'Twist as you lift to save time'], 1),
    Q('Which is the most serious form of heat stress?', ['Heat rash', 'Heat cramps', 'Heat stroke'], 2),
    Q('How much water should you drink in the heat?', ['A cup at smoko', 'Half a litre every half hour', 'Only when you feel thirsty'], 1),
  ],
  // High-risk work
  [
    Q('Who needs accredited working-at-heights training?', ['Only the person in the harness', 'Everyone working at height, including the standby person', 'Nobody, if they are careful'], 1),
    Q('What does fall restraint do?', ['Stops you reaching the edge at all', 'Catches you after you have fallen', 'Holds your tools'], 0),
    TF('A shackle with no SWL stamped on it can still be used.', false),
    Q('Where do you find the Safety Data Sheet for a chemical on your site?', ['In Kooboolong IMS, under Chemicals & SDS', 'You guess from the label', 'They are not kept'], 0),
    Q('A blue circle sign with a white symbol means…', ['You must do this — usually wear PPE', 'An emergency exit', 'A hazard is nearby'], 0),
    Q('You need to walk up to a machine that is working. What do you do first?', ['Walk up from behind it', 'Radio ahead to the operator and stay visible', 'Wave from the blind side'], 1),
  ],
  // Emergencies, first aid and injuries
  [
    Q('What is the first thing to do in an emergency?', ['Film it on your phone', 'Make sure you and the people near you are safe, then report it', 'Carry on working'], 1),
    Q('In P.A.S.S., what does the P stand for?', ['Push the door open', 'Pull the pin', 'Phone the office'], 1),
    Q('Thunder comes 20 seconds after the lightning. What do you do?', ['Keep working', 'Take cover', 'Wait and count the next one'], 1),
    Q('After the last lightning or thunder, how long do you stay under cover?', ['5 minutes', '15 minutes', '30 minutes'], 2),
    TF('You are covered by workers’ compensation if you are injured at work.', true),
  ],
  // Environment, housekeeping and leave
  [
    Q('You spill fuel. What is the right order?', ['Report it, then walk away', 'Control, contain, clean up, report', 'Cover it with dirt and carry on'], 1),
    TF('Only the company can be held responsible for harming the environment — not individuals.', false),
    Q('You uncover what looks like a cultural artefact. What do you do?', ['Keep digging', 'Stop work, protect it and report it', 'Take it home'], 1),
    Q('You are sick and cannot come to work. What do you do?', ['Text a workmate', 'Phone your direct supervisor as soon as you can', 'Say nothing and explain later'], 1),
  ],
];
