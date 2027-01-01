import { describe, expect, it } from 'vitest';
import { readSchema, type SchemaRead } from '../../src/bookSchema/bookSchema';
import type { FrameCorrection, PrintedPlace, SchemaCorrection, TokenRole } from '../../src/bookSchema/schemaTypes';
import { BEASTS, beastPage, bold, noGlyphs, plain, printed, type Print, type Set } from './printedPage';

/** Numbers pointed at for the token: each is known by the words it stands in, whatever else is said of its line. */

const { lines, frames } = beastPage(BEASTS);
const LINES = 6;
/** The beasts with the line `nth` of each set as `runs` says. */
const withLine = (nth: number, runs: (beast: number) => readonly (Print & { readonly at?: number })[]): Set[] => lines.map((line, at) => (at % LINES === nth ? { ...line, runs: runs(Math.floor(at / LINES)) } : line));
const on = (frame: number, correction: SchemaCorrection): FrameCorrection => ({ frame, correction });

/** Where `text` stands on line `nth` of a beast. */
function wordsAt(page: readonly Set[], beast: number, nth: number, text: string): PrintedPlace {
  const line = printed(page)[beast * LINES + nth];
  for (const span of line?.spans ?? []) {
    const from = span.text.indexOf(text);
    if (from >= 0) return { page: 0, rects: [[span.bbox[0] + (from * span.size) / 2, span.bbox[1], span.bbox[0] + ((from + text.length) * span.size) / 2, span.bbox[3]]] };
  }
  throw new Error(`"${text}" is not on the line.`);
}
const role = (which: TokenRole, at: PrintedPlace | null): SchemaCorrection => ({ kind: 'role', role: which, at });
const read = (page: readonly Set[], ...corrections: readonly FrameCorrection[]): SchemaRead => readSchema(printed(page), frames, noGlyphs, corrections);
const taken = ({ tokens }: SchemaRead, which: TokenRole): (string | null | undefined)[] => tokens.map((own) => own[which]?.value);

describe('a row of numbers under pictures', () => {
  const page = withLine(1, (n) => [plain(`${9 + n}`), plain(`${88 + n}`, { at: 95 } as object), plain(`${189 + n}`, { at: 140 } as object), plain(`P${n}`, { at: 195 } as object)]);
  const hits = on(0, role('hit-points', wordsAt(page, 0, 1, '189')));
  const armour = on(0, role('armour', wordsAt(page, 0, 1, '88')));

  it('gives every statblock both, one pointed at after the other in either order', () => {
    for (const said of [[hits, armour], [armour, hits]]) {
      const now = read(page, ...said);
      expect([taken(now, 'hit-points'), taken(now, 'armour')]).toEqual([['189', '190', '191', '192', '193'], ['88', '89', '90', '91', '92']]);
    }
  });

  it('keeps them when a number between them becomes a value of its own, and lets that one be carried beside them', () => {
    const now = read(page, hits, on(1, role('armour', wordsAt(page, 1, 1, '10'))), on(0, { kind: 'value', at: wordsAt(page, 0, 1, '88'), label: 'Guard' }));
    expect([taken(now, 'hit-points'), taken(now, 'armour')]).toEqual([['189', '190', '191', '192', '193'], ['9', '10', '11', '12', '13']]);
    expect(now.blocks.map(({ items }) => items.find((item) => item.label === 'Guard')?.value)).toEqual(['88', '89', '90', '91', '92']);
  });

  it('leaves the lines of the sheet as they were', () => {
    expect(read(page, hits, armour).blocks).toEqual(read(page).blocks);
  });
});

describe('two numbers on one line', () => {
  const page = withLine(1, (n) => [bold('Armour'), plain(`${11 + n} Quick +${n} (${10 + n})`)]);
  const quick = on(0, role('initiative', wordsAt(page, 0, 1, '+0')));

  it('are each the token\u2019s: the one behind a word of its own, and the one the line opens with, now that the other is known', () => {
    expect(taken(read(page), 'armour')).toEqual([null, null, null, null, null]);
    const now = read(page, quick);
    expect([taken(now, 'initiative'), taken(now, 'armour')]).toEqual([['+0', '+1', '+2', '+3', '+4'], ['11', '12', '13', '14', '15']]);
  });

  it('stay so when one is pointed at elsewhere on another statblock, which alone has it so', () => {
    const now = read(page, quick, on(1, role('armour', wordsAt(page, 1, 1, '(11)'))));
    expect([taken(now, 'initiative'), taken(now, 'armour')]).toEqual([['+0', '+1', '+2', '+3', '+4'], ['11', '11', '13', '14', '15']]);
  });

  it('stay known when another number is pointed at for the one behind the word, on a statblock set alike', () => {
    const now = read(page, quick, on(2, role('initiative', wordsAt(page, 2, 3, '30'))));
    expect([taken(now, 'initiative'), taken(now, 'armour')]).toEqual([['+0', '20', '30', '50', '40'], ['11', '12', '13', '14', '15']]);
  });

  it('are found by their word as well, where the user points at that', () => {
    expect(taken(read(page, on(0, role('initiative', wordsAt(page, 0, 1, 'Quick')))), 'initiative')).toEqual(['+0', '+1', '+2', '+3', '+4']);
  });

  it('take none from a statblock that prints the word twice, nor from one that does not print it', () => {
    const uneven = page.map((line, at): Set => (at === LINES + 3 ? { ...line, runs: [bold('Speed'), plain('5 Quick 9')] } : at === 2 * LINES + 1 ? { ...line, runs: [bold('Armour'), plain('13')] } : line));
    expect(taken(read(uneven, quick), 'initiative')).toEqual(['+0', undefined, undefined, '+3', '+4']);
  });
});

it('finds the number before its word', () => {
  const page = withLine(3, (n) => [plain(`${n + 4} wounds, slow`)]);
  expect(taken(read(page, on(2, role('hit-points', wordsAt(page, 2, 3, '6')))), 'hit-points')).toEqual(['4', '5', '6', '7', '8']);
});

describe('a number whose sign stands apart from it', () => {
  const SPOKEN = ['d10 - 1', 'd10 + 2', 'd10', 'd8 \u2013 3', 'd10 - 1'];
  const page = withLine(3, (n) => [bold('Initiative'), plain(SPOKEN[n] ?? '')]);
  const one = on(0, role('initiative', { page: 0, rects: [[137, 92, 145, 102]] }));

  it('is pointed at with the sign the page prints, there and in the statblocks set alike', () => {
    const now = read(page, one);
    expect(taken(now, 'initiative')).toEqual(['-1', '+2', 'd10', '\u20133', '-1']);
    expect(now.tokens[0]?.initiative?.places, 'the sign is shown with it').toEqual([{ page: 0, rects: [[125, 92, 140, 102]] }]);
  });

  it('is the dice with what is added to them, where those are pointed at', () => {
    expect(taken(read(page, on(0, role('initiative', wordsAt(page, 0, 3, 'd10')))), 'initiative')).toEqual(['d10-1', 'd10+2', 'd10', 'd8\u20133', 'd10-1']);
  });

  it('stays open where the dash may stand between the label and the value, and takes no other number for it', () => {
    const dashed = withLine(3, (n) => [bold('Quick'), plain(`- ${n + 1}`)]);
    const now = read(dashed, on(0, role('initiative', wordsAt(dashed, 0, 3, '1'))));
    expect(now.tokens.map((own) => [own.initiative?.value, own.initiative?.doubt])).toEqual(Array.from({ length: 5 }, () => [null, 'the sign before it is unclear']));
  });

  it('is signed once the user drags over both', () => {
    const dashed = withLine(3, (n) => [bold('Quick'), plain(`- ${n + 1}`)]);
    expect(taken(read(dashed, on(0, role('initiative', wordsAt(dashed, 0, 3, '- 1')))), 'initiative')[0]).toBe('-1');
  });
});

describe('a number in a table as printed', () => {
  /** Large numbers under a head, the name of each line under its first number; `n` tells the statblocks apart. */
  const own = (n: number): Set[] => {
    const [x, y] = [50, 50 + n * 200];
    const cells = (at: number, texts: readonly string[], size: number): Set => ({ x, y: y + at, runs: texts.map((text, column) => ({ ...plain(text, { size }), at: x + column * 60 })) });
    return [{ x, y, runs: [bold(BEASTS[n]?.name ?? '', { size: 14, color: 0x800000 })] }, cells(30, ['BODY', 'GUARD', 'QUICK'], 8), cells(42, [`${n + 2}`, `${n + 13}`, `${n + 24}`], 20), cells(62, ['CLAW'], 8), cells(78, [`${n + 35}`, `${n + 46}`, `${n + 57}`], 20), cells(98, ['TAIL'], 8)];
  };
  const page = [0, 1, 2].flatMap(own);
  const drawn = [0, 1, 2].map((n) => ({ parts: [{ page: 0, rect: [46, 48 + n * 200, 300, 160 + n * 200] as const }] }));
  const at = (n: number, column: number, down: number): PrintedPlace => ({ page: 0, rects: [[50 + column * 60, 50 + n * 200 + down, 80 + column * 60, 70 + n * 200 + down]] });

  it('is found in the others under the same names, though every line of the table is set alike', () => {
    const now = readSchema(printed(page), drawn, noGlyphs, [on(0, role('armour', at(0, 1, 42))), on(1, role('initiative', at(1, 2, 78)))]);
    expect([taken(now, 'armour'), taken(now, 'initiative')]).toEqual([['13', '14', '15'], ['57', '58', '59']]);
  });
});
