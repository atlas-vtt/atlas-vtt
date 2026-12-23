import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { unionAll } from '../../src/geometry/rect';
import { boxesOf } from '../../src/scanJob/book/teachMerge';
import { NO_TEACHING, withFix } from '../../src/teach/bookTeaching';
import { teachBook } from '../../src/textReader/teach/teachBook';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import { pointedWords, withoutLabel } from '../../src/ui/scan/book/pointWords';
import { pageWords } from './rule/dragSteps';
import { preparedBook } from './rule/ruleRun';

/**
 * A drag over a value that takes the label the book prints before it as well, as a drag a little wide of "Fire" takes
 * "Immunities", where the template names the field "Damage Immunities": Extract shows the value without the label, the
 * last word of the field's, and a fix handed the label too (a label Extract does not know) sets the value without it,
 * in its statblock only. The book is invented.
 */

const TEMPLATES = templatesFrom([]).filter((template) => template.id === 'builtin:5e-2024-monster').map((template) => ({ json: template.raw }));

describe('a drag over a value and the label before it', () => {
  it('sets the value without the label and changes no other statblock', async () => {
    const { book, laidOut, fresh } = await preparedBook({ layout: 'shipped', kinds: 'one', pages: 'two', armed: 3, split: false, laterWord: false, traps: false });
    const statblock = fresh.statblocks.find((each) => each.fields.name === 'Mire Lantern');
    if (!statblock) throw new Error('Mire Lantern was not read.');
    expect(statblock.fields.damage_immunities).toBe('Fire');
    const words = pageWords(laidOut.lines, statblock.page);
    const label = words.findIndex((word) => word.text === 'Immunities' && word.rect[1] >= statblock.rect[1] && word.rect[3] <= statblock.rect[3]);
    const [named, word] = [words[label], words[label + 1]];
    const over = named && word ? unionAll([named.rect, word.rect]) : null;
    if (!over || word?.text !== 'Fire') throw new Error('Mire Lantern prints no "Immunities Fire".');
    const taken = pointedWords(words, statblock.page, over);
    expect([taken.text, withoutLabel(taken, statblock.page, 'Damage Immunities').text]).toEqual(['Immunities Fire', 'Fire']);
    const teaching = withFix(NO_TEACHING, { statblock: boxesOf(statblock), key: 'damage_immunities', value: { kind: 'region', words: taken.words } });
    const taught = teachBook(new TeachingBook(laidOut), teaching, book.profiles, TEMPLATES);
    const byName = new Map(taught.read.statblocks.map((each) => [each.fields.name, each.fields]));
    expect(byName.get('Mire Lantern')?.damage_immunities).toBe('Fire');
    expect(fresh.statblocks.map((each) => [each.fields.name, byName.get(each.fields.name)?.damage_immunities ?? null, byName.get(each.fields.name)?.condition_immunities ?? null]))
      .toEqual(fresh.statblocks.map((each) => [each.fields.name, each.fields.damage_immunities ?? null, each.fields.condition_immunities ?? null]));
  });
});
