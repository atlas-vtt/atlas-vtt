import type { Draft } from './drafts';
import type { Word } from './frameWords';
import { VALUE_START } from './lineLabels';
import { keyOf, textOf } from './printedLines';

/** Values that ran into the next ones on their line, told by what the same label holds in the other statblocks. */

/** Two or more names with dice or a number each ("Leather -d2 Sword d4"), or one, and a rest with none ("No armor"). */
function namedValues(words: readonly Word[]): { label: Word[]; value: Word[] }[] {
  const out: { label: Word[]; value: Word[] }[] = [];
  let label: Word[] = [];
  words.forEach((word) => {
    const last = out.at(-1);
    if (VALUE_START.test(word.text) && label.length > 0) {
      out.push({ label, value: [word] });
      label = [];
    } else if (label.length === 0 && last && !/^\p{Lu}/u.test(word.text)) last.value.push(word);
    else label.push(word);
  });
  return label.length > 0 ? [...out, { label: [], value: label }] : out;
}

/** The labels whose values are one word in most statblocks. */
function singleWorded(drafts: readonly Draft[]): Set<string> {
  const counts = new Map<string, { all: number; one: number }>();
  for (const draft of drafts) {
    if (draft.kind !== 'value') continue;
    const key = keyOf(textOf(draft.label));
    const seen = counts.get(key) ?? { all: 0, one: 0 };
    counts.set(key, { all: seen.all + 1, one: seen.one + Number(draft.value.length === 1) });
  }
  return new Set([...counts].filter(([, { all, one }]) => all >= 3 && one >= 0.6 * all).map(([key]) => key));
}

/** A label whose values are one word in most statblocks ("Morale 7") lets go of what follows that word with a capital: values of their own. */
export function withoutTails(blocks: readonly (readonly Draft[])[]): Draft[][] {
  const single = singleWorded(blocks.flat());
  return blocks.map((own) => own.flatMap((draft): Draft[] => {
    const [head, ...tail] = draft.value;
    if (draft.kind !== 'value' || !head || !/^\p{Lu}/u.test(tail[0]?.text ?? '') || !single.has(keyOf(textOf(draft.label)))) return [draft];
    return [{ ...draft, value: [head] }, ...namedValues(tail).map(({ label, value }): Draft => ({ ...draft, kind: label.length > 0 ? 'entry' : 'text', label, value }))];
  }));
}
