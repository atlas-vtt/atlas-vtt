import type { Rect } from '../../geometry/rect';
import type { BoxGrip } from '../../read/boxEdit';
import { rectFrom, type PagePoint } from '../../read/spreads';
import type { HeldBox } from '../read/BoxFrame';
import type { PageSize } from '../read/placed';

/**
 * The area of a page the GM is about to show the players, as one state changed by one reducer: nothing, a box being
 * drawn by a drag, a box drawn (moved or resized while held), or a box or a picture of the page being shown. One box at a time, on one page.
 * Pure.
 */

/** The embedded PDF image behind a picked box (preserved until the user resizes or moves the box). */
export interface PickedPicture {
  readonly page: number;
  readonly rect: Rect;
  readonly draws?: readonly number[];
}

export type ShowState =
  | { readonly kind: 'none' }
  | { readonly kind: 'drawing'; readonly page: number; readonly origin: PagePoint; readonly to: PagePoint }
  | { readonly kind: 'boxed'; readonly page: number; readonly rect: Rect; readonly held: HeldBox | null; readonly source?: PickedPicture }
  | { readonly kind: 'showing'; readonly page: number; readonly rect: Rect; readonly source?: PickedPicture };

export type ShowAction =
  | { readonly type: 'start'; readonly page: number; readonly at: PagePoint }
  | { readonly type: 'drag'; readonly at: PagePoint }
  /** The drag let go; a box with a side under `least` points (or rejected by `accept`) is none. */
  | { readonly type: 'release'; readonly at: PagePoint; readonly size: PageSize; readonly least: number; readonly accept?: (rect: Rect) => boolean }
  | { readonly type: 'hold'; readonly grip: BoxGrip; readonly at: PagePoint }
  | { readonly type: 'move'; readonly at: PagePoint }
  /** The box held was let go as `rect`; `null` where it did not change. */
  | { readonly type: 'letGo'; readonly rect: Rect | null; readonly accept?: (rect: Rect) => boolean }
  /** Escape: the box held goes back where it was, else the box goes. */
  | { readonly type: 'drop' }
  /** The pages in view changed: any selection or in-flight box on them goes. */
  | { readonly type: 'turned' }
  | { readonly type: 'show' }
  /** An embedded picture picked into a box to confirm before saving (e.g. Create Map). */
  | { readonly type: 'pick'; readonly page: number; readonly rect: Rect; readonly source?: PickedPicture }
  /** A picture of the page pressed: it is shown as it is, with no box to confirm. */
  | { readonly type: 'showPicture'; readonly page: number; readonly rect: Rect; readonly source?: PickedPicture }
  | { readonly type: 'shown' }
  /** Atlas could not show it, or showed it to nobody: the box is there again. */
  | { readonly type: 'failed' };

export const NO_AREA: ShowState = { kind: 'none' };

export function showReducer(state: ShowState, action: ShowAction): ShowState {
  switch (action.type) {
    case 'start':
      return state.kind === 'showing' ? state : { kind: 'drawing', page: action.page, origin: action.at, to: action.at };
    case 'drag':
      return state.kind === 'drawing' ? { ...state, to: action.at } : state;
    case 'release': {
      if (state.kind !== 'drawing') return state;
      const rect = rectFrom(state.origin, action.at, action.size);
      if (rect[2] - rect[0] < action.least || rect[3] - rect[1] < action.least || (action.accept && !action.accept(rect))) return NO_AREA;
      return { kind: 'boxed', page: state.page, rect, held: null };
    }
    case 'hold':
      return state.kind === 'boxed' ? { ...state, held: { grip: action.grip, from: action.at, to: action.at } } : state;
    case 'move':
      return state.kind === 'boxed' && state.held ? { ...state, held: { ...state.held, to: action.at } } : state;
    case 'letGo': {
      if (state.kind !== 'boxed' || !state.held) return state;
      if (action.rect) {
        if (action.accept && !action.accept(action.rect)) return NO_AREA;
        return { kind: 'boxed', page: state.page, rect: action.rect, held: null };
      }
      return { ...state, held: null };
    }
    case 'drop':
      if (state.kind === 'boxed' && state.held) return { ...state, held: null };
      return state.kind === 'drawing' || state.kind === 'boxed' ? NO_AREA : state;
    case 'turned':
      return NO_AREA;
    case 'show':
      return state.kind === 'boxed' && !state.held ? { kind: 'showing', page: state.page, rect: state.rect, ...(state.source && { source: state.source }) } : state;
    case 'pick':
      return state.kind === 'none' ? { kind: 'boxed', page: action.page, rect: action.rect, held: null, ...(action.source && { source: action.source }) } : state;
    case 'showPicture':
      return state.kind === 'none' ? { kind: 'showing', page: action.page, rect: action.rect, ...(action.source && { source: action.source }) } : state;
    case 'shown':
      return state.kind === 'showing' ? NO_AREA : state;
    case 'failed':
      return state.kind === 'showing' ? { kind: 'boxed', page: state.page, rect: state.rect, held: null, ...(state.source && { source: state.source }) } : state;
  }
}
