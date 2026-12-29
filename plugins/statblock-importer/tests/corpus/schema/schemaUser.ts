import { readSchema } from '../../../src/bookSchema/bookSchema';
import type { FrameCorrection, PrintedPlace, SchemaBlock, SchemaCorrection } from '../../../src/bookSchema/schemaTypes';
import { fromRead, type Frame, type Written } from './bookScore';
import { judge, sameWritten, type Judged } from './judge';
import { printedWords, type PrintedWord, type ScoredBook, type Target } from './keptBooks';
import { sameLabel, tight } from './measure';
import { CHECKED_ROLES, numberIn, tokenVerdict } from './tokenTruth';
import type { Atom } from './truthAtoms';
import { cellsOf } from './written';

/**
 * A user who looks at the statblocks in the book's order, takes the first wrong thing and says what the words on the
 * page are, at the place where they truly stand. They never type a value the page prints.
 */

interface Seen { readonly results: readonly Judged[]; readonly tokens: Written['tokens'] }

export interface Step {
  readonly correction: string;
  /** The statblocks it changed besides its own. */
  readonly carried: number;
  /** Single values right before and after it, and those it broke. */
  readonly right: number;
  readonly mended: number;
  readonly broken: readonly string[];
  /** Of those, the ones on statblocks the correction was carried to. */
  readonly strayed: number;
  /** Whether the thing complained of is right now. */
  readonly obeyed: boolean;
}

export interface Session { readonly atoms: number; readonly start: number; readonly steps: readonly Step[]; readonly corrections: readonly FrameCorrection[]; readonly blocks: readonly SchemaBlock[] }

const placeOf = (words: readonly PrintedWord[]): PrintedPlace | null => {
  const [first] = words;
  if (!first) return null;
  const own = words.filter((word) => word.page === first.page);
  return { page: first.page, rects: own.map((word) => [word.x0, word.y0, word.x1, word.y1]) };
};

/** Where words spelling the text stand, each place a run of the printed words. */
function spelled(words: readonly PrintedWord[], text: string): [from: number, to: number][] {
  const wanted = tight(text);
  if (!wanted) return [];
  return words.flatMap((_, from): [number, number][] => {
    let said = '';
    for (let to = from; to < words.length && said.length <= wanted.length + 4; to++) {
      said = `${said} ${words[to]?.text ?? ''}`;
      if (tight(said) === wanted || (tight(said).length >= 60 && sameWritten(text, said))) return [[from, to + 1]];
    }
    return [];
  });
}

interface Found { readonly value: readonly PrintedWord[]; readonly label: readonly PrintedWord[] | null; readonly from: number }

/** The value beside one of its printed labels; without one, where it stands once. */
function found(atom: Atom, words: readonly PrintedWord[]): Found | null {
  const labels = [...(atom.kind === 'pair' || atom.kind === 'entry' ? [atom.own] : []), ...(atom.labels ?? [])].filter((label): label is string => label !== null && label !== undefined);
  const values = atom.values.flatMap((value) => spelled(words, value));
  for (const label of labels) for (const [from, to] of spelled(words, label)) {
    const after = values.find(([start]) => start === to || start === to + 1);
    const before = values.find(([, end]) => end === from);
    const [start, end] = after ?? before ?? [];
    if (start !== undefined) return { value: words.slice(start, end), label: words.slice(from, to), from: Math.min(from, start) };
  }
  const [only] = values;
  return only && values.length === 1 ? { value: words.slice(...only), label: null, from: only[0] } : null;
}

const covers = (place: PrintedPlace, word: PrintedWord): boolean => place.page === word.page && place.rects.some((rect) => (word.x0 + word.x1) / 2 >= rect[0] && (word.x0 + word.x1) / 2 <= rect[2] && (word.y0 + word.y1) / 2 >= rect[1] && (word.y0 + word.y1) / 2 <= rect[3]);

/** What the user calls a value the book prints no label for: the truth's key in words. */
const typedLabel = (atom: Atom): string => atom.key.replace(/^.*\./, '').replace(/^\d+ /, '').replace(/_/g, ' ');

/** What the user says of a wrong value, or null where the page does not show it whole. */
function complaint(atom: Atom, block: SchemaBlock, words: readonly PrintedWord[]): { correction: SchemaCorrection; from: number } | null {
  if (atom.kind === 'name') {
    const [at] = atom.values.flatMap((value) => spelled(words, value));
    const place = at && placeOf(words.slice(...at));
    return at && place ? { correction: { kind: 'name', at: place }, from: at[0] } : null;
  }
  const spot = found(atom, words);
  if (!spot) return null;
  if (atom.kind === 'entry') {
    const item = block.items.find((each) => each.label !== null && sameLabel(each.label, atom.own ?? ''));
    const missing = item ? spot.value.filter((word) => !item.places.some((place) => covers(place, word))) : [];
    const at = placeOf(item ? missing : spot.label ?? []);
    return at ? { correction: { kind: item ? 'joined' : 'entry', at }, from: spot.from } : null;
  }
  const at = placeOf(spot.value);
  const label = spot.label ? placeOf(spot.label) : atom.own ?? typedLabel(atom);
  return at && label ? { correction: { kind: 'value', at, label }, from: spot.from } : null;
}

function tokenComplaint(truth: Target, seen: Seen, words: readonly PrintedWord[]): { correction: SchemaCorrection; from: number; id: string } | null {
  for (const role of CHECKED_ROLES) {
    const verdict = tokenVerdict(role, truth.tokens, seen.tokens);
    const [value] = truth.tokens[role] ?? [];
    if (value === undefined || verdict === 'right' || verdict === 'none') continue;
    const places = spelled(words, value);
    const number = numberIn(value);
    const own = places.length === 1 ? places : number === null ? [] : spelled(words, number);
    const at = own[0] && placeOf(words.slice(...own[0]));
    if (own.length === 1 && own[0] && at) return { correction: { kind: 'role', role, at }, from: own[0][0], id: `token ${role}` };
  }
  return null;
}

/** Where the book prints no label, the word the user typed is as right as none. */
const named = (atom: Atom): Atom => (atom.kind !== 'entry' && atom.labels?.includes(null) ? { ...atom, labels: [...atom.labels, typedLabel(atom)] } : atom);

function look(book: ScoredBook, frames: readonly Frame[], corrections: readonly FrameCorrection[]): { seen: Seen[]; read: ReturnType<typeof readSchema> } {
  const read = readSchema(book.lines, frames, book.glyphs, corrections);
  const written = fromRead(read);
  return { read, seen: book.targets.map((target, at) => ({ results: judge(target.atoms.map((readings) => readings.map((atoms) => atoms.map(named))), written[at] ? cellsOf(written[at].statblock) : []), tokens: written[at]?.tokens ?? {} })) };
}

const idOf = (frame: number, atom: Atom): string => `${frame} ${atom.key} ${atom.own ?? ''} ${atom.values[0] ?? ''}`.slice(0, 120);

export function correctedSession(book: ScoredBook, frames: readonly Frame[], most: number): Session {
  const corrections: FrameCorrection[] = [];
  const steps: Step[] = [];
  const tried = new Set<string>();
  const pages = book.targets.map((target) => printedWords(book.raw, target.parts).flat());
  let { seen, read } = look(book, frames, corrections);
  const rightIn = (all: readonly Seen[]): Set<string> => new Set(all.flatMap(({ results }, at) => results.flatMap((result) => (result.verdict === 'right' ? [idOf(at, result.atom)] : []))));
  const start = rightIn(seen).size;
  const atoms = new Set(seen.flatMap(({ results }, at) => results.map((result) => idOf(at, result.atom)))).size;
  const next = (): { frame: number; correction: SchemaCorrection; id: string } | null => {
    for (const [frame, own] of seen.entries()) {
      const block = read.blocks[frame];
      const [truth, words] = [book.targets[frame], pages[frame]];
      if (!block || !truth || !words) continue;
      const wrong = own.results.filter((result) => result.verdict !== 'right' && !tried.has(idOf(frame, result.atom))).flatMap((result) => {
        const said = complaint(result.atom, block, words);
        if (!said) tried.add(idOf(frame, result.atom));
        return said ? [{ ...said, id: idOf(frame, result.atom) }] : [];
      });
      const token = tokenComplaint(truth, own, words);
      if (token && !tried.has(`${frame} ${token.id}`)) wrong.push({ ...token, id: `${frame} ${token.id}` });
      const [first] = wrong.sort((a, b) => a.from - b.from);
      if (first) return { frame, correction: first.correction, id: first.id };
    }
    return null;
  };
  while (corrections.length < most) {
    const said = next();
    if (!said) break;
    tried.add(said.id);
    corrections.push({ frame: said.frame, correction: said.correction });
    const before = rightIn(seen);
    ({ seen, read } = look(book, frames, corrections));
    const after = rightIn(seen);
    const broken = [...before].filter((id) => !after.has(id));
    const token = said.id.includes('token ') ? tokenVerdict(said.id.split('token ')[1] as 'armour', book.targets[said.frame]?.tokens ?? {}, seen[said.frame]?.tokens ?? {}) === 'right' : null;
    steps.push({ correction: `${said.correction.kind} @${said.id}`, carried: Math.max(0, (read.changed.at(-1)?.length ?? 0) - 1), right: after.size, mended: [...after].filter((id) => !before.has(id)).length, broken, strayed: broken.filter((id) => !id.startsWith(`${said.frame} `)).length, obeyed: token ?? after.has(said.id) });
  }
  return { atoms, start, steps, corrections, blocks: read.blocks };
}
