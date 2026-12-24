import { describe, expect, it } from 'vitest';
import { runSeed } from './rule/ruleRun';

/**
 * The rule teaching keeps, over invented books and what a user does with them (`rule/`): an answer, a box or a fix
 * about one statblock never makes a value of another statblock worse, and changes in the statblock it is about only
 * what it is about; what the fresh reading got right stays right; a fix carried to the kind sets in each statblock
 * exactly what the book prints there or leaves it alone, and one the book promises to carry does carry; and taking
 * steps back, all or some, in any order, reads the book as teaching only what remains does. Values are compared
 * exactly (`ruleCheck`). A layout that comes with the importer reads its own kind as printed to begin with, the
 * reviews' traps included. Every 72 seeds go through each layout, the traps or none, kinds and pages once (`specOf`);
 * `ATLAS_RULE_SEEDS` runs more. A failure prints its seed, its book and the steps up to the one that broke the rule.
 */

const SEEDS = Number(process.env.ATLAS_RULE_SEEDS ?? 72);
const ACTIONS = 8;

/**
 * Seeds the rule broke in at 93a4be04b, each with what broke it there: a review's finding, or a change a review made to
 * the code that the test before this one did not see. Taking out the part that holds one breaks it again.
 */
const BROKEN_BEFORE: readonly (readonly [number, string])[] = [
  [174, 'a fix about a statblock of the second kind wrote the first kind\'s Languages into their Gear and emptied their Languages'],
  [647, 'a drag over the Immunities shown spread a look-alike label\'s values into the Immunities of the statblocks that print none'],
  [2, 'a drag over the type with the size before it emptied Size in every statblock'],
  [1, '"right" on a CR set it as a number, not the rating the sheet shows'],
  [20, '"All right" emptied Saves and reshaped Skills and CR; with a taken-back fix\'s rule left in the learner\'s state, the step read otherwise than teaching only what remained'],
  [21, 'in a two-page book of a shipped layout, a wrapped Senses line opening with Resistances and a trait named Gear (1/Day) were read as those fields'],
  [45, 'in a long book of a shipped layout, a trait named Gear (1/Day) and one named Vulnerabilities (Recharge 5-6) were read as those fields'],
  [42, 'in a long book of a shipped layout, Gear printed on two pages ran into Immunities'],
  [880, 'a drag over Threat on a statblock whose Challenge prints the same number taught nothing, so CR stayed Challenge\'s in the others'],
  [13, 'a drag over a value with its label printed with a colon kept the label in the value'],
  [5, 'a drag over a value with a label the template does not know kept the label, and carried it with the others\' values'],
  [303, 'with labels taken off only where the book prints them on three lines, a drag over Threat and its number kept Threat in the rating'],
  [729, 'a drag over the hit points of one kind, the kind read into the same template, read the "4" of "4d8 (21)" as hit points'],
  [84, 'a box around a statblock found already read it twice'],
  [7, 'on a book the scan reader read, the statblock fixed kept the scan reader\'s value and left its own to Extract'],
  [11, 'with the field order\'s labels let into every layout, a wrapped Senses line opening with Resistances was cut there'],
  [3, 'with the field order\'s labels read as any other label, a Senses value lost the words after a bold Resistances inside it'],
  [54, 'with a box on the cover counted as a page of statblocks, an armed statblock\'s Gear ran into its Immunities'],
  [4, 'with no fix carried, a Ward value dragged did not reach the other statblocks that print Ward'],
  [203, 'with a taken-back fix\'s rule left in the learner\'s state, the step read otherwise than teaching only what remained'],
];

describe('an answer, a box or a fix about one statblock', () => {
  it.each(BROKEN_BEFORE)('keeps the rule in seed %i, where %s', async (seed) => {
    const run = await runSeed(seed, ACTIONS);
    expect(run.broken, run.report).toEqual([]);
  });

  it(`keeps the rule in the other seeds up to ${SEEDS}`, async () => {
    const reports: string[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      if (BROKEN_BEFORE.some(([named]) => named === seed)) continue;
      const run = await runSeed(seed, ACTIONS);
      if (run.broken.length > 0) reports.push(run.report);
    }
    expect(reports.join('\n\n')).toBe('');
  });
});
