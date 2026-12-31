import { TEMPLATE_EXTENSION, TEMPLATE_FOLDER, templatesFrom } from '../../src/atlas/vaultTemplates';
import type { PrintedPlace } from '../../src/bookSchema/schemaTypes';
import type { Rect } from '../../src/geometry/rect';
import type { BookDraft, DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { regionOf } from '../../src/scanJob/fieldRegions';
import { ownActions, type OwnActions } from '../../src/ui/scan/book/ownActions';
import { makeTextBook, type DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { bookOver, type BookOver } from '../scanJob/scanBookSupport';
import { fiveEBook } from '../scanJob/textBooks';
import { boxAround, openedBook, type OwnBook } from './ownBookSupport';

/** Books open on the real extraction, and what a user does in them, for the tests of the ways through a book. */

export interface FlowBook {
  readonly own: OwnBook;
  readonly drawn: readonly DrawnStatblock[];
}

/** Resolves once the book is read for all that was done. */
export async function read({ extraction }: Pick<OwnBook, 'extraction'>): Promise<void> {
  const reading = (): boolean => (extraction.teacher?.busy ?? false) || extraction.store.getState().teach.state.phase.kind === 'reading';
  for (let idle = 0; idle < 2; idle = reading() ? 0 : idle + 1) await new Promise((resolve) => { setTimeout(resolve); });
}

/** The user draws a box around each of `drawn`, and the book is read. */
export async function boxAll(own: Pick<OwnBook, 'extraction'>, drawn: readonly DrawnStatblock[]): Promise<void> {
  await read(own);
  for (const each of drawn) for (const part of boxAround(each).parts) own.extraction.frames.box(part);
  await read(own);
}

/** A book of `count` statblocks, each boxed and read; `seed`: how it prints them. */
export async function drawnBook(count = 6, seed = 0): Promise<FlowBook> {
  const { bytes, drawn } = await fiveEBook(seed, count);
  const own = await openedBook(bytes);
  await boxAll(own, drawn);
  return { own, drawn };
}

type Line = { readonly label: string; readonly text: string } | string;

/** A book in words of its own, each of its statblocks boxed and read. */
export async function boxedBook(names: readonly string[], lines: (at: number) => readonly Line[]): Promise<FlowBook> {
  const { bytes, drawn } = await makeTextBook({ fonts: { name: 'Quill-Bold', body: 'Quill-Regular', label: 'Quill-SemiBold' }, nameSize: 14, bodySize: 9, nameColour: { r: 0, g: 0, b: 0 } }, names.map((name, at) => ({ name, lines: [...lines(at)] })));
  const own = await openedBook(bytes);
  await boxAll(own, drawn);
  return { own, drawn };
}

export const at = <T>(all: readonly T[], index: number): T => {
  const one = all[index];
  if (one === undefined) throw new Error(`There is no ${index}.`);
  return one;
};
export const statblock = (own: OwnBook, index: number): DraftStatblock => at(own.draft().statblocks, index);
export const names = (own: OwnBook): unknown[] => own.draft().statblocks.map(({ fields }) => fields.name);
export const values = (own: OwnBook, key: string): unknown[] => own.draft().statblocks.map(({ fields }) => fields[key]);

/** One box over both, a little outside their letters, and the line of the first one's name. */
export function boxOver(one: DrawnStatblock, other: DrawnStatblock): readonly [{ page: number; rect: Rect }, Rect] {
  const [a, b] = [one.box, other.box];
  return [{ page: one.page, rect: [Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2, Math.max(a[2], b[2]) + 2, Math.max(a[3], b[3]) + 2] }, [a[0], a[1], a[0] + 80, a[1] + 15]];
}

/** Where the words of the value under `key` stand, or the share of them from `from` to `to`. */
export function placeOf(from: DraftStatblock, key: string, start = 0, end = 1): PrintedPlace {
  const rect = at(regionOf(from, key) ?? [], 0);
  const wide = rect[2] - rect[0];
  return { page: from.page, rects: [[rect[0] + start * wide, rect[1], rect[0] + end * wide, rect[3]]] };
}

/** The key the value `printed` was read under. */
export function keyOf(from: DraftStatblock, printed: string): string {
  const key = Object.keys(from.fields).find((each) => String(from.fields[each]) === printed);
  if (key === undefined) throw new Error(`Nothing reads "${printed}" in ${JSON.stringify(from.fields)}.`);
  return key;
}

export const acts = (own: Pick<OwnBook, 'extraction'>): OwnActions => ownActions(own.extraction, () => undefined);

/** Goes back over `steps`, or forward, the book read after each. */
export async function go(own: OwnBook, way: 'undo' | 'redo', steps = 1): Promise<void> {
  for (let step = 0; step < steps; step++) {
    own.extraction.history[way]();
    await read(own);
  }
}

export const TEMPLATE = `${TEMPLATE_FOLDER}/Deep Dwellers.${TEMPLATE_EXTENSION}`;

/** `draft` with its statblocks at `ticked` ticked, ready to import into a vault in memory. */
export function importing(draft: BookDraft, ticked: readonly number[], ...more: [parts?: Parameters<typeof bookOver>[1], vault?: Parameters<typeof bookOver>[2]]): BookOver {
  const foldered = draftReducer(draft, { type: 'setFolder', folder: 'Bestiary' });
  const ready = foldered.statblocks.reduce((now, { id, included }, index) => (included === ticked.includes(index) ? now : draftReducer(now, { type: 'toggle', id })), foldered);
  const over = bookOver(ready, ...more);
  over.store.setState({ templates: templatesFrom([]) });
  over.book.refit();
  return over;
}
