import type { BoxLearner } from '../../src/textReader/teach/boxes/boxTypes';
import { learnFromBoxes } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { learnFromFixes } from '../../src/textReader/teach/fixes/learnFromFixes';
import type { FixLearner } from '../../src/textReader/teach/fixes/fixTypes';
import type { UnknownStatblock } from './unknownTruth';

/**
 * The learners the unknown-book suite runs side by side, to show it tells them apart: the learner
 * under test (`learnFromBoxes`), oracles handed every statblock the user wants as boxed by the truth
 * (its candidates are those boxes, its profile what the learner learns from all of them; `oracle`
 * teaches the book whose records are the truth, `withTruthRecords`, `frames` the book as detected),
 * and a broken learner that never seeds from boxes or answers, so the user's work changes nothing.
 */

export type UnknownLearnerName = 'oracle' | 'frames' | 'learner' | 'broken';
export const UNKNOWN_LEARNERS: readonly UnknownLearnerName[] = ['oracle', 'frames', 'learner', 'broken'];

function oracle(truths: readonly UnknownStatblock[]): BoxLearner {
  const boxes = truths.map((truth) => ({ parts: truth.parts }));
  return (book) => ({ profile: learnFromBoxes(book, boxes, []).profile, candidates: boxes.map((box) => ({ ...box, certainty: 1 })), next: null, settled: true });
}

const broken: BoxLearner = (book) => learnFromBoxes(book, [], []);

/** The learner of each name; the oracle is handed the statblocks the user wants. */
export function unknownLearner(name: UnknownLearnerName, truths: readonly UnknownStatblock[]): BoxLearner {
  if (name === 'oracle' || name === 'frames') return oracle(truths);
  return name === 'broken' ? broken : learnFromBoxes;
}

/** The fix learner under test. */
export const fixLearnerUnderTest: FixLearner = learnFromFixes;
