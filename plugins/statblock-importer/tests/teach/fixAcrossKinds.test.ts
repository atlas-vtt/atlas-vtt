import { describe, expect, it } from 'vitest';
import type { StatRecord } from '../../src/detect/detectTypes';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import { rulesReading } from '../../src/textReader/readLayout';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { applyFixes } from '../../src/textReader/teach/fixes/fixStep';
import type { FixBook, PlacedFix } from '../../src/textReader/teach/fixes/fixTypes';

/**
 * A rule a fix made on one detection kind, carried to the other kinds read into the same template: three invented
 * statblocks, the first of the fixed kind, the other two of a second kind of the same template.
 */

const frame = (page: number): BoxedStatblock => ({ parts: [{ page, rect: [40, 40, 300, 400] }] });
const record = (id: string, variant: string): StatRecord => ({ id, key: id, variant, nameLines: [], lines: [] }) as unknown as StatRecord;
const records = [record('r1', 'v1'), record('r2', 'v2'), record('r3', 'v2')];
const before = { variants: [] };
const hpBefore = 9;

const book: FixBook = {
  lines: [], letters: () => [], reading: rulesReading([], []), mapping: before, template: () => 'creature', field: () => ({ key: 'hp', label: 'Hit Points', type: 'number' }),
  recordReading: () => null, labelRecords: () => 0, kind: () => 'creature',
  read: (mapping) => (mapping === before ? ({ fields: { hp: { value: hpBefore } } } as unknown as RecordResult) : null),
};

const shown = (page: number, hp: number): ReadStatblock => ({ id: `s${page}`, page, rect: [40, 40, 300, 400], fields: { name: `Wisp ${page}`, hp }, doubts: [] });

describe('a rule carried to another detection kind of the template', () => {
  it('shows a value it reads there otherwise than before with a doubt, and leaves the fixed kind and unchanged values alone', () => {
    const fixes: PlacedFix[] = [{ fix: { statblock: frame(1), key: 'hp', value: { kind: 'region', words: [] } }, record: records[0] ?? null }];
    const found = records.map((each, at) => ({ frame: frame(at + 1), record: each }));
    const { statblocks } = applyFixes(book, [shown(1, 4), shown(2, 4), shown(3, hpBefore)], found, fixes, { mapping: { variants: [] }, values: [], ruled: new Set([0]), steps: [] });
    expect(statblocks.map((statblock) => statblock.doubts.map((doubt) => doubt.flag))).toEqual([[], ['field-check:hp'], []]);
    const unruled = applyFixes(book, [shown(1, 4), shown(2, 4), shown(3, hpBefore)], found, fixes, { mapping: { variants: [] }, values: [], ruled: new Set(), steps: [] });
    expect(unruled.statblocks.every((statblock) => statblock.doubts.length === 0)).toBe(true);
  });
});
