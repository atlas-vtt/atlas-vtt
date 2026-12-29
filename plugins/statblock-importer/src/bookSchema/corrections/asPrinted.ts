import type { Rect } from '../../geometry/rect';
import { isHead } from '../claims';
import type { Draft } from '../drafts';
import { placeOfWord } from '../everyWord';
import { rowOf, type Row, type Word } from '../frameWords';
import { cellsOf } from '../printedLines';
import type { PrintedPlace } from '../schemaTypes';
import { insidePlace } from './markedWords';
import { withDrawnSigns, type DrawnOf } from './drawnSigns';
import { levelRows, printedPieces } from './printedTable';
import { keeping, textDraft } from './recut';

/**
 * A stretch of a statblock the user wants as the page prints it, whatever the reading made of it: its lines, one under
 * the other, or the table they make (`printedPieces`), at the stretch's place among the rest. The rest keeps what it was
 * read as, without the stretch's words, and so does a stretch marked before.
 */

interface Part { readonly box: Rect; readonly page: number }

const middleOf = (word: Word): readonly [x: number, y: number] => [(word.x0 + word.x1) / 2, (word.y0 + word.y1) / 2];

function boxOf(words: readonly Word[]): Part | null {
  const [first] = words;
  if (!first) return null;
  return { page: first.page, box: [Math.min(...words.map((word) => word.x0)), Math.min(...words.map((word) => word.y0)), Math.max(...words.map((word) => word.x1)), Math.max(...words.map((word) => word.y1))] };
}

/** Whether a reader of the page meets the word before the stretch (-1) or after it (1): over it or left of it, under it or right of it. 0: the page does not say. */
function sideOf(word: Word, { page, box: [x0, y0, x1, y1] }: Part): number {
  if (word.page !== page) return Math.sign(word.page - page);
  const [x, y] = middleOf(word);
  if (x >= x0 && x <= x1) return y < y0 ? -1 : y > y1 ? 1 : 0;
  return y >= y0 && y <= y1 ? Math.sign(x - x0) : 0;
}

/** Two stretches stand in the order they were marked in, unless this one is over the other: the user reads columns, and pieces around a picture, in an order the page does not tell. */
const sideOfMarked = (word: Word, stretch: Part): number => (word.page === stretch.page && sideOf(word, stretch) > 0 && middleOf(word)[1] <= stretch.box[3] ? -1 : sideOf(word, stretch) || -1);

/** The place among the drafts that leaves the fewest words on the wrong side of the stretch, never inside one marked before; of several, the nearest to where its first word was read. */
function placeAmong(drafts: readonly Draft[], stretch: Part, from: number): number {
  const pull = drafts.map((draft) => [...draft.label, ...draft.value].reduce((sum, word) => sum + (draft.printed ? sideOfMarked : sideOf)(word, stretch), 0));
  const first = drafts[0]?.kind === 'name' ? 1 : 0;
  const wrong = (at: number): number => pull.slice(0, at).reduce((sum, own) => sum + Math.max(0, own), 0) + pull.slice(at).reduce((sum, own) => sum + Math.max(0, -own), 0);
  const isInside = (at: number): boolean => drafts[at]?.printed !== undefined && drafts[at].printed === drafts[at - 1]?.printed;
  const places = Array.from({ length: Math.max(1, drafts.length - first + 1) }, (_, at) => first + at).filter((at) => !isInside(at));
  return places.sort((a, b) => wrong(a) - wrong(b) || Math.abs(a - from) - Math.abs(b - from) || a - b)[0] ?? first;
}

/** The draft without the stretch's words. Text the stretch cuts through is two pieces, one over it and one under it. */
function without(draft: Draft, taken: ReadonlySet<string>): Draft[] {
  const isTaken = (word: Word): boolean => taken.has(placeOfWord(word));
  const words = [...draft.label, ...draft.value];
  const from = words.findIndex(isTaken);
  if (from < 0) return [draft];
  const to = words.findLastIndex(isTaken) + 1;
  const left = words.filter((word) => !isTaken(word));
  if (left.length === 0) return [];
  const through = from > 0 && to < words.length && words.slice(from, to).every(isTaken);
  if (through) return [keeping(draft, words.slice(0, from)), textDraft(words.slice(to), draft)];
  return [keeping(draft, left)];
}

/** A word the book breaks at the end of a line stands whole on it; where the next line has several cells, no one says which goes on with it. */
function wholeWords(lines: readonly (readonly Word[])[]): Word[][] {
  const out = lines.map((words) => [...words]);
  out.forEach((words, at) => {
    const next = out[at + 1];
    if (words.at(-1)?.hyphen && next && cellsOf(next).length === 1) words.push(...next.splice(0, 1));
  });
  return out.filter((words) => words.length > 0);
}

/** The words of stretches marked before that this one only runs into: those stay as they were marked. One it holds most of was marked anew. */
function keptStretches(drafts: readonly Draft[], at: PrintedPlace): Word[] {
  const stretches = Map.groupBy(drafts.filter((draft) => draft.printed !== undefined), (draft) => draft.printed);
  return [...stretches.values()].flatMap((own) => {
    const words = own.flatMap((draft) => draft.value).filter((word) => !word.symbol);
    return 2 * words.filter((word) => insidePlace(word, at)).length > words.length ? [] : own.flatMap((draft) => draft.value);
  });
}

/** The drafts of a stretch: a table where its lines share columns, else each of its lines. */
function draftsOf(lines: readonly Row[], rows: readonly Row[], printed: number, heading: string | null): Draft[] {
  const pieces = printedPieces(lines);
  const plain = wholeWords(pieces.flatMap((piece) => (piece.kind === 'line' ? [piece.words] : [])));
  const own: Omit<Draft, 'value'> = { kind: 'text', label: [], heading, printed, sure: true };
  if (plain.length === lines.length || !pieces.some((piece) => piece.kind === 'table')) return wholeWords(lines.map(({ words }) => words)).map((value): Draft => ({ ...own, value }));
  return pieces.map((piece): Draft => (piece.kind === 'line' ? { ...own, value: [...piece.words] } : { ...own, value: piece.rows.flat(2), grid: { named: piece.named && isHead(piece.rows[0]?.flat() ?? [], rows), rows: piece.rows } }));
}

/** `rows` are the frame's lines as printed. The name stays the name, also where the stretch runs over it. */
export function printedBy(drafts: readonly Draft[], rows: readonly Row[], at: PrintedPlace, drawn: DrawnOf = () => []): Draft[] {
  const name = new Set(drafts.flatMap((draft) => (draft.kind === 'name' ? draft.value.map(placeOfWord) : [])));
  const seen = new Set([...name, ...keptStretches(drafts, at).map(placeOfWord)]);
  // Two parts of a frame may share a line.
  const isNew = (word: Word): boolean => insidePlace(word, at) && !seen.has(placeOfWord(word)) && seen.add(placeOfWord(word)).size > 0;
  const own = rows.map((row) => row.words.filter(isNew)).flatMap((words, index) => (words.some((word) => /[\p{L}\p{N}]/u.test(word.text)) ? [rowOf(rows[index]?.part ?? 0, words)] : []));
  const lines = withDrawnSigns(levelRows(own), drawn);
  const all = lines.flatMap(({ words }) => words);
  const stretch = boxOf(all);
  if (!stretch) return [...drafts];
  const taken = new Set(all.map(placeOfWord));
  const from = drafts.findIndex((draft) => [...draft.label, ...draft.value].some((word) => taken.has(placeOfWord(word))));
  const rest = drafts.flatMap((draft) => without(draft, taken));
  const place = placeAmong(rest, stretch, Math.max(from, 0));
  const heading = rest[place - 1]?.heading ?? null;
  return [...rest.slice(0, place), ...draftsOf(lines, rows, 1 + Math.max(0, ...drafts.map((draft) => draft.printed ?? 0)), heading), ...rest.slice(place)];
}
