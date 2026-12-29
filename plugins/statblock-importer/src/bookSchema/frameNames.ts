import { evidenceOf } from './bookEvidence';
import type { Flow } from './frameColumns';
import { rowOf, type Word } from './frameWords';
import { keyOf, lineText, linesOf, textOf } from './printedLines';
import type { Draft } from './drafts';

/** The name of each statblock of a kind, found among the lines at the head of its frame, and the frame without it. */

export interface NameAt {
  readonly flow: number;
  readonly row: number;
  readonly rows: number;
  readonly name: readonly Word[];
  readonly label: readonly Word[];
  readonly rest: readonly Word[];
}

interface HeadLine { readonly flow: number; readonly row: number; readonly text: string; readonly words: readonly Word[] }

const sized = (words: readonly Word[]): number => Math.max(0, ...words.filter((word) => /\p{L}/u.test(word.text)).map((word) => word.size));

function headLines(flows: readonly Flow[]): HeadLine[] {
  const out: HeadLine[] = [];
  for (const [flow, own] of flows.entries()) {
    if (own.kind !== 'rows') break;
    linesOf(own.rows, own.right).forEach((line, row) => out.push({ flow, row, text: lineText(line), words: line.row.words.slice(line.start) }));
    if (out.length >= 4) break;
  }
  return out.slice(0, 5);
}

/** The size of most of the frame's words. */
function bodySize(flows: readonly Flow[]): number {
  const sizes = flows.flatMap((flow) => (flow.kind === 'rows' ? flow.rows.flatMap((row) => row.words.map((word) => word.size)) : [])).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] ?? 9;
}

const styleOf = (words: readonly Word[]): string => {
  const word = words.find((each) => /\p{L}/u.test(each.text)) ?? words[0];
  return word ? `${word.face}|${word.bold}|${word.italic}|${word.color}|${Math.round(word.size)}` : '';
};

/** "Bird of prey" in small capitals: smaller, and else set as the first word. */
const smallCapital = (word: Word, first: Word | undefined): boolean => first !== undefined && word.face === first.face && word.bold === first.bold && word.color === first.color && !/\d/.test(word.text);

/** Where the statblock goes on in the line of its name; the line's length where it does not. */
function endOfName(words: readonly Word[], size: number, common: ReadonlySet<string>): number {
  const first = words[0];
  const other = words.findIndex((word, at) => at > 0 && ((common.has(keyOf(word.text)) && (word.size !== first?.size || word.bold !== first.bold)) || (word.size < 0.8 * size && /[\p{L}\d]/u.test(word.text) && !smallCapital(word, first)) || word.x0 - (words[at - 1]?.x1 ?? 0) > 2.5 * size));
  return other > 0 ? other : words.length;
}

const depthAfter = (words: readonly Word[]): number => [...textOf(words)].reduce((depth, char) => depth + (char === '(' ? 1 : char === ')' ? -1 : 0), 0);
const beforeColon = (text: string): string => keyOf(/^([^:]{2,60}):/.exec(text)?.[1] ?? '');

/**
 * A name the statblock runs on from: "Old Tom (cat, fat): Bite d4. HP 2", "Old Tom - sleeps by day". Words that other
 * statblocks print before their colon as well ("Sample creature: Old Tom") are a label, and the name stands behind them.
 */
function runInName(lines: readonly HeadLine[], chosen: HeadLine, heads: ReadonlyMap<string, number>): NameAt | null {
  let words = [...chosen.words];
  let rows = 1;
  // A bracket that opens on the name's line closes on the next.
  while (depthAfter(words) > 0 && rows < 3) {
    const next = lines.find((line) => line.flow === chosen.flow && line.row === chosen.row + rows);
    if (!next) break;
    words = [...words, ...next.words];
    rows++;
  }
  // A bracket that holds a sentence is no part of the name: "Imp (These small devils have ...".
  const bracket = words.findIndex((word, index) => index > 0 && word.text.startsWith('('));
  const closing = words.findIndex((word, index) => index >= bracket && word.text.includes(')'));
  if (bracket > 0 && bracket < chosen.words.length && (closing < 0 ? words.length : closing) - bracket >= 7) return { flow: chosen.flow, row: chosen.row, rows: 1, label: [], name: chosen.words.slice(0, bracket), rest: chosen.words.slice(bracket) };
  // "Codename: Magpie": one word before a colon says what the name is.
  if (words[0]?.text.endsWith(':') && words.length >= 2 && words.length <= 6 && words.slice(1).every((word) => /^\p{Lu}/u.test(word.text))) return { flow: chosen.flow, row: chosen.row, rows, label: words.slice(0, 1), name: words.slice(1), rest: [] };
  const at = words.findIndex((word, index) => index > 0 && index <= 9 && (word.text.endsWith(':') || /^[\u2013\u2014-]$/.test(word.text)) && depthAfter(words.slice(0, index + 1)) <= 0);
  const [name, rest] = [words.slice(0, at + 1), words.slice(at + 1)];
  if (at < 1 || rest.length === 0) return null;
  // "HP: 20, AC: 1" opens with a value, not with a name.
  if (/^[+\u2212\u2013-]?\d+[,;.]?$/.test(rest[0]?.text ?? '') && textOf(name).endsWith(':')) return null;
  const place = { flow: chosen.flow, row: chosen.row, rows };
  const prefix = textOf(name).endsWith(':') ? heads.get(`${beforeColon(textOf(words))}:`) ?? 0 : 0;
  if (prefix >= 2) return { ...place, label: name, name: rest, rest: [] };
  if (!/\d/.test(textOf(rest)) && styleOf(rest) === styleOf(name)) return null;
  return { ...place, label: [], name: name.filter((word, index) => index < at || word.text.length > 1), rest };
}

function nameOf(flows: readonly Flow[], heads: ReadonlyMap<string, number>, common: ReadonlySet<string>, style?: string): NameAt | null {
  const lines = headLines(flows);
  const worded = lines.filter((line) => /\p{L}{2}/u.test(line.text));
  const tallest = Math.max(0, ...worded.map((line) => sized(line.words)));
  // A line others print word for word is no name where a line of its own stands as large beside it (a maker's name over ten machines); alone it is a creature printed twice.
  const single = worded.filter((line) => (heads.get(keyOf(line.text)) ?? 0) < 2);
  const own = single.some((line) => sized(line.words) >= 0.9 * tallest) ? single : worded;
  const top = own[0];
  if (!top) return null;
  const largest = Math.max(...own.map((line) => sized(line.words)));
  const chosen = own.find((line) => styleOf(line.words) === style) ?? (sized(top.words) >= 0.6 * largest ? top : own.find((line) => sized(line.words) >= 0.97 * largest && !common.has(keyOf(line.text))) ?? top);
  const size = sized(chosen.words);
  // "Name  Old Tom   rep 5": the line's largest run is the name, the words around it are values of their own.
  const runIn = runInName(lines, chosen, heads);
  if (runIn) return runIn;
  const small = Math.max(0, chosen.words.findIndex((word) => word.size >= 0.75 * size && /\p{L}/u.test(word.text)));
  const words = chosen.words.slice(small);
  const end = endOfName(words, size, common);
  const found = { flow: chosen.flow, row: chosen.row, label: chosen.words.slice(0, small), name: words.slice(0, end), rest: words.slice(end) };
  const next = lines.find((line) => line.flow === chosen.flow && line.row === chosen.row + 1);
  const [a, b] = [words[0], next?.words[0]];
  const wraps = found.rest.length === 0 && a !== undefined && b !== undefined && b.size >= 0.95 * size && a.bold === b.bold && a.color === b.color && size > 1.15 * bodySize(flows);
  return wraps && next ? { ...found, name: [...found.name, ...next.words], rows: 2 } : { ...found, rows: 1 };
}

/** Ornaments at either end are drawn around a name, not part of it ("\u00b7 Old Tom \u00b7"). */
function withoutMarks(words: readonly Word[]): readonly Word[] {
  const isMark = (word: Word | undefined): boolean => word !== undefined && /^[\u00b7\u2022\u25cf\u25a0\u25c6\u2605\u2606*~|\u2013\u2014-]+$/.test(word.text);
  let [from, to] = [0, words.length];
  while (from < to && isMark(words[from])) from++;
  while (to > from && isMark(words[to - 1])) to--;
  return to > from ? words.slice(from, to) : words;
}

export function namesOf(flows: readonly (readonly Flow[])[]): (NameAt | null)[] {
  const heads = new Map<string, number>();
  for (const own of flows) for (const key of new Set(headLines(own).flatMap((line) => [keyOf(line.text), ...(line.text.includes(':') ? [`${beforeColon(line.text)}:`] : [])]))) heads.set(key, (heads.get(key) ?? 0) + 1);
  const { common } = evidenceOf(flows);
  const guessed = flows.map((own) => nameOf(own, heads, common));
  // Most names of a kind are set alike: where one is not, the head line that is takes its place.
  const styles = new Map<string, number>();
  for (const name of guessed) if (name) styles.set(styleOf(name.name), (styles.get(styleOf(name.name)) ?? 0) + 1);
  const [style, count] = [...styles].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0] ?? ['', 0];
  const chosen = count >= 0.5 * flows.length && count >= 2 ? flows.map((own) => nameOf(own, heads, common, style)) : guessed;
  return chosen.map((name) => name && { ...name, name: withoutMarks(name.name) });
}

/** The frame's flows without the name; what stands beside it on its line keeps its place. */
export function withoutName(flows: readonly Flow[], name: NameAt | null): Flow[] {
  if (!name) return [...flows];
  return flows.flatMap((flow, index): Flow[] => {
    if (index !== name.flow || flow.kind !== 'rows') return [flow];
    const rows = flow.rows.filter((_, row) => row < name.row || row >= name.row + name.rows);
    const before = rows.filter((row) => row.y0 < (name.name[0]?.y0 ?? 0));
    const beside = [...name.label, ...name.rest];
    // A name whose bracket closes on the next line has words of both beside it: each stays in its line.
    const line = flow.rows.slice(name.row, name.row + name.rows).flatMap((row) => {
      const own = row.words.filter((word) => beside.includes(word));
      return own.length > 0 ? [rowOf(row.part, own)] : [];
    });
    const after = rows.slice(before.length);
    // What runs on behind the name goes on in the next line.
    const runsOn = line.length > 0 && name.label.length === 0 && [name.rest, name.rest.slice(-1)].some((own) => styleOf(own) === styleOf(after[0]?.words ?? []));
    const pieces = runsOn ? [before, [...line, ...after]] : [before, line, after];
    return pieces.flatMap((each) => (each.length > 0 ? [{ kind: 'rows' as const, rows: each, right: flow.right }] : []));
  });
}

/** The name of each statblock as its first draft. A bracket after the name ("Wight (Medium undead) (450 XP)") where most names of the kind have one: lines of their own. */
export function nameDrafts(names: readonly (NameAt | null)[]): Draft[][] {
  const cut = nameTails(names);
  const draft = (kind: 'name' | 'text', value: Word[]): Draft => ({ kind, label: [], value, heading: null });
  return names.map((own) => {
    if (!own) return [];
    const { name, tails } = cut(own);
    return [draft('name', name), ...tails.map((tail) => draft('text', tail))];
  });
}

function nameTails(names: readonly (NameAt | null)[]): (name: NameAt) => { name: Word[]; tails: Word[][] } {
  const bracket = (words: readonly Word[]): number => words.findIndex((word, at) => at > 0 && word.text.startsWith('('));
  const usual = names.filter((name) => name && bracket(name.name) > 0).length >= 0.5 * names.length;
  return ({ name }) => {
    const cut = usual ? bracket(name) : -1;
    if (cut <= 0) return { name: [...name], tails: [] };
    const tails: Word[][] = [];
    for (const word of name.slice(cut)) {
      const last = tails.at(-1);
      if (!last || (word.text.startsWith('(') && textOf(last).endsWith(')'))) tails.push([word]);
      else last.push(word);
    }
    return { name: name.slice(0, cut), tails };
  };
}
