import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  allAnswered, deckPath, draftProblems, heldAtDoor, parseQuestionsFile, personState, progress, sectionRanges, slidePath,
  slidesIn, slidesSeen, sortPeople, summarisePeople, tidyDraft, type DraftSection,
} from './model.ts';

const q = (prompt: string, options: string[], correct_index: number | null) => ({ prompt, options, correct_index });

test('a half-written draft names every gap, in the words and order the database uses (suite 82)', () => {
  const sections: DraftSection[] = [
    { title: 'Welcome', last_page: 2, questions: [q('One?', ['a', 'b'], 1), q('', ['a'], null)] },
    { title: '', last_page: 2, questions: [] },
  ];
  assert.deepEqual(draftProblems(0, sections), [
    'Upload the slides.',
    '“Welcome”, question 2: write the question.',
    '“Welcome”, question 2: give at least two answers to choose from.',
    '“Welcome”, question 2: mark the right answer.',
    'Section 2 needs a name.',
    'Section 2 must end after the section before it.',
    'Section 2 has no questions.',
  ]);
});

test('the last section must reach the last slide, and none may run past it', () => {
  const whole: DraftSection[] = [
    { title: 'Welcome', last_page: 2, questions: [q('One?', ['a', 'b'], 1)] },
    { title: 'Hazards', last_page: 3, questions: [q('Three?', ['p', 'q', 'r'], 2)] },
  ];
  assert.deepEqual(draftProblems(4, whole), ['The last section must end on the last slide (4).']);
  whole[1].last_page = 4;
  assert.deepEqual(draftProblems(4, whole), []);
  whole[1].last_page = 6;
  assert.deepEqual(draftProblems(4, whole), ['“Hazards” ends on slide 6 but there are only 4.']);
});

test('no sections at all, a blank answer, and a right answer that points at nothing', () => {
  assert.deepEqual(draftProblems(3, []), ['Mark where each section ends.']);
  assert.deepEqual(
    draftProblems(1, [{ title: 'A', last_page: 1, questions: [q('Q?', ['x', ' '], 0), q('R?', ['x', 'y'], 2)] }]),
    ['“A”, question 1: an answer is blank.', '“A”, question 2: mark the right answer.'],
  );
});

test('a section shows the slides after the one before it', () => {
  const r = sectionRanges([{ last_page: 9 }, { last_page: 17 }, { last_page: 17 }, { last_page: 20 }]);
  assert.deepEqual(r, [{ from: 1, to: 9 }, { from: 10, to: 17 }, { from: 18, to: 17 }, { from: 18, to: 20 }]);
  assert.deepEqual(r.map(slidesIn), [9, 8, 0, 3]);
});

test('the save trims text and drops a right answer that points past the answers', () => {
  assert.deepEqual(
    tidyDraft([{ title: ' A ', last_page: 0, questions: [q(' Q? ', [' x ', 'y'], 5)] }]),
    [{ title: 'A', last_page: 1, questions: [q('Q?', ['x', 'y'], null)] }],
  );
});

test('a questions file is loaded whole or not at all', () => {
  const good = parseQuestionsFile(JSON.stringify({ title: ' HSE Induction ', slides: 4, sections: [{ title: 'A', last_page: 4, questions: [q('Q?', ['x', 'y'], 1)] }] }));
  assert.ok(good.ok);
  if (good.ok) {
    assert.equal(good.title, 'HSE Induction');
    assert.equal(good.slides, 4);
    assert.deepEqual(draftProblems(4, good.sections), []);
  }
  assert.equal(parseQuestionsFile('not json').ok, false);
  assert.equal(parseQuestionsFile('{"sections":[]}').ok, false);
  assert.equal(parseQuestionsFile(JSON.stringify({ sections: [{ title: 'A', last_page: 'four', questions: [] }] })).ok, false);
  assert.equal(parseQuestionsFile(JSON.stringify({ sections: [{ title: 'A', last_page: 4, questions: [{ prompt: 'Q?', options: 'x' }] }] })).ok, false);
});

test('the built deck and its questions file agree, and the file has nothing missing', () => {
  const path = new URL('../../../docs/induction/KBS-HSE-TRN-IND-001-HSE-Induction-questions.json', import.meta.url);
  if (!existsSync(path)) return;
  const parsed = parseQuestionsFile(readFileSync(path, 'utf8'));
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.ok(parsed.slides && parsed.slides > 0);
  assert.deepEqual(draftProblems(parsed.slides ?? 0, parsed.sections), []);
});

test('progress picks up at the first section not passed', () => {
  assert.deepEqual(progress(['a', 'b', 'c'], []), { done: 0, total: 3, next: 0, allPassed: false });
  assert.deepEqual(progress(['a', 'b', 'c'], ['a', 'c']), { done: 2, total: 3, next: 1, allPassed: false });
  assert.deepEqual(progress(['a', 'b'], ['b', 'a', 'old']), { done: 2, total: 2, next: null, allPassed: true });
  assert.equal(progress([], []).allPassed, false);
});

test('the questions open only when every slide of the section has been seen, and need every answer', () => {
  assert.equal(slidesSeen({ from: 3, to: 5 }, [3, 5]), false);
  assert.equal(slidesSeen({ from: 3, to: 5 }, [5, 4, 3, 9]), true);
  assert.equal(allAnswered([0, null], 2), false);
  assert.equal(allAnswered([0], 2), false);
  assert.equal(allAnswered([0, 2], 2), true);
});

test('the office list: who is done, who is waiting, who would be sent it', () => {
  const rows = [
    { status: 'passed' as const, full_name: 'Zed', email: null, roles: ['labourer'] },
    { status: null, full_name: 'Amy', email: null, roles: ['labourer'] },
    { status: 'pending' as const, full_name: 'Bob', email: null, roles: ['supervisor'] },
    { status: 'pending' as const, full_name: 'Ada', email: null, roles: ['admin', 'pm'] },
    { status: 'cancelled' as const, full_name: null, email: 'c@example.com', roles: ['labourer'] },
    { status: 'in_person' as const, full_name: 'Dee', email: null, roles: ['labourer'] },
  ];
  assert.deepEqual(summarisePeople(rows), { people: 6, done: 2, waiting: 2, notSent: 2, toSend: 2 });
  assert.equal(personState(rows[1]), 'not_sent');
  assert.deepEqual(sortPeople(rows).map((r) => r.full_name ?? r.email), ['Ada', 'Bob', 'Amy', 'c@example.com', 'Dee', 'Zed']);
  assert.equal(heldAtDoor(rows[2]), true);
  assert.equal(heldAtDoor(rows[3]), false);
  assert.equal(heldAtDoor(rows[0]), false);
});

test('a slide is filed under its company and its induction', () => {
  assert.equal(slidePath('org', 'ind', 'k3', 7), 'org/ind/k3-p-007.jpg');
  assert.equal(deckPath('org', 'ind', 'k3'), 'org/ind/k3-deck.pdf');
});

test('the pdf reader served to the office is the installed package\'s own', () => {
  for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    const served = new URL(`../../../public/pdfjs/${f}`, import.meta.url);
    const installed = new URL(`../../../node_modules/pdfjs-dist/build/${f}`, import.meta.url);
    assert.ok(existsSync(served), `public/pdfjs/${f} is missing — copy it from node_modules/pdfjs-dist/build`);
    if (existsSync(installed)) assert.ok(readFileSync(served).equals(readFileSync(installed)), `public/pdfjs/${f} is not the installed pdfjs-dist's — copy it again`);
  }
});
