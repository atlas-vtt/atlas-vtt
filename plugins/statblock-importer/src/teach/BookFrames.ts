import type { StoreApi } from 'zustand/vanilla';
import { sameRect, type Rect } from '../geometry/rect';
import type { ExtractionState } from '../extract/extractionState';
import type { DraftStatblock } from '../scanJob/book/bookDraft';
import { boxesOf, framedBy, type Place } from '../scanJob/book/ground';
import { partsWith } from '../scanJob/book/offers';
import { newId } from '../scanJob/book/ownWork';
import type { ScanBook } from '../scanJob/book/ScanBook';
import type { BoxPart, OfferedPart } from '../textReader/teach/boxes/boxTypes';
import type { BookHistory } from './BookHistory';
import type { BookTeacher } from './BookTeacher';

/**
 * The frames the user gives a Book's statblocks: a box drawn, a part added, an edge moved, a statblock removed. Each
 * changes the Draft at once, so the statblock is there to work on under the id it keeps, and what is read in it follows:
 * a Book that is taught is read again through all its boxes, a page of a scanned one is read in the box alone. A box
 * whose first line is the name of a statblock there frames that one anew; any other is a statblock of its own beside
 * those. A box is fitted to the statblock under it; a frame whose edges the user set is what they set. Each is one step
 * back (`BookHistory`).
 */

export interface BookFramesDeps {
  readonly store: Pick<StoreApi<ExtractionState>, 'getState'>;
  readonly book: Pick<ScanBook, 'edit' | 'readBox'>;
  readonly teacher: Pick<BookTeacher, 'frame' | 'unframe' | 'taught'> | null;
  /** A box drawn on the Book teaches it (`Extraction.teaches`). */
  readonly teaches: () => boolean;
  readonly history: Pick<BookHistory, 'step'>;
}

/** A whole box drawn, an edge set, or a part added or taken away, the others left as they are. */
type Framing = 'box' | 'edges' | 'parts';

export class BookFrames {
  constructor(private readonly deps: BookFramesDeps) {}

  /** A statblock's box drawn, `firstLine` the first line of text in it, `null` where that is not known: the id of the statblock it frames, which stood there before or is new. */
  box(part: BoxPart, firstLine: Rect | null = null): string | null {
    const { draft } = this.deps.store.getState();
    if (!draft) return null;
    const box: Place = { parts: [part], ...(firstLine ? { name: firstLine } : {}) };
    const was = framedBy(draft.statblocks, box);
    const id = was?.id ?? newId(draft, box);
    this.frame(id, was, box, 'box');
    return id;
  }

  /** `part` belongs to statblock `id`, which goes on there; `then`: what the user says of it in the same step, now that it is whole. */
  addPart(id: string, part: BoxPart, then?: (whole: DraftStatblock) => void): void {
    this.deps.history.step({ page: part.page, statblockId: id }, () => {
      const statblock = this.statblock(id);
      if (statblock) this.frame(id, statblock, { parts: [...boxesOf(statblock).parts, part] }, 'parts');
      const whole = this.statblock(id);
      if (whole) then?.(whole);
    });
  }

  /** Statblock `id` goes on, or begins, at a place it was offered (`DraftStatblock.offers`). */
  takeOffer(id: string, offer: OfferedPart): void {
    const statblock = this.statblock(id);
    if (statblock) this.frame(id, statblock, { parts: partsWith(statblock, offer) }, 'parts');
  }

  /** The part of statblock `id` numbered `at` from 0 goes as far as `rect`. */
  adjust(id: string, at: number, rect: Rect): void {
    this.reframe(id, (parts) => parts.map((part, index) => (index === at ? { ...part, rect } : part)), 'edges');
  }

  /** The part of statblock `id` numbered `at` from 0 is none of its. */
  removePart(id: string, at: number): void {
    this.reframe(id, (parts) => parts.filter((_, index) => index !== at), 'parts');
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

  private reframe(id: string, change: (parts: readonly BoxPart[]) => readonly BoxPart[], how: Framing): void {
    const statblock = this.statblock(id);
    const parts = statblock ? change(boxesOf(statblock).parts) : [];
    if (statblock && parts.length > 0) this.frame(id, statblock, { parts }, how);
  }

  private frame(id: string, was: DraftStatblock | null, to: Place, how: Framing): void {
    const { book, teacher, teaches, history } = this.deps;
    const [first] = to.parts;
    if (!first) return;
    // The part that is new or moved is where the step was made.
    const before = was ? boxesOf(was).parts : [];
    const changed = to.parts.find((part) => !before.some((each) => each.page === part.page && sameRect(each.rect, part.rect)));
    history.step({ page: changed?.page ?? first.page, statblockId: id }, () => {
      const taught = teaches();
      book.edit({ type: 'box', id, frame: to, ...(how === 'box' ? { drawn: true } : {}), ...(taught ? {} : { alone: true }) });
      const exact = how === 'edges' || (how === 'parts' && teacher?.taught?.boxes.some((box) => box.id === id && box.exact));
      if (taught) void teacher?.frame(was && boxesOf(was), { id, parts: to.parts, ...(exact ? { exact: true } : {}) });
      else void book.readBox(id, first);
    });
  }
}
