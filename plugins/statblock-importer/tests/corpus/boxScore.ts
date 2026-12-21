import type { BoxLearning } from '../../src/textReader/teach/boxes/boxTypes';
import { assign } from './boxMatch';
import type { BoxSetup } from './boxSetup';
import { extraKeys, scoredKeys } from './teachUser';
import { wrongKeys } from './teachScore';

/**
 * What a box teaching gives the user at one moment, against the truth. A statblock is found when a
 * candidate matches it (`boxMatch`), and its fields count as right only when it is found and the
 * taught profile reads it right, so a learner gains nothing from candidates its profile cannot read
 * or from a profile whose statblocks it does not find. Fields of statblocks not found count as not
 * right, and a candidate that found no statblock counts as a statblock (of the Book's mean size)
 * with every field wrong, so finding more cannot be bought with junk. Fields are scored as the
 * teach harness scores them (`teachScore`).
 */

export interface PartScore {
  goldens: number;
  found: number;
  fields: number;
  fieldsRight: number;
}

export interface BoxScore extends PartScore {
  candidates: number;
  /** Candidates that found a statblock. */
  right: number;
  /** Fields charged for the candidates that found none: the Book's mean fields per statblock each. */
  junk: number;
  /** Fields of the statblocks found, right or not: those wrong are left for the user to fix by hand. */
  foundFields: number;
  /** Found and every field right, nothing read that the truth leaves empty. */
  whole: number;
  /** Values of found statblocks read wrong with no doubt on their field. */
  wrongNoDoubt: number;
  /** The statblocks set in more than one column or page. */
  split: PartScore;
}

export function emptyPart(): PartScore {
  return { goldens: 0, found: 0, fields: 0, fieldsRight: 0 };
}

export function emptyBoxScore(): BoxScore {
  return { ...emptyPart(), candidates: 0, right: 0, junk: 0, foundFields: 0, whole: 0, wrongNoDoubt: 0, split: emptyPart() };
}

function addPart(into: PartScore, from: PartScore): void {
  into.goldens += from.goldens;
  into.found += from.found;
  into.fields += from.fields;
  into.fieldsRight += from.fieldsRight;
}

export function addBoxScore(into: BoxScore, from: BoxScore): void {
  addPart(into, from);
  addPart(into.split, from.split);
  into.candidates += from.candidates;
  into.right += from.right;
  into.junk += from.junk;
  into.foundFields += from.foundFields;
  into.whole += from.whole;
  into.wrongNoDoubt += from.wrongNoDoubt;
}

export function scoreLearning(setup: BoxSetup, learning: BoxLearning): BoxScore {
  const found = assign(learning.candidates, setup.truths.map((truth) => truth.statblock));
  const results = setup.readWith(learning.profile);
  const score = emptyBoxScore();
  score.candidates = learning.candidates.length;
  score.right = found.size;
  setup.truths.forEach((truth, at) => {
    const { golden } = truth;
    const fields = setup.fieldsOf(golden);
    const keys = fields ? scoredKeys(golden, fields) : [];
    const record = setup.recordOf(golden);
    const result = record ? results.get(record.id) : undefined;
    const isFound = found.has(at);
    const wrong = fields && result ? wrongKeys(golden, result, fields) : keys;
    const right = isFound && result ? keys.length - wrong.length : 0;
    const split = truth.statblock.parts.length > 1;
    for (const part of split ? [score, score.split] : [score]) {
      part.goldens++;
      part.fields += keys.length;
      part.fieldsRight += right;
      if (isFound) part.found++;
    }
    if (!isFound) return;
    score.foundFields += keys.length;
    if (!result) return;
    const extras = extraKeys(golden, result);
    if (wrong.length === 0 && extras.length === 0) score.whole++;
    for (const key of [...wrong, ...extras]) {
      const field = result.fields[key];
      if (field?.value !== undefined && field.status === 'ok') score.wrongNoDoubt++;
    }
  });
  score.junk = score.goldens ? ((score.candidates - score.right) * score.fields) / score.goldens : 0;
  return score;
}

/** Fields right of every statblock of the truth, with what junk candidates are charged. */
export function fieldShare(score: BoxScore): number {
  const all = score.fields + score.junk;
  return all ? score.fieldsRight / all : 0;
}
