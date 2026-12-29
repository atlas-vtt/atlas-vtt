import type { StoreApi } from 'zustand/vanilla';
import type { Rect } from '../geometry/rect';
import type { ExtractionState } from '../extract/extractionState';
import type { DraftStatblock } from '../scanJob/book/bookDraft';
import { boxesOf } from '../scanJob/book/ground';
import { boxedAnew, newId } from '../scanJob/book/ownWork';
import { sameRect } from '../scanJob/book/statblockParts';
import type { ScanBook } from '../scanJob/book/ScanBook';
import type { BoxedStatblock, BoxPart } from '../textReader/teach/boxes/boxTypes';
import type { FieldFix, FixValue } from '../textReader/teach/fixes/fixTypes';
import type { BookHistory } from './BookHistory';
import type { BookTeacher } from './BookTeacher';

/**
 * The frames the user gives a Book's statblocks: a box drawn, a part added, an edge moved, a statblock removed. Each
 * changes the Draft at once, so the statblock is there to work on under the id it keeps, and what is read in it follows:
 * a Book that is taught is read again through all its boxes, a page of a scanned one is read in the box alone. A box
 * whose first line is the name of a statblock there frames that one anew; any other is a statblock of its own beside
 * those. Each is one step back (`BookHistory`).
 */

export interface BookFramesDeps {
  readonly store: Pick<StoreApi<ExtractionState>, 'getState'>;
  readonly book: Pick<ScanBook, 'edit' | 'readBox'>;
  readonly teacher: Pick<BookTeacher, 'frame' | 'unframe' | 'fix'> | null;
  /** A box drawn on the Book teaches it (`Extraction.teaches`). */
  readonly teaches: () => boolean;
  readonly history: Pick<BookHistory, 'step'>;
}

export class BookFrames {
  constructor(private readonly deps: BookFramesDeps) {}

  /** A statblock's box drawn, `firstLine` the first line of text in it, `null` where that is not known: the id of the statblock it frames, which stood there before or is new. */
  box(part: BoxPart, firstLine: Rect | null = null): string | null {
    const { draft } = this.deps.store.getState();
    if (!draft) return null;
    const was = boxedAnew(draft, { ...part, name: firstLine });
    const id = was?.id ?? newId(draft, part);
    this.frame(id, was, { parts: [part] });
    return id;
  }

  /** `part` belongs to statblock `id`, which goes on there. */
  addPart(id: string, part: BoxPart): void {
    const statblock = this.statblock(id);
    if (statblock) this.frame(id, statblock, { parts: [...boxesOf(statblock).parts, part] });
  }

  /** `part` belongs to statblock `id`, and the value `key` stands in it, as `value` says. */
  addPartWith(id: string, part: BoxPart, key: string, value: FixValue): void {
    this.deps.history.step({ page: part.page, statblockId: id }, () => {
      this.addPart(id, part);
      const statblock = this.statblock(id);
      if (statblock) void this.deps.teacher?.fix({ statblock: boxesOf(statblock), key, value } satisfies FieldFix);
    });
  }

  /** The part of statblock `id` numbered `at` from 0 goes as far as `rect`. */
  adjust(id: string, at: number, rect: Rect): void {
    this.reframe(id, (parts) => parts.map((part, index) => (index === at ? { ...part, rect } : part)));
  }

  /** The part of statblock `id` numbered `at` from 0 is none of its. */
  removePart(id: string, at: number): void {
    this.reframe(id, (parts) => parts.filter((_, index) => index !== at));
  }

  remove(id: string): void {
    const statblock = this.statblock(id);
    if (!statblock) return;
    this.deps.history.step({ page: statblock.page, statblockId: id }, () => {
      this.deps.book.edit({ type: 'removeStatblock', id });
      if (this.deps.teaches()) void this.deps.teacher?.unframe(boxesOf(statblock));
    });
  }

  private statblock(id: string): DraftStatblock | null {
    return this.deps.store.getState().draft?.statblocks.find((statblock) => statblock.id === id) ?? null;
  }

  private reframe(id: string, change: (parts: readonly BoxPart[]) => readonly BoxPart[]): void {
    const statblock = this.statblock(id);
    const parts = statblock ? change(boxesOf(statblock).parts) : [];
    if (statblock && parts.length > 0) this.frame(id, statblock, { parts });
  }

  private frame(id: string, was: DraftStatblock | null, to: BoxedStatblock): void {
    const { book, teacher, teaches, history } = this.deps;
    const [first] = to.parts;
    if (!first) return;
    // The part that is new or moved is where the step was made.
    const before = was ? boxesOf(was).parts : [];
    const changed = to.parts.find((part) => !before.some((each) => each.page === part.page && sameRect(each.rect, part.rect)));
    history.step({ page: changed?.page ?? first.page, statblockId: id }, () => {
      const taught = teaches();
      book.edit({ type: 'box', id, frame: to, ...(taught ? {} : { alone: true }) });
      if (taught) void teacher?.frame(was && boxesOf(was), to);
      else void book.readBox(id, first);
    });
  }
}
