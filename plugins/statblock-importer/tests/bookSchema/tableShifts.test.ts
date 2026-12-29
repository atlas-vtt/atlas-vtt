import { describe, expect, it } from 'vitest';
import { readSchema } from '../../src/bookSchema/bookSchema';
import { madeTable, seeded, shifted, statblockWith, type MadeTable } from './madeTables';
import { noGlyphs, printed } from './printedPage';

/** Whatever a table looks like: no number stands under a name the page does not give it, unless a sign says so. */

const TABLES = Number(process.env.ATLAS_TABLES ?? 600);
const FIRST = Number(process.env.ATLAS_TABLE_SEED ?? 1);

function readAll(tables: readonly MadeTable[]): string[] {
  const set = tables.map((table, at) => statblockWith(table, at * 400, `Beast ${'ABCD'[at]}`));
  const { blocks, stretched } = readSchema(printed(set.flatMap(({ lines }) => lines)), set.map(({ frame }) => frame), noGlyphs) ;
  return tables.flatMap((table, at) => shifted(stretched.get(at) ?? blocks[at] ?? { items: [] }, table.placed));
}

describe('a number of a table', () => {
  it('stands under the name it stands under on the page, or has a sign', () => {
    const wrong = Array.from({ length: TABLES }, (_, at) => FIRST + at).flatMap((seed) => {
      const table = madeTable(seeded(seed), 10);
      return readAll([table]).slice(0, 1).map((said) => `${seed} ${table.kind}: ${said}`);
    });
    if (process.env.ATLAS_TABLES) console.log(wrong.length, [...Map.groupBy(wrong, (each) => each.replace(/^\d+ |:.*/g, ''))].map(([kind, own]) => `${kind} ${own.length}: ${own.slice(0, 3).join('; ')}`).join('\n'));
    expect(wrong).toEqual([]);
  });

  it('does so in several statblocks set alike', () => {
    const wrong = Array.from({ length: TABLES / 6 }, (_, at) => FIRST + at).flatMap((seed) => {
      // The same draws but for the numbers: one layout, printed three times.
      const tables = [10, 300, 600].map((first) => madeTable(seeded(seed), first));
      return readAll(tables).slice(0, 1).map((said) => `${seed} ${tables[0]?.kind}: ${said}`);
    });
    expect(wrong).toEqual([]);
  });
});
