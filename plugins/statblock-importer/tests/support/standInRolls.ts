import type { RollPiece } from '../../src/atlas/atlasDice';

/**
 * Atlas's `dice.rolls` for texts whose rolls a test names: `written` maps each roll as written to the formula Atlas
 * gives it, and the stand-in cuts a text at the first of them, again and again, into words and rolls whose texts put
 * together are the text, as Atlas's answer is. What Atlas finds in a text is Atlas's test (`textRolls.test.ts`); this
 * lets the importer's tests check what the importer does with Atlas's answer.
 */
export function standInRolls(written: Readonly<Record<string, string>>): (text: string) => RollPiece[] {
  const rolls = Object.keys(written).sort((a, b) => b.length - a.length);
  return (text) => {
    const pieces: RollPiece[] = [];
    let at = 0;
    for (;;) {
      const next = rolls
        .map((roll) => ({ roll, index: text.indexOf(roll, at) }))
        .filter((found) => found.index >= 0)
        .sort((a, b) => a.index - b.index)[0];
      if (!next) break;
      if (next.index > at) pieces.push({ text: text.slice(at, next.index), formula: null });
      pieces.push({ text: next.roll, formula: written[next.roll] ?? null });
      at = next.index + next.roll.length;
    }
    if (at < text.length) pieces.push({ text: text.slice(at), formula: null });
    return pieces;
  };
}

/** What Atlas finds in the books the tests open (`toolBook`, the reader's pages, the stand-in's `dice.rolls`). */
export const bookRolls = standInRolls({
  '2d6 + 3': '2d6+3',
  '2d6': '2d6',
  '1d8 – 1': '1d8-1',
  '1d8': '1d8',
  'd20': 'd20',
  '+4': '+4',
  '+16': '+16',
  '+13': '+13',
  '+10': '+10',
});
