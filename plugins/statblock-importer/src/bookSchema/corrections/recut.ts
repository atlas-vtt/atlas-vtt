import type { Word } from '../frameWords';
import type { Draft } from '../drafts';
import { wordsOf } from './markedWords';

/** A statblock's drafts cut anew at words the user marked. Every other word stays where it was read. */

export const textDraft = (words: readonly Word[], from: Draft): Draft => ({ kind: 'text', label: [], value: [...words], heading: from.heading });

/** A table with only these of its words; one with a single line left is that line. */
function keptGrid({ grid, ...draft }: Draft & { readonly grid: NonNullable<Draft['grid']> }, words: readonly Word[]): Draft {
  const value = draft.value.filter((word) => words.includes(word));
  const rows = grid.rows.map((row) => row.map((cell) => cell.filter((word) => words.includes(word))));
  const filled = rows.filter((row) => row.some((cell) => cell.length > 0));
  // Its first line went: what stands first now names nothing.
  const named = grid.named && filled[0] === rows[0];
  return filled.length < 2 ? { ...draft, value } : { ...draft, value, grid: { named, rows: filled } };
}

/** The draft with only these of its words; a value that lost its label is text, and so is a label that lost its value. */
export function keeping(draft: Draft, words: readonly Word[]): Draft {
  const label = draft.label.filter((word) => words.includes(word));
  const value = draft.value.filter((word) => words.includes(word));
  if (draft.grid) return keptGrid({ ...draft, grid: draft.grid }, words);
  if (draft.kind === 'name' || draft.kind === 'text' || draft.kind === 'heading') return { ...draft, label, value };
  const named = label.length === draft.label.length && (value.length > 0 || draft.value.length === 0);
  if (!named) return textDraft([...label, ...value], draft);
  return { ...draft, label, value, ...(draft.cells ? { cells: draft.cells.map((cell) => ({ ...cell, words: cell.words.filter((word) => words.includes(word)) })) } : {}) };
}

/** Puts `made` where the marked words stood; what stood behind them in their draft becomes text, or goes to `rest`. */
export function carved(drafts: readonly Draft[], marked: ReadonlySet<Word>, made: (rest: Word[], from: Draft) => Draft, takesRest = false): Draft[] {
  const out: Draft[] = [];
  let inserted = false;
  for (const draft of drafts) {
    const words = wordsOf(draft);
    const at = words.findIndex((word) => marked.has(word));
    if (at < 0) {
      out.push(draft);
      continue;
    }
    // A table keeps the cells the marked words were not in.
    if (draft.grid) {
      const left = words.filter((word) => !marked.has(word));
      if (left.length > 0) out.push(keeping(draft, left));
      if (!inserted) out.push(made([], draft));
      inserted = true;
      continue;
    }
    const before = words.slice(0, at);
    const after = words.slice(at).filter((word) => !marked.has(word));
    if (before.length > 0) out.push(keeping(draft, before));
    if (!inserted) out.push(made(takesRest ? after : [], draft));
    if (after.length > 0 && (inserted || !takesRest)) out.push(textDraft(after, draft));
    inserted = true;
  }
  return out;
}

export function namedBy(drafts: readonly Draft[], name: readonly Word[]): Draft[] {
  const marked = new Set(name);
  // What was taken for the name is a line of the statblock.
  const cut = carved(drafts.map((draft) => (draft.kind === 'name' ? { ...draft, kind: 'text' } : draft)), marked, (_, from) => ({ ...textDraft(name, from), kind: 'name', sure: true }));
  const at = cut.findIndex((draft) => draft.kind === 'name');
  return [...cut.slice(at, at + 1), ...cut.slice(0, at), ...cut.slice(at + 1)].filter((draft) => wordsOf(draft).length > 0);
}

export interface MarkedValue { readonly value: readonly Word[]; readonly label: readonly Word[]; readonly typed?: string }

export function valuedBy(drafts: readonly Draft[], { value, label, typed }: MarkedValue, sure: boolean): Draft[] {
  return carved(drafts, new Set([...label, ...value]), (_, from) => ({ kind: 'value', label: [...label], value: [...value], heading: from.heading, sure, ...(typed === undefined ? {} : { typed }) }));
}

/** An entry named by these words: its text is what follows them in their draft, else the text that comes next. */
export function enteredBy(drafts: readonly Draft[], name: readonly Word[], sure: boolean): Draft[] {
  const cut = carved(drafts, new Set(name), (rest, from) => ({ kind: 'entry', label: [...name], value: rest, heading: from.kind === 'name' ? null : from.heading, sure }), true);
  const at = cut.findIndex((draft) => draft.kind === 'entry' && draft.label[0] === name[0]);
  const [entry, next] = [cut[at], cut[at + 1]];
  if (!entry || entry.value.length > 0 || next?.kind !== 'text') return cut;
  return [...cut.slice(0, at), { ...entry, value: next.value }, ...cut.slice(at + 2)];
}

/** The drafts that begin with a marked word, taken into the one before them. */
export function joinedBy(drafts: readonly Draft[], marked: ReadonlySet<Word>, sure: boolean): Draft[] {
  const out: Draft[] = [];
  for (const draft of drafts) {
    const last = out.at(-1);
    const [first] = wordsOf(draft);
    if (last && first && marked.has(first)) out[out.length - 1] = { ...last, value: [...last.value, ...wordsOf(draft)], sure: last.sure === true || sure };
    else out.push(draft);
  }
  return out;
}
