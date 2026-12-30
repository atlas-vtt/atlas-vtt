import { similarity } from '../sameValue';
import { plain, sameLabel, tight } from './measure';
import type { Atom } from './truthAtoms';
import { pairsIn, piecesOf, type WrittenCell } from './written';

/**
 * Whether each value of the truth stands where a user of the note would find it: under the label the
 * book prints for it (or in a line without a label where the book prints none), whole or as a piece the
 * eye takes out of it (`piecesOf`), with its sign and its dice.
 */

export type Verdict = 'right' | 'mislabelled' | 'inside' | 'missing';

export interface Judged {
  readonly atom: Atom;
  readonly verdict: Verdict;
  /** The template key that holds it. */
  readonly key: string | null;
  /** Wrong, and the note shows something undoubted in its place: a value under its label, or it under another. */
  readonly silent: boolean;
  /** Right, and doubted all the same. */
  readonly falseDoubt: boolean;
  /** What the note shows instead. */
  readonly shown: string;
}

const LONG = 60;
const LINE = 120;
/** Numbers, dice and their signs, in order. */
const numbersOf = (text: string): string => (tight(text).match(/[+-]?\d*d?\d+/g) ?? []).join(' ');

/** The same value: letter for letter without spaces, or a long text with a few letters apart and every number the same. */
export function sameWritten(truth: string, read: string): boolean {
  const [a, b] = [tight(truth), tight(read)];
  if (a === b) return true;
  if (/^-?\d+(\.\d+)?$/.test(a)) return b.replace(/^\+/, '').replace(/,(?=\d{3})/g, '') === a || b.replace(/(?<=^\d+)(st|nd|rd|th)$/, '') === a;
  return a.length > LONG && numbersOf(truth) === numbersOf(read) && similarity(plain(truth), plain(read)) >= 0.9;
}

/** "Str" is the printed form of "strength". */
function sameOwn(truth: string, read: string): boolean {
  const [a, b] = [tight(truth), tight(read)];
  return sameLabel(truth, read) || (b.length >= 3 && a.startsWith(b) && !/\s/.test(read.trim()));
}

/** Whether a cell stands under one of the labels the book prints for the value. */
function underLabel(atom: Atom, cell: WrittenCell): boolean {
  if (atom.kind === 'name') return cell.key === 'name';
  const names = [cell.own, cell.label].filter((each): each is string => each !== null && each !== '');
  if (atom.kind === 'entry') return names.some((each) => sameLabel(atom.own ?? '', each));
  if (atom.labels === undefined) return true;
  return atom.labels.some((label) => (label === null ? cell.label === '' || cell.own !== null : names.some((each) => sameLabel(label, each))));
}

const wholeOf = (cell: WrittenCell): string[] => (cell.own ? [cell.value, `${cell.own} ${cell.value}`] : [cell.value]);

/** An unlabelled word or two inside a short line that has no label ("Medium undead, lawful evil"). */
function inLine(value: string, cell: WrittenCell): boolean {
  const text = plain(cell.value);
  const wanted = plain(value);
  if (text.length > LINE || cell.label !== '' || wanted.length < 2 || /^[+-]?\d+$/.test(wanted)) return false;
  return ` ${text.replace(/[,;()]/g, ' ').replace(/\s+/g, ' ')} `.includes(` ${wanted.replace(/[,;()]/g, ' ').replace(/\s+/g, ' ')} `);
}

/** A long text known by its first and last words and their count. */
function sameBrief(brief: NonNullable<Atom['brief']>, read: string): boolean {
  const said = tight(read);
  const words = read.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
  return said.startsWith(tight(brief.first)) && said.endsWith(tight(brief.last)) && Math.abs(words - brief.words) <= Math.max(1, 0.04 * brief.words);
}

const matches = (atom: Atom, text: string): boolean => (atom.brief ? sameBrief(atom.brief, text) : atom.values.some((value) => sameWritten(value, text)));

/** The piece of the cell that shows the value; one that answered already does not answer again. */
function shows(atom: Atom, cell: WrittenCell, taken: ReadonlySet<string>): string | null {
  const named = atom.kind === 'pair' ? `${atom.own ?? ''}=` : '';
  const said = (texts: readonly string[]): string | null => {
    const found = texts.find((text) => !taken.has(named + tight(text)) && matches(atom, text));
    return found === undefined ? null : named + tight(found);
  };
  if (atom.kind === 'name') return said([cell.value, ...piecesOf(cell.value)]);
  if (atom.kind === 'entry') return said([cell.value]);
  if (atom.kind === 'pair') {
    const pairs = cell.own !== null && sameOwn(atom.own ?? '', cell.own) ? [cell.value, ...piecesOf(cell.value)] : cell.label !== '' && sameOwn(atom.own ?? '', cell.label) ? [cell.value, ...piecesOf(cell.value)] : [];
    return said([...pairs, ...pairs.map((pair) => pair.replace(/%$/, '')), ...pairsIn(cell.value).filter((pair) => sameOwn(atom.own ?? '', pair.own)).map((pair) => pair.value)]);
  }
  const line = atom.labels === undefined || atom.labels.includes(null) ? atom.values.find((value) => inLine(value, cell)) ?? null : null;
  // "Health 18" in the short list a label holds.
  const listed = cell.label !== '' && cell.value.length <= 2 * LINE ? pairsIn(cell.value).filter((pair) => atom.labels?.some((label) => label !== null && sameLabel(label, pair.own))).map((pair) => pair.value) : [];
  return said([...wholeOf(cell), ...piecesOf(cell.value), ...listed]) ?? line;
}

const labelledFor = (atom: Atom, cell: WrittenCell): boolean => underLabel(atom, cell) || (atom.kind === 'value' && cell.label !== '' && pairsIn(cell.value).some((pair) => atom.labels?.some((label) => label !== null && sameLabel(label, pair.own)))) || (atom.kind === 'pair' && atom.labels?.includes(null) === true && cell.own === null && sameOwn(atom.own ?? '', cell.label));

/** Whether a cell without the value stands where the book prints it: under its label, or for a pair under its own name. */
function namedFor(atom: Atom, cell: WrittenCell): boolean {
  if (atom.kind === 'pair' && [cell.own, cell.label].some((each) => each !== null && each !== '' && sameOwn(atom.own ?? '', each))) return true;
  if (atom.kind === 'value' || atom.kind === 'pair') return atom.labels !== undefined && !atom.labels.includes(null) && underLabel(atom, cell);
  return underLabel(atom, cell);
}

/** The cells of one field read as one text: a list the truth writes as a line. */
function joined(cells: readonly WrittenCell[]): WrittenCell[] {
  const keys = [...new Set(cells.filter((cell) => cell.key !== 'name').map((cell) => cell.key))];
  return keys.flatMap((key) => {
    const own = cells.filter((cell) => cell.key === key);
    const [first] = own;
    if (!first || own.length < 2) return [];
    return [{ ...first, own: null, value: own.map((cell) => `${cell.own ?? ''} ${cell.value}`.trim()).join(first.paired ? ', ' : ' '), doubted: own.some((cell) => cell.doubted) }];
  });
}

const showing = (cell: WrittenCell): string => `${cell.label || '-'}${cell.own ? ` / ${cell.own}` : ''} = ${cell.value}`;

function judgeOne(atom: Atom, cells: readonly WrittenCell[], taken: Map<WrittenCell, Set<string>>): Judged {
  const answer = (cell: WrittenCell): string | null => shows(atom, cell, taken.get(cell) ?? new Set());
  const right = cells.find((cell) => labelledFor(atom, cell) && answer(cell) !== null);
  if (right) {
    taken.set(right, new Set([...(taken.get(right) ?? []), answer(right) ?? '']));
    return { atom, verdict: 'right', key: right.key, silent: false, falseDoubt: right.doubted, shown: showing(right) };
  }
  const named = cells.find((cell) => namedFor(atom, cell));
  const other = atom.kind === 'entry' || atom.kind === 'pair' || atom.kind === 'score' ? undefined : cells.find((cell) => cell.label !== '' && answer(cell) !== null);
  const spelled = (atom.brief ? [atom.brief.first] : atom.values).map((value) => tight(atom.own === null ? value : `${atom.own}${value}`)).filter((value) => value.length >= 4);
  const holder = cells.find((cell) => spelled.some((value) => tight(`${cell.own ?? ''}${cell.value}`).includes(value)));
  const shown = named ?? other ?? holder;
  return { atom, verdict: other ? 'mislabelled' : holder ? 'inside' : 'missing', key: null, silent: shown !== undefined && !shown.doubted && (shown !== holder || shown.label !== ''), falseDoubt: false, shown: shown ? showing(shown) : '' };
}

/** Each key in the accepted reading the note serves best; keys with a printed label choose first. */
export function judge(truth: readonly (readonly (readonly Atom[])[])[], written: readonly WrittenCell[]): Judged[] {
  const cells = [...written, ...joined(written)];
  const taken = new Map<WrittenCell, Set<string>>();
  const loose = (readings: readonly (readonly Atom[])[]): number => Number(readings[0]?.[0]?.labels?.[0] === null);
  const order = truth.map((readings, at) => ({ readings, at })).sort((a, b) => loose(a.readings) - loose(b.readings) || a.at - b.at);
  const out: Judged[][] = [];
  for (const { readings, at } of order) {
    const tried = readings.map((atoms) => {
      const own = new Map([...taken].map(([cell, pieces]) => [cell, new Set(pieces)]));
      return { results: atoms.map((atom) => judgeOne(atom, cells, own)), own };
    });
    const share = (results: readonly Judged[]): number => results.filter((result) => result.verdict === 'right').length / Math.max(1, results.length);
    const best = tried.sort((a, b) => share(b.results) - share(a.results))[0];
    for (const [cell, pieces] of best?.own ?? []) taken.set(cell, pieces);
    out[at] = best?.results ?? [];
  }
  return out.flat().filter((result) => result.verdict === 'right' || result.atom.doubtful !== true);
}

const wordsOf = (text: string): string[] => plain(text).split(/[\s\u2022|]+/).map((word) => word.replace(/^[^\p{L}\p{N}+-]+|[^\p{L}\p{N}]+$/gu, '')).filter((word) => /[\p{L}\p{N}]/u.test(word));

/** The cells that say what the frame does not print: a word it lacks, a number with another sign, or words said again beyond the times they are printed. */
export function inventedIn(cells: readonly WrittenCell[], lines: readonly (readonly string[])[]): WrittenCell[] {
  const squashed = tight(lines.flat().join(''));
  const left = new Map<string, number>();
  for (const word of wordsOf(lines.map((line) => line.join(' ')).join(' '))) left.set(word, (left.get(word) ?? 0) + 1);
  return cells.filter((cell) => {
    const words = wordsOf(`${cell.column ? '' : cell.own ?? ''} ${cell.value}`);
    let odd = 0;
    for (const word of words) {
      const count = left.get(word);
      if (count === undefined ? !squashed.includes(tight(word)) : count <= 0) odd++;
      if (count !== undefined) left.set(word, count - 1);
    }
    return words.length > 0 && (odd > 0.34 * words.length || (words.length <= 6 && odd > 0 && words.some((word) => !left.has(word) && !squashed.includes(tight(word)))));
  });
}
