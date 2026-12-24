import { describe, expect, it } from 'vitest';
import type { BookLine, Detection } from '../../src/detect/detectTypes';
import type { BoxAnswer, BoxedStatblock, BoxLearning, Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf, learnFromBoxes } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { partsOfLines, statblockOverlap } from '../../src/textReader/teach/boxes/recordParts';
import { FACES, LineBook, type Face } from '../support/bookLines';

const NONE: Detection = {
  records: [], others: [], variants: [],
  labels: { lead: [], beside: [], side: 'after', styles: [] },
  starts: { votes: [], ranked: [], promoted: [] },
};

/** An invented creature of the bestiary: its name in the display face, a stat line, a Special line and prose. */
function creature(book: LineBook, name: string, hp: number): void {
  book.line([name, FACES.name])
    .line(['HP:', FACES.label], [` ${hp} `, FACES.body], ['Morale:', FACES.label], [' 7', FACES.body])
    .line(['Special:', FACES.label], [' Bites twice when cornered.', FACES.body])
    .line(['It lives in the made-up marshes of this test.', FACES.body])
    .gap(12);
}

/** An invented encounter of an adventure, set in another look: a small heading, a line of description, its stats. */
function encounter(book: LineBook, name: string, hp: number): void {
  book.line([name, FACES.head])
    .line(['They lurk in the made-up cellars of this test.', FACES.lede])
    .line(['HP:', FACES.label], [` ${hp} `, FACES.body], ['Morale:', FACES.label], [' 6', FACES.body])
    .line(['Claws d4', FACES.label])
    .gap(12);
}

/** A tale whose prose runs on into the stats of a creature it mentions. */
function tale(book: LineBook, title: string): void {
  book.line([title, FACES.entry])
    .line(['Long ago a hunter met the wardens near the cellars where a', FACES.lede])
    .line(['HP:', FACES.label], [' 3 ', FACES.body], ['Morale:', FACES.label], [' 5 rat bit him.', FACES.body]);
}

/** A bestiary on page 0, an adventure's encounters on page 1, a rule with stats on page 2, two tales on pages 3 and 4. */
function book(): LineBook {
  const out = new LineBook();
  for (const [name, hp] of [['Marsh Goblin', 6], ['Reed Wraith', 15], ['Bog Troll', 32]] as const) creature(out, name, hp);
  out.page(1);
  for (const [name, hp] of [['Cellar Rats', 4], ['Pale Crawler', 8], ['Old Warden', 12]] as const) encounter(out, name, hp);
  out.page(2)
    .line(['Camp Rules', FACES.tier])
    .line(['Resting takes a whole night.', FACES.body])
    .line(['HP:', FACES.label], [' 1 ', FACES.body], ['Morale:', FACES.label], [' 2', FACES.body]);
  tale(out.page(3), 'Old Tales');
  tale(out.page(4), 'More Tales');
  return out;
}

function boxOf(lines: readonly BookLine[], name: string, count: number): BoxedStatblock {
  const start = lines.findIndex((line) => line.text === name);
  return { parts: partsOfLines(lines.slice(start, start + count)) };
}

/** The candidate that covers the statblock of `name`, as the user would box it. */
function candidateOf(learning: BoxLearning, lines: readonly BookLine[], name: string): Candidate | undefined {
  const box = boxOf(lines, name, 4);
  return learning.candidates.find((candidate) => statblockOverlap(candidate, box) >= 0.5);
}

describe('learnFromBoxes with statblocks nothing found', () => {
  it('offers the statblocks set in a look nobody boxed whose stat lines hold the boxed labels, and asks about the first before settling', () => {
    const { lines } = book();
    const learning = learnFromBoxes(boxBookOf(lines, NONE), [boxOf(lines, 'Marsh Goblin', 3)], []);
    const rats = candidateOf(learning, lines, 'Cellar Rats');
    expect(['Cellar Rats', 'Pale Crawler', 'Old Warden'].map((name) => candidateOf(learning, lines, name)?.certainty)).toEqual([0.25, 0.25, 0.25]);
    expect(learning.next).toEqual(rats);
    expect(learning.settled).toBe(false);
    expect(learning.records?.map((record) => record.name)).toEqual(expect.arrayContaining(['Cellar Rats', 'Pale Crawler', 'Old Warden']));
  });

  it('offers no lone stat line under a heading of its own, nor stats a sentence of prose runs on into', () => {
    const { lines } = book();
    const learning = learnFromBoxes(boxBookOf(lines, NONE), [boxOf(lines, 'Marsh Goblin', 3)], []);
    expect(learning.candidates.filter((candidate) => candidate.parts.some((part) => part.page >= 2))).toEqual([]);
  });

  it('learns the look from one answer: yes leaves the others offered as sure as look-alikes, no takes them all away', () => {
    const { lines } = book();
    const taught = boxBookOf(lines, NONE);
    const boxes = [boxOf(lines, 'Marsh Goblin', 3)];
    const asked = learnFromBoxes(taught, boxes, []).next;
    if (!asked) throw new Error('nothing asked');
    const answer = (verdict: 'yes' | 'no'): BoxLearning => learnFromBoxes(taught, boxes, [{ candidate: asked, verdict } as BoxAnswer]);
    const yes = answer('yes');
    expect(['Pale Crawler', 'Old Warden'].map((name) => candidateOf(yes, lines, name)?.certainty)).toEqual([0.5, 0.5]);
    const no = answer('no');
    expect(['Cellar Rats', 'Pale Crawler', 'Old Warden'].map((name) => candidateOf(no, lines, name))).toEqual([undefined, undefined, undefined]);
    expect(no.candidates.some((candidate) => candidate.certainty === 0.25)).toBe(false);
  });
});

/** An invented townsfolk write-up: a name in `face`, a description and lines each led by one label. */
function townsfolk(book: LineBook, name: string, face: Face): void {
  book.line([name, face])
    .line(['A made-up miller of this test, fond of riddles.', FACES.lede])
    .line(['Demeanour:', FACES.label], [' Gruff, kind.', FACES.body])
    .line(['Speech:', FACES.label], [' Slow and loud.', FACES.body])
    .line(['Desires:', FACES.label], [' A quiet mill.', FACES.body])
    .gap(12);
}

/** An invented camp of an adventure, set in a look of its own: a heading, a line of description, a stat line of two labels. */
function camp(book: LineBook, name: string, hp: number): void {
  book.line([name, FACES.entry])
    .line(['They sleep by the made-up ford of this test.', FACES.lede])
    .line(['HP:', FACES.label], [` ${hp} `, FACES.body], ['Morale:', FACES.label], [' 5', FACES.body])
    .gap(12);
}

/** An invented encounter whose stat line holds more labels than the bestiary's. */
function fullEncounter(book: LineBook, name: string, hp: number): void {
  book.line([name, FACES.head])
    .line(['They lurk in the made-up cellars of this test.', FACES.lede])
    .line(...['HP:', 'Morale:', 'Armour:', 'Speed:', 'Saves:', 'Level:', 'XP:'].flatMap((label, at) => [[label, FACES.label], [` ${at === 0 ? hp : at} `, FACES.body]] as const))
    .gap(12);
}

/** Candidates of `before` no candidate of `after` covers. */
function lost(before: BoxLearning, after: BoxLearning): Candidate[] {
  return before.candidates.filter((candidate) => !after.candidates.some((other) => statblockOverlap(candidate, other) >= 0.5));
}

describe('learnFromBoxes with statblocks nothing found, as answers go on', () => {
  it('takes no stat line from a box of a name, a description and lines each led by one label (its stats go on in a part not boxed)', () => {
    const out = new LineBook();
    ['Old Miller', 'Young Miller', 'Widow Miller', 'Lost Miller'].forEach((name, page) => townsfolk(out.page(page), name, page === 0 ? FACES.name : FACES.head));
    const learning = learnFromBoxes(boxBookOf(out.lines, NONE), [boxOf(out.lines, 'Old Miller', 5)], []);
    expect(learning.candidates).toHaveLength(1);
    expect(learning.records).toHaveLength(1);
  });

  it('keeps every statblock found after a yes to what it asked, though the statblock confirmed holds more labels', () => {
    const out = new LineBook();
    for (const [name, hp] of [['Marsh Goblin', 6], ['Reed Wraith', 15], ['Bog Troll', 32]] as const) creature(out, name, hp);
    ([['Cellar Rats', 4], ['Pale Crawler', 8], ['Old Warden', 12]] as const).forEach(([name, hp], at) => fullEncounter(out.page(1 + at), name, hp));
    ([['Ford Bandits', 9], ['River Hags', 14]] as const).forEach(([name, hp], at) => camp(out.page(4 + at), name, hp));
    const taught = boxBookOf(out.lines, NONE);
    const boxes = [boxOf(out.lines, 'Marsh Goblin', 3)];
    const first = learnFromBoxes(taught, boxes, []);
    const asked = first.next;
    if (!asked) throw new Error('nothing asked');
    expect(candidateOf(first, out.lines, 'Ford Bandits')).toBeDefined();
    expect(lost(first, learnFromBoxes(taught, boxes, [{ candidate: asked, verdict: 'yes' }]))).toEqual([]);
  });
});
