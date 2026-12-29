import type { Draft } from './drafts';
import type { Row, Word } from './frameWords';
import { keyOf, textOf } from './printedLines';

/**
 * Every word of a frame stands in one draft, whatever cut the page: a word in none is put back where it is printed, a
 * word in two stays in the first. Told by the words' places alone, so no rule of the cutting can lose one unseen.
 */

/** A word is told from every other by where it stands. */
export const placeOfWord = (word: Word): string => `${word.page}:${word.x0.toFixed(1)}:${word.y0.toFixed(1)}`;
const wordsIn = (draft: Draft): Word[] => [...draft.label, ...draft.value];

/** The drafts without the words an earlier one has. */
function once(drafts: readonly Draft[]): Draft[] {
  const taken = new Set<string>();
  const fresh = (word: Word): boolean => {
    const place = placeOfWord(word);
    const first = !taken.has(place);
    taken.add(place);
    return first;
  };
  return drafts.map((draft) => ({ ...draft, label: draft.label.filter(fresh), value: draft.value.filter(fresh) })).filter((draft, at) => wordsIn(draft).length > 0 || wordsIn(drafts[at] as Draft).length === 0);
}

/** The words of the rows no draft has, those side by side together, each with the last word before them that a draft has. */
function strays(rows: readonly Row[], held: ReadonlySet<string>): { readonly after: string | null; readonly words: Word[] }[] {
  const out: { after: string | null; words: Word[] }[] = [];
  let after: string | null = null;
  let open = false;
  for (const word of rows.flatMap((row) => row.words).filter((each) => !each.symbol)) {
    if (held.has(placeOfWord(word))) {
      after = placeOfWord(word);
      open = false;
    } else if (open) out.at(-1)?.words.push(word);
    else {
      out.push({ after, words: [word] });
      open = true;
    }
  }
  return out;
}

/** `rows` are the frame's as printed, `drafts` what was made of them. */
export function withEveryWord(rows: readonly Row[], drafts: readonly Draft[]): Draft[] {
  const out = once(drafts);
  const held = new Set(out.flatMap(wordsIn).map(placeOfWord));
  // The names over a table set twice side by side are said once.
  const heads = new Set(out.filter((draft) => draft.table !== undefined && draft.kind === 'heading').map((draft) => keyOf(textOf(wordsIn(draft)))));
  for (const { after, words } of strays(rows, held).reverse()) {
    if (heads.has(keyOf(textOf(words))) || !/[\p{L}\p{N}]/u.test(textOf(words))) continue;
    const at = after === null ? -1 : out.findIndex((draft) => wordsIn(draft).some((word) => placeOfWord(word) === after));
    out.splice(Math.max(at, out[0]?.kind === 'name' ? 0 : -1) + 1, 0, { kind: 'text', label: [], value: words, heading: out[at]?.heading ?? null });
  }
  return out;
}
