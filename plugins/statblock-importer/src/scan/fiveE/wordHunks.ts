/** Two readings of one line compared word by word: the stretches where they differ, each with the words around it. */

export interface Hunk {
  /** The words of the first reading that the second lacks or has otherwise. */
  readonly ours: readonly string[];
  /** The words the second reading has in their place. */
  readonly theirs: readonly string[];
  /** The word before the stretch in the first reading, and the word after it; `''` at an end. */
  readonly before: string;
  readonly after: string;
  /** Where the stretch begins in the first reading, counted in words. */
  readonly at: number;
}

/** For each word of `a`, the index of the word of `b` it is matched to in a longest common run of words, or -1. */
function matching(a: readonly string[], b: readonly string[]): number[] {
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const match = a.map(() => -1);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) match[i++] = j++;
    else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) i++;
    else j++;
  }
  return match;
}

/** The stretches in which two lists of words differ, in the order of the first. */
export function hunksOf(a: readonly string[], b: readonly string[]): Hunk[] {
  const match = matching(a, b);
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && match[i] === j) {
      i++;
      j++;
      continue;
    }
    const from = i;
    const theirsFrom = j;
    while (i < a.length && match[i] === -1) i++;
    const until = i < a.length ? match[i] ?? b.length : b.length;
    j = until;
    hunks.push({ ours: a.slice(from, i), theirs: b.slice(theirsFrom, until), before: a[from - 1] ?? '', after: a[i] ?? '', at: from });
  }
  return hunks;
}

/** A text's words, split at white space. */
export function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** The stretches in which two texts differ, word by word. */
export function textHunks(ours: string, theirs: string): Hunk[] {
  return hunksOf(wordsOf(ours), wordsOf(theirs));
}
