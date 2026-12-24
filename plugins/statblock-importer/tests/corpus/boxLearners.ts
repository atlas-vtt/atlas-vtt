import type { ReadingProfile } from '../../src/profiles/profileTypes';
import { matchProfile } from '../../src/textReader/profile/profileMatch';
import type { BoxAnswer, BoxBook, BoxedStatblock, BoxLearner, Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import { learnFromBoxes } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { recordStatblock, statblockOverlap } from '../../src/textReader/teach/boxes/recordParts';

/**
 * The learners the harness runs side by side, to show it tells them apart: the learner under test
 * (`learnFromBoxes`), an oracle that is handed the hidden profile that knows the Book (every record
 * of every kind that profile reads, with its rules; under an id of its own, as a shipped id is
 * against the contract), and a null learner that finds nothing beyond
 * what the user boxed (the learner's own profile, no look-alikes). All three keep what the user drew
 * or confirmed.
 */

export type LearnerName = 'oracle' | 'learner' | 'null';
export const LEARNERS: readonly LearnerName[] = ['oracle', 'learner', 'null'];

function confirmedOf(boxes: readonly BoxedStatblock[], answers: readonly BoxAnswer[]): BoxedStatblock[] {
  return [...boxes, ...answers.flatMap((answer) => (answer.verdict === 'yes' ? [answer.candidate] : answer.verdict === 'adjust' ? [answer.to] : []))];
}

/** A record the user's statblock covers this much of is that statblock. */
const SAME = 0.25;

function oracle(known: ReadingProfile): BoxLearner {
  const profile: ReadingProfile = { ...known, id: 'oracle-layout' };
  return (book: BoxBook, boxes, answers) => {
    const match = matchProfile(profile, book.facts);
    const skipped = new Set(profile.variants.filter((variant) => variant.skipped).map((variant) => variant.id));
    const read = new Set(match.matched ? match.variants.filter((pair) => !skipped.has(pair.profileVariant)).map((pair) => pair.variant) : []);
    const confirmed = confirmedOf(boxes, answers);
    const rejected = answers.flatMap((answer) => (answer.verdict === 'no' ? [answer.candidate] : []));
    const candidates: Candidate[] = confirmed.map((statblock) => ({ ...statblock, certainty: 1 }));
    for (const record of book.detection.records) {
      if (!read.has(record.variant)) continue;
      const shape = recordStatblock(book.lines, record);
      if ([...confirmed, ...rejected].some((own) => statblockOverlap(own, shape) >= SAME)) continue;
      candidates.push({ ...shape, certainty: 1 });
    }
    return { profile, candidates, next: null, settled: true };
  };
}

const nullLearner: BoxLearner = (book, boxes, answers) => ({
  profile: learnFromBoxes(book, boxes, answers).profile,
  candidates: confirmedOf(boxes, answers).map((statblock) => ({ ...statblock, certainty: 1 })),
  next: null,
  settled: false,
});

/** The learner of each name for a Book; the oracle needs the profile that knows it. */
export function learnerOf(name: LearnerName, known: ReadingProfile | null): BoxLearner | null {
  if (name === 'learner') return learnFromBoxes;
  if (name === 'null') return nullLearner;
  return known ? oracle(known) : null;
}
