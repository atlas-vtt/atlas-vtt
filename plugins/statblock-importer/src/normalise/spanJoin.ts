/**
 * Ligature splits: InDesign books set "fi", "fl" and "ffi" as one glyph, and the text layer breaks
 * the word there ("Diffi  culty", "fl ying"). MuPDF then puts a space where no gap is: measured on
 * 42 books, the ink of the two halves touches (gap within 0.02 em of none), while a line set tight
 * to fit has real word spaces from 0.04 em, and spaces of a tracked heading let the boxes of the
 * letters beside them overlap by 0.05 em and more. A space run between two letters is dropped only
 * where their ink is within `LIGATURE_GAP_EM` of touching.
 */

export const LIGATURE_GAP_EM = 0.03;

const LETTER = /\p{L}/u;

function isSpace(char: string | undefined): boolean {
  return char === ' ' || char === '\u00a0';
}

/** Left and right ink edge of glyph `index` from its quad (ul, ur, ll, lr). */
function edges(quads: Float32Array, index: number): readonly [number, number] {
  const at = index * 8;
  const left = Math.min(quads[at] ?? 0, quads[at + 4] ?? 0);
  const right = Math.max(quads[at + 2] ?? 0, quads[at + 6] ?? 0);
  return [left, right];
}

/**
 * Indices of the characters of `text` to keep: all but space runs inside a ligature split.
 * `charStart` is the span's first glyph in the page's `quads`.
 */
export function keptChars(text: string, quads: Float32Array, charStart: number, size: number): number[] {
  const kept: number[] = [];
  let i = 0;
  while (i < text.length) {
    if (!isSpace(text[i]) || i === 0) {
      kept.push(i++);
      continue;
    }
    let end = i;
    while (end < text.length && isSpace(text[end])) end++;
    const before = text[i - 1];
    const after = text[end];
    const split = end < text.length && before !== undefined && after !== undefined && LETTER.test(before) && LETTER.test(after)
      && Math.abs(edges(quads, charStart + end)[0] - edges(quads, charStart + i - 1)[1]) < LIGATURE_GAP_EM * size;
    if (!split) for (let k = i; k < end; k++) kept.push(k);
    i = end;
  }
  return kept;
}
