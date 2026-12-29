import type { Rect } from '../../geometry/rect';
import type { PagePart } from '../../read/readerTypes';

/** What the pointer did on the reader's pages, as one state changed by one reducer. Pure. */

/** Text selected on one page: its boxes, one per line, in page points, and the text. */
export interface PageSelection {
  readonly page: number;
  readonly rects: readonly Rect[];
  readonly text: string;
}

export type ReaderFocus =
  | { readonly kind: 'idle' }
  /** A press on a page's text: selecting on it, and on no other page. */
  | { readonly kind: 'selecting'; readonly page: number }
  /** Text selected: its popover offers the colours and a link. */
  | { readonly kind: 'selection'; readonly selection: PageSelection }
  /** A highlight clicked or followed to: its popover offers its colour, its link and removing it. */
  | { readonly kind: 'highlight'; readonly id: string; readonly page: number }
  /** The place a link names, lit for a moment. */
  | { readonly kind: 'flash'; readonly page: number; readonly rects: readonly Rect[] }
  /** A printed statblock a note asked for, outlined on every page it is on until the user goes on; `page` is its first. */
  | { readonly kind: 'frame'; readonly page: number; readonly parts: readonly PagePart[] };

export type FocusAction =
  | { readonly type: 'press'; readonly page: number }
  /** The press let go: with text selected, or none. */
  | { readonly type: 'select'; readonly selection: PageSelection | null }
  | { readonly type: 'open'; readonly id: string; readonly page: number }
  | { readonly type: 'flash'; readonly page: number; readonly rects: readonly Rect[] }
  | { readonly type: 'frame'; readonly page: number; readonly parts: readonly PagePart[] }
  /** The pages now in view: what lies on another goes. */
  | { readonly type: 'shown'; readonly pages: readonly number[] }
  /** The flash is over. */
  | { readonly type: 'settle' }
  | { readonly type: 'removed'; readonly id: string }
  /** Escape, or the popover did what it was asked. */
  | { readonly type: 'close' };

export const IDLE: ReaderFocus = { kind: 'idle' };

/** The page the focus is on; `null` while idle. */
export function focusPage(focus: ReaderFocus): number | null {
  switch (focus.kind) {
    case 'idle': return null;
    case 'selection': return focus.selection.page;
    default: return focus.page;
  }
}

export function focusReducer(focus: ReaderFocus, action: FocusAction): ReaderFocus {
  switch (action.type) {
    case 'press':
      return focus.kind === 'selecting' && focus.page === action.page ? focus : { kind: 'selecting', page: action.page };
    case 'select':
      if (action.selection) return { kind: 'selection', selection: action.selection };
      return focus.kind === 'selecting' || focus.kind === 'selection' ? IDLE : focus;
    case 'open':
      return { kind: 'highlight', id: action.id, page: action.page };
    case 'flash':
      return { kind: 'flash', page: action.page, rects: action.rects };
    case 'frame':
      return { kind: 'frame', page: action.page, parts: action.parts };
    case 'shown': {
      const page = focusPage(focus);
      const pages = focus.kind === 'frame' ? focus.parts.map((part) => part.page) : page === null ? action.pages : [page];
      return pages.some((each) => action.pages.includes(each)) ? focus : IDLE;
    }
    case 'settle':
      return focus.kind === 'flash' ? IDLE : focus;
    case 'removed':
      return focus.kind === 'highlight' && focus.id === action.id ? IDLE : focus;
    case 'close':
      return focus.kind === 'idle' ? focus : IDLE;
  }
}
