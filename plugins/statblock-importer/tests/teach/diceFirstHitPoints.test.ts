import { describe, expect, it } from 'vitest';
import { boxesOf } from '../../src/scanJob/book/teachMerge';
import { NO_TEACHING, withFix } from '../../src/teach/bookTeaching';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import { teachBook } from '../../src/textReader/teach/teachBook';
import { dragOver, pageWords } from './rule/dragSteps';
import { foundIn, ruleBroken, sameValue, type Reading } from './rule/ruleCheck';
import { preparedBook, TEMPLATES } from './rule/ruleRun';

/**
 * Hit points printed as some systems print them, the dice first and a number in brackets after them ("4d8 (18)"): the
 * reading takes the number where it is the average the dice roll, and one drag over the number in brackets, where it is
 * not, shows the place in every statblock of the kind that prints its hit points so, through the gate.
 */

const SPEC = { layout: 'shipped', kinds: 'reads-one', pages: 'many', armed: 3, split: false, laterWord: false, traps: true } as const;

describe('hit points printed after their dice, in brackets', () => {
  it('are read where the number is the dice\'s average, the dice as the hit dice, and taught by one drag over the number where it is not', async () => {
    const { book, laidOut, fresh } = await preparedBook(SPEC);
    const found = foundIn(book, fresh.statblocks);
    const second = [...found].filter(([at]) => book.truth[at]?.kind === 'b');
    const read = second.filter(([, statblock]) => typeof statblock.fields.hp === 'number');
    expect([read.length, second.length - read.length].every((count) => count > 1)).toBe(true);
    expect(read.every(([at, statblock]) => sameValue(statblock.fields.hp, book.truth[at]?.values.hp) && statblock.fields.hit_dice === book.truth[at]?.values.hit_dice)).toBe(true);
    const [at, shown] = second.find(([, statblock]) => typeof statblock.fields.hp === 'string') ?? [];
    const truth = at === undefined ? undefined : book.truth[at];
    if (at === undefined || !shown || !truth) throw new Error('the book prints no hit points the reading cannot take');
    const drag = dragOver(pageWords(laidOut.lines, truth.page), truth.page, truth.spots.hp ?? []);
    expect(drag.text).toMatch(/^\(\d+\)$/);
    const teaching = withFix(NO_TEACHING, { statblock: boxesOf(shown), key: 'hp', value: { kind: 'region', words: drag.words } });
    const reply = teachBook(new TeachingBook(laidOut), teaching, book.profiles, TEMPLATES);
    const reading = (statblocks: typeof fresh.statblocks): Reading => ({ found: foundIn(book, statblocks), twice: [] });
    const after = reading(reply.read.statblocks);
    expect(second.map(([each]) => after.found.get(each)?.fields.hp)).toEqual(second.map(([each]) => book.truth[each]?.values.hp));
    expect(reply.fixes).toEqual([{ fix: 0, reach: 'kind', contradicts: [] }]);
    const facts = { book, fresh: reading(fresh.statblocks), before: reading(fresh.statblocks), after, about: at, takenBack: false, taught: new Set([at]), fixedOn: new Map([[at, new Set(['hp'])]]) };
    expect(ruleBroken({ ...facts, fixed: { key: 'hp', value: truth.values.hp, truthful: true } })).toEqual([]);
  });
});
