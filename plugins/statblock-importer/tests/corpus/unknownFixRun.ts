import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { NO_TEACHING, withFix } from '../../src/teach/bookTeaching';
import { fixOneByOne } from '../../src/textReader/teach/fixes/fixedValues';
import type { FieldFix, FixLearner } from '../../src/textReader/teach/fixes/fixTypes';
import type { StepTeaching, TextTeaching } from '../../src/textReader/teach/teachBook';
import { chooseFix, type FixMemory, type FixPolicy } from './unknownFixUser';
import { teachStep, type UnknownSetup } from './unknownRun';
import { accepted, carriedWrong, matchRead, scoreRead, type ReadScore } from './unknownScore';

/**
 * The fix curve of a book: after the box curve, the simulated user (`unknownFixUser`) fixes one value
 * at a time, up to `FIX_CURVE` fixes, and each step is read through `teachBook` with the fix learner
 * under test or one it is compared with, and scored as box steps are. The learners: the product's
 * own, the baseline that sets each fix's own value only, a broken one that sets every fix on another
 * field, and a ceiling that sets a fixed field right on every found statblock of the book (it reads
 * the truth, so it is a measure, not a learner).
 */

export const FIX_CURVE = 8;

export type FixLearnerName = 'learner' | 'trivial' | 'broken' | 'ceiling';

export interface FixRun {
  /** The score with no fix and after 1 … `FIX_CURVE` fixes; once the user has nothing left to fix, the last repeats. */
  readonly steps: readonly ReadScore[];
  /** The teaching of each fix step, in order. */
  readonly teachings: readonly StepTeaching[];
  /** The slowest fix step, in milliseconds. */
  readonly slowest: number;
  /** The last step's outcomes of the fixes, by reach. */
  readonly reach: Readonly<Record<'kind' | 'statblock' | 'none', number>>;
}

/** Every fix on the field after its own in the template, so the fixed field stays wrong and another is spoilt. */
const wrongField: FixLearner = (book, fixes) => fixOneByOne(book, fixes.map((placed) => {
  const template = placed.record ? book.reading.templates[placed.record.variant] : undefined;
  const keys = [...(template ? book.reading.reader.templatePartsOf(template)?.model.fields.keys() ?? [] : [])];
  const at = keys.indexOf(placed.fix.key);
  return { ...placed, fix: { ...placed.fix, key: keys[(at + 1) % Math.max(1, keys.length)] ?? 'name' } };
}));

function fixLearner(name: FixLearnerName, product: FixLearner): FixLearner {
  if (name === 'learner') return product;
  return name === 'broken' ? wrongField : fixOneByOne;
}

/** The ceiling's reading: every field fixed anywhere set as the truth gives it on every found statblock. */
function ceilingRead(setup: UnknownSetup, read: readonly ReadStatblock[], fixes: readonly FieldFix[]): ReadStatblock[] {
  const keys = new Set(fixes.map((fix) => fix.key));
  const { statblocks, matching } = matchRead(read, setup.truth);
  const truthOf = new Map([...matching.found].map(([at, frame]) => [statblocks[frame], setup.truth.statblocks[at]]));
  return read.map((statblock) => {
    const truth = truthOf.get(statblock);
    if (!truth) return statblock;
    const fields = { ...statblock.fields };
    for (const key of keys) {
      const value = accepted(truth, key)[0];
      if (value === undefined) delete fields[key];
      else fields[key] = value as never;
    }
    return { ...statblock, fields };
  });
}

export function runFixes(setup: UnknownSetup, start: StepTeaching, name: FixLearnerName, policy: FixPolicy, product: FixLearner): FixRun {
  const learners = { fixes: fixLearner(name, product) };
  const memory: FixMemory = new Map();
  const shown = (taught: TextTeaching, fixes: readonly FieldFix[]): ReadStatblock[] => (name === 'ceiling' ? ceilingRead(setup, taught.read.statblocks, fixes) : taught.read.statblocks);
  let teaching = { ...NO_TEACHING, boxes: start.boxes, answers: start.answers };
  let taught = teachStep(setup, teaching, learners);
  let read = shown(taught, []);
  const before = read;
  const steps: ReadScore[] = [scoreRead(read, setup.truth, setup.meanValues)];
  const teachings: StepTeaching[] = [];
  let slowest = 0;
  for (let step = 1; step <= FIX_CURVE; step++) {
    const fix = chooseFix(policy, { lines: setup.book.laidOut.lines, letters: (line) => setup.book.letters(line) }, read, setup.truth, memory, taught.values.check);
    if (!fix) break;
    teaching = withFix(teaching, fix);
    teachings.push(teaching);
    const began = performance.now();
    taught = teachStep(setup, teaching, learners);
    slowest = Math.max(slowest, performance.now() - began);
    read = shown(taught, teaching.fixes ?? []);
    const carried = carriedWrong(read, before, setup.truth);
    steps.push({ ...scoreRead(read, setup.truth, setup.meanValues), carriedWrong: carried.count, carriedWrongNotes: carried.notes });
  }
  const last = steps[steps.length - 1];
  while (last && steps.length <= FIX_CURVE) steps.push(last);
  const reach = { kind: 0, statblock: 0, none: 0 };
  for (const outcome of taught.fixes) reach[outcome.reach]++;
  return { steps, teachings, slowest, reach };
}
