import { nameable } from './lineLabels';
import { firstLook, keyOf, textOf, type Line } from './printedLines';

/** Labels in the text's own look: told by coming back at the beginning of other statblocks' lines. */

interface Opening { readonly frames: Set<number>; readonly next: Set<string>; readonly looks: Set<string> }

/** The first words of a line, one more each time, that could be a label. */
function beginnings(line: Line): { key: string; next: string }[] {
  const words = line.row.words.slice(line.start);
  const out: { key: string; next: string }[] = [];
  for (let count = 1; count <= Math.min(4, words.length - 1); count++) {
    const taken = words.slice(0, count);
    const [last, before] = [taken.at(-1)?.text ?? '', taken.at(-2)?.text ?? ''];
    if (/\d/.test(last) || /[,;.:]$/.test(before)) break;
    const text = textOf(taken);
    if (!/^\p{Ll}/u.test(last) && nameable(text) && !/[,;.]$/.test(text)) out.push({ key: keyOf(text), next: words[count]?.text ?? '' });
  }
  return out;
}

function seenIn(frames: readonly (readonly Line[])[]): Map<string, Opening> {
  const seen = new Map<string, Opening>();
  frames.forEach((lines, frame) => {
    for (const line of lines) for (const { key, next } of beginnings(line)) {
      const own = seen.get(key) ?? { frames: new Set(), next: new Set(), looks: new Set() };
      own.frames.add(frame);
      own.next.add(next);
      own.looks.add(firstLook(line) ?? '');
      seen.set(key, own);
    }
  });
  return seen;
}

/** The capitalised words that open lines in several statblocks, with the number of statblocks. */
export function openingWords(frames: readonly (readonly Line[])[]): Map<string, number> {
  const seen = seenIn(frames);
  const least = Math.max(2, 0.3 * frames.length);
  /** The label ends where the statblocks go on with other words, or with a value. */
  const whole = ([key, { frames: own, next }]: [string, Opening]): boolean => {
    const longer = [...seen].some(([other, { frames: theirs }]) => other.startsWith(`${key} `) && theirs.size >= 0.9 * own.size);
    const shorter = [...seen].some(([other, { frames: theirs }]) => key.startsWith(`${other} `) && theirs.size > own.size / 0.9 && theirs.size >= least);
    return !longer && !shorter && (next.size >= 2 || [...next].some((word) => /^[\d+\-\u2212\u2013(]/.test(word)));
  };
  const labels = [...seen].filter((each) => each[1].frames.size >= least && whole(each));
  // One word that opens many lines of a look ("Medium dragon", "Medium humanoid") is no label; a statblock sets several in it.
  const looks = new Map<string, number>();
  for (const [, own] of labels) for (const look of own.looks) looks.set(look, (looks.get(look) ?? 0) + 1);
  const out = new Map<string, number>();
  for (const [key, own] of labels) if ([...own.looks].some((look) => (looks.get(look) ?? 0) >= 3)) out.set(key, own.frames.size);
  return out;
}
