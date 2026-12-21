import { describe, expect, it } from 'vitest';
import { lettersFrom } from '../../src/textReader/teach/fixes/lineLetters';
import type { TemplateField } from '../../src/atlasModel/statblocks/model/templateTypes';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { rulesReading } from '../../src/textReader/readLayout';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { partsOfLines } from '../../src/textReader/teach/boxes/recordParts';
import { learnFromFixes } from '../../src/textReader/teach/fixes/learnFromFixes';
import { applyFixes } from '../../src/textReader/teach/fixes/fixStep';
import type { FixBook, FixPrefixes, FixValue, PlacedFix } from '../../src/textReader/teach/fixes/fixTypes';
import { FACES, LineBook } from '../support/bookLines';
import { inventedGlyphs } from '../support/inventedGlyphs';
import { draggedOver } from '../support/lineLetters';

/**
 * Fixes of values no reading piece marks the spot of: four invented statblocks boxed over no record, each printing a
 * Guard and most a Vigour on one line; body text is 8 points, each character 4 points wide.
 */

const FIELDS: Record<string, TemplateField> = { hp: { key: 'hp', label: 'Hit Points', type: 'number' }, mp: { key: 'mp', label: 'Mana', type: 'number' } };

function setting(templated = true): { readonly book: FixBook; readonly frames: readonly BoxedStatblock[]; readonly over: (statblock: number, value: string) => FixValue; readonly fields: (asked?: () => void) => FixBook['field'] } {
  const { lines } = new LineBook()
    .line(['Fen Wisp', FACES.name]).line(['Guard 13 Vigour 4', FACES.body]).gap(20)
    .line(['Bog Lurker', FACES.name]).line(['Guard 9 Vigour 6', FACES.body]).gap(20)
    .line(['Ash Moth', FACES.name]).line(['Guard 2 Vigour 1', FACES.body]).gap(20)
    .line(['Salt Giant', FACES.name]).line(['Guard 5', FACES.body]);
  const frames = [0, 2, 4, 6].map((first) => ({ parts: partsOfLines(lines.slice(first, first + 2)) }));
  const fields = (asked?: () => void): FixBook['field'] => (_record, key) => {
    asked?.();
    return templated ? FIELDS[key] : undefined;
  };
  const book: FixBook = { lines, letters: lettersFrom(inventedGlyphs(lines)), reading: rulesReading(lines, []), mapping: { variants: [] }, template: () => (templated ? 'creature' : null), field: fields(), recordReading: () => null, labelRecords: () => 0, read: () => null, kind: () => 'creature' };
  const over = (statblock: number, value: string): FixValue => {
    const line = lines[statblock * 2 + 1];
    if (!line) throw new Error(`no stat line in statblock ${statblock}`);
    const from = line.text.lastIndexOf(value);
    return { kind: 'region', words: draggedOver(lines, 0, [[line.bbox[0] + from * 4 + 1, line.bbox[1], line.bbox[0] + (from + value.length) * 4 - 1, line.bbox[3]]]) };
  };
  return { book, frames, over, fields };
}

describe('a fix of a value no reading piece marks the spot of', () => {
  it('sets its own statblock\'s value and carries it to no other, whether a template reads the statblocks or none does', () => {
    for (const templated of [true, false]) {
      const { book, frames, over } = setting(templated);
      const read: ReadStatblock[] = frames.map((frame, index) => ({ id: `s${index}`, page: 0, rect: frame.parts[0]?.rect ?? [0, 0, 1, 1], fields: {}, doubts: [] }));
      const fixes: PlacedFix[] = [{ fix: { statblock: frames[0] as BoxedStatblock, key: 'hp', value: over(0, '13') }, record: null }];
      const { statblocks, outcomes } = applyFixes(book, read, frames.map((frame) => ({ frame, record: null })), fixes, learnFromFixes(book, fixes));
      expect(statblocks.map((statblock) => statblock.fields.hp)).toEqual([templated ? 13 : '13', undefined, undefined, undefined]);
      expect(outcomes).toEqual([{ fix: 0, reach: 'statblock', contradicts: [] }]);
    }
  });
});

describe('a learner that keeps what the fixes before taught', () => {
  it('works out only the fix a step adds, and learns what working every fix out anew learns', () => {
    const { book, frames, over, fields } = setting();
    let asked = 0;
    const counted: FixBook = { ...book, field: fields(() => asked++) };
    const fixes: PlacedFix[] = [[0, '13'], [1, '6'], [2, '1']].map(([at, value]) => ({ fix: { statblock: frames[Number(at)] as BoxedStatblock, key: at === 1 ? 'mp' : 'hp', value: over(Number(at), String(value)) }, record: null }));
    const whole = learnFromFixes(counted, fixes);
    asked = 0;
    learnFromFixes(counted, fixes);
    const anew = asked;
    const kept: FixPrefixes = { states: [] };
    learnFromFixes({ ...counted, prefixes: kept }, fixes.slice(0, 2));
    asked = 0;
    const stepped = learnFromFixes({ ...counted, prefixes: kept }, fixes);
    expect(asked).toBeLessThan(anew);
    expect([stepped.mapping, stepped.values, [...stepped.ruled], stepped.steps]).toEqual([whole.mapping, whole.values, [...whole.ruled], whole.steps]);
    expect(kept.states).toHaveLength(3);
  });
});
