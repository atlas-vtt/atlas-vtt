/**
 * Ligature splits: InDesign books set "fi", "fl" and "ffi" as one glyph, and the text layer breaks
 * the word there ("Diffi  culty", "fl ying"). MuPDF then puts a space where no gap is: measured on
 * one book, the ink of the two halves touches (gap 0.000 em), while the narrowest real word
 * space was 0.16 em and the median 0.24 em. A space run between two letters whose ink is closer
 * than `LIGATURE_GAP_EM` is dropped.
 */

export const LIGATURE_GAP_EM = 0.1;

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
      && edges(quads, charStart + end)[0] - edges(quads, charStart + i - 1)[1] < LIGATURE_GAP_EM * size;
    if (!split) for (let k = i; k < end; k++) kept.push(k);
    i = end;
  }
  return kept;
}
