import type { Rect } from '../../../geometry/rect';
import type { BoxGrip } from '../../../read/boxEdit';
import type { DraggedWord } from '../../../textReader/teach/fixes/fixTypes';
import { viewOf, type PageLayout, type PagePoint } from '../../../read/spreads';
import { pageViewReducer, type PageView, type PageViewAction } from '../../read/pageView';
import { MIN_ZOOM } from '../../read/spreadZoom';
import { valueOf } from './checkQueue';

/**
 * What the book view shows and what the pointer does on a page, as one state changed by one
 * reducer: Read's page view (the page, the layout and the zoom), and over it the mode (statblocks or
 * tokens), the tool (browsing, drawing a square for a statblock's art or a token, drawing the box
 * of a statblock: one the reading missed, one taught after another, or the one asked about, or
 * pointing at the words a value stands in), the square being moved or resized, the statblock under
 * the pointer and the one the strip shows, the card that follows a pointing, and the page the view was just turned to. Pure.
 */

export type ViewerMode = 'statblocks' | 'tokens';

/** Which of the book's tokens the strip lists: those of the pages in view, or all of them. */
export type TokenList = 'pages' | 'all';

export type CropTarget = { readonly kind: 'art'; readonly statblockId: string } | { readonly kind: 'token' };

export interface Drag {
  readonly page: number;
  readonly origin: PagePoint;
  readonly to: PagePoint;
  /** Started with Shift held: a statblock's box drawn so is another part of the statblock drawn last. */
  readonly shift?: true;
}

/**
 * What a statblock's box drawn is: one the reading missed, read once (a book of scanned pages); one
 * statblock after another, teaching a book with text; or the statblock asked about, boxed as it is.
 */
export type BoxPurpose = 'add' | 'teach' | 'adjust';

export type Tool =
  | { readonly kind: 'browse' }
  | { readonly kind: 'crop'; readonly for: CropTarget; readonly drag: Drag | null }
  /** A free rectangle around a statblock. */
  | { readonly kind: 'box'; readonly for: BoxPurpose; readonly drag: Drag | null }
  /** A drag over the words the value `key` of a statblock stands in: it snaps to the words it touches. `by`: who armed it. */
  | { readonly kind: 'point'; readonly statblockId: string; readonly key: string; readonly drag: Drag | null; readonly by: 'user' | 'teaching' };

/**
 * What a pointing could not settle by itself, asked on the value's card: the value to type (by choice, where the page
 * holds no text, or where the words taken read badly), or words taken outside the statblock, to add as a part of it.
 */
export type FollowUp =
  | { readonly kind: 'type'; readonly text: string }
  | { readonly kind: 'no-text' }
  | { readonly kind: 'bad-text'; readonly text: string }
  | { readonly kind: 'outside'; readonly part: { readonly page: number; readonly rect: Rect }; readonly words: readonly DraggedWord[] };

/** The card of one value of one statblock, standing for a follow-up. */
export interface ValueCardState {
  readonly statblockId: string;
  readonly key: string;
  readonly followUp: FollowUp;
}

/** The square a statblock's art or a token is taken from. */
export type SquareOwner = { readonly kind: 'art'; readonly statblockId: string } | { readonly kind: 'token'; readonly id: string };

/** A square on a page held by its middle or a corner; it is changed in the draft only once let go. */
export interface SquareEdit {
  readonly of: SquareOwner;
  readonly page: number;
  readonly grip: BoxGrip;
  /** The square as it was. */
  readonly rect: Rect;
  readonly from: PagePoint;
  readonly to: PagePoint;
}

/** A value of the statblock the strip shows, under the pointer there: where it was read is lit on its page. */
export interface HoveredField {
  readonly statblockId: string;
  /** As Atlas's sheet names it: a field's key, or `<key>.<n>` for a value of a Table's first row. */
  readonly key: string;
}

export interface ViewerState extends PageView {
  readonly mode: ViewerMode;
  readonly tokenList: TokenList;
  readonly tool: Tool;
  readonly edit: SquareEdit | null;
  /** The statblock under the pointer, on the page or in the strip. */
  readonly hovered: string | null;
  /** The statblock the strip shows: the one last hovered, which stays when the pointer leaves it; `null`: the first in view. */
  readonly shown: string | null;
  readonly field: HoveredField | null;
  readonly card: ValueCardState | null;
  /** A value fixed on a book of scanned pages, which only that statblock takes: the line says so until the pages turn. */
  readonly fixedHere: HoveredField | null;
  /** The page the view was just turned to (`goto`), whose question's card scrolls into the view; `null` once that turn is drawn. */
  readonly turn: number | null;
}

export type ViewerAction =
  /** `goto`'s `show` names the statblock the strip shows there. */
  | PageViewAction
  | { readonly type: 'mode'; readonly mode: ViewerMode }
  | { readonly type: 'tokenList'; readonly list: TokenList }
  | { readonly type: 'pickArt'; readonly statblockId: string }
  /** `for` is `add` where not given. */
  | { readonly type: 'addBox'; readonly for?: BoxPurpose }
  /**
   * The user armed the page to point at the words of value `key` of a statblock; its region lit. `turn`: the page the view
   * turns to, the statblock's, as `goto` does.
   */
  | { readonly type: 'point'; readonly statblockId: string; readonly key: string; readonly turn?: number }
  /** Teaching arms the page for the value it asks about, or lets go of its arming (`null`); never of the user's (`subject.ts`). */
  | { readonly type: 'teachArm'; readonly value: { readonly statblockId: string; readonly key: string } | null }
  /** A card asks what a pointing could not settle; `null` puts it away. */
  | { readonly type: 'card'; readonly card: ValueCardState | null }
  | { readonly type: 'fixedHere'; readonly statblockId: string; readonly key: string }
  /** The turn of the view is drawn: a card drawn after it keeps the view where it is. */
  | { readonly type: 'turned' }
  /** Value `key` of a statblock was answered, a part of it or every value (`null`): pointing at it and its follow-up end. */
  | { readonly type: 'answered'; readonly statblockId: string; readonly key: string | null }
  /** Escape: the square or box being drawn goes, and so does picking art or adding a statblock. */
  | { readonly type: 'cancel' }
  | { readonly type: 'dragStart'; readonly page: number; readonly at: PagePoint; readonly shift?: boolean }
  | { readonly type: 'dragMove'; readonly at: PagePoint }
  /** The square was drawn (and handed on) or let go. */
  | { readonly type: 'dragEnd' }
  | { readonly type: 'hover'; readonly id: string | null }
  /** The value under the pointer in the strip's statblock; `null` once the pointer left the values. */
  | { readonly type: 'hoverField'; readonly statblockId: string; readonly key: string | null }
  | { readonly type: 'editStart'; readonly of: SquareOwner; readonly page: number; readonly grip: BoxGrip; readonly rect: Rect; readonly at: PagePoint }
  | { readonly type: 'editMove'; readonly at: PagePoint }
  /** The square was let go, its change handed on. */
  | { readonly type: 'editEnd' };

const BROWSE: Tool = { kind: 'browse' };
const TOKENS: Tool = { kind: 'crop', for: { kind: 'token' }, drag: null };

/** The tool a mode rests on: browsing statblocks, drawing tokens. */
function restingTool(mode: ViewerMode): Tool {
  return mode === 'tokens' ? TOKENS : BROWSE;
}

export function initialViewer(page = 0, layout: PageLayout = 'spread', firstPagePaired = false): ViewerState {
  return { mode: 'statblocks', tokenList: 'all', tool: BROWSE, page: Math.max(0, page), layout, firstPagePaired, zoom: MIN_ZOOM, moved: 'jump', edit: null, hovered: null, shown: null, field: null, card: null, fixedHere: null, turn: null };
}

export function sameOwner(a: SquareOwner, b: SquareOwner): boolean {
  return a.kind === 'art' ? b.kind === 'art' && a.statblockId === b.statblockId : b.kind === 'token' && a.id === b.id;
}

/** The tool without the square or box half drawn with it; pointing at a value belongs to the pages it was armed on. */
function undrawn(tool: Tool): Tool {
  if (tool.kind === 'point') return BROWSE;
  return tool.kind !== 'browse' && tool.drag ? { ...tool, drag: null } : tool;
}

/**
 * The viewer after its pages moved: what was being drawn, moved or hovered on the pages it leaves goes, and a drag
 * with a change of layout; `goto` shows its statblock in the strip and is a turn to its page, also where the view stands there,
 * which ends what the user pointed at.
 */
function viewed(state: ViewerState, action: PageViewAction): ViewerState {
  const next = pageViewReducer(state, action);
  if (action.type === 'zoom') return next;
  if (action.type === 'layout') return next === state ? state : { ...next, tool: undrawn(state.tool), edit: null, hovered: null };
  // A square or box half drawn belongs to the pages it was started on.
  const left = viewOf(next.page, next) !== viewOf(state.page, state);
  const turned = left ? { ...next, tool: undrawn(state.tool), edit: null, hovered: null, shown: null, field: null, card: null, fixedHere: null } : next;
  if (action.type !== 'goto') return turned;
  const away = turned.tool.kind === 'point' || turned.card !== null ? { ...turned, tool: turned.tool.kind === 'point' ? BROWSE : turned.tool, card: null } : turned;
  const shown = action.show === undefined || away.shown === action.show ? away : { ...away, shown: action.show, field: null };
  return shown.turn === next.page ? shown : { ...shown, turn: next.page };
}

export function viewerReducer(state: ViewerState, action: ViewerAction): ViewerState {
  switch (action.type) {
    case 'mode':
      return state.mode === action.mode ? state : { ...state, mode: action.mode, tool: restingTool(action.mode), edit: null, hovered: null };
    case 'tokenList':
      return state.tokenList === action.list ? state : { ...state, tokenList: action.list };
    case 'goto':
    case 'step':
    case 'layout':
    case 'zoom':
      return viewed(state, action);
    case 'pickArt':
      return { ...state, mode: 'statblocks', tool: { kind: 'crop', for: { kind: 'art', statblockId: action.statblockId }, drag: null } };
    case 'addBox':
      return { ...state, mode: 'statblocks', tool: { kind: 'box', for: action.for ?? 'add', drag: null }, hovered: null, card: null };
    case 'point':
      return { ...state, mode: 'statblocks', tool: { kind: 'point', statblockId: action.statblockId, key: action.key, drag: null, by: 'user' }, shown: action.statblockId, field: { statblockId: action.statblockId, key: action.key }, card: null, ...(action.turn === undefined ? {} : { turn: action.turn }) };
    case 'teachArm': {
      const { tool } = state;
      const free = state.card === null && (tool.kind === 'browse' || (tool.kind === 'point' && tool.by === 'teaching' && tool.drag === null));
      const { value } = action;
      if (!free || (tool.kind === 'point' && tool.statblockId === value?.statblockId && tool.key === value.key)) return state;
      if (value) return { ...state, tool: { kind: 'point', ...value, drag: null, by: 'teaching' }, shown: value.statblockId, field: value };
      return tool.kind === 'point' ? { ...state, tool: BROWSE } : state;
    }
    case 'fixedHere':
      return { ...state, fixedHere: { statblockId: action.statblockId, key: action.key } };
    case 'turned':
      return state.turn === null ? state : { ...state, turn: null };
    case 'answered': {
      const answers = (value: { readonly statblockId: string; readonly key: string } | null): boolean => value?.statblockId === action.statblockId && (action.key === null || valueOf(value.key) === valueOf(action.key));
      const { tool, card } = state;
      const [pointed, open] = [tool.kind === 'point' && answers(tool), answers(card)];
      return pointed || open ? { ...state, tool: pointed ? BROWSE : tool, card: open ? null : card } : state;
    }
    case 'card':
      return state.card === action.card ? state : { ...state, card: action.card };
    case 'cancel':
      if (state.edit) return { ...state, edit: null };
      if (state.tool.kind !== 'browse' && state.tool.drag) return { ...state, tool: { ...state.tool, drag: null } };
      if (state.tool.kind === 'browse' && state.card) return { ...state, card: null };
      return state.tool.kind === 'box' || state.tool.kind === 'point' || (state.tool.kind === 'crop' && state.tool.for.kind === 'art') ? { ...state, tool: restingTool(state.mode) } : state;
    case 'dragStart':
      return state.tool.kind !== 'browse' ? { ...state, tool: { ...state.tool, drag: { page: action.page, origin: action.at, to: action.at, ...(action.shift ? { shift: true } : {}) } } } : state;
    case 'dragMove':
      return state.tool.kind !== 'browse' && state.tool.drag ? { ...state, tool: { ...state.tool, drag: { ...state.tool.drag, to: action.at } } } : state;
    case 'dragEnd': {
      const { tool } = state;
      if (tool.kind === 'browse') return state;
      // A token and a taught statblock are drawn after another; art and a missed statblock's box once; the statblock asked about is
      // boxed once, and teaching goes on.
      if (tool.kind === 'box' && tool.for !== 'add') return { ...state, tool: { kind: 'box', for: 'teach', drag: null } };
      if (tool.kind === 'point') return { ...state, tool: BROWSE };
      return tool.kind === 'crop' && tool.for.kind === 'token' ? { ...state, tool: { ...tool, drag: null } } : { ...state, tool: restingTool(state.mode) };
    }
    case 'hover': {
      const shown = action.id ?? state.shown;
      if (state.hovered === action.id && state.shown === shown) return state;
      if (shown === state.shown) return { ...state, hovered: action.id };
      // Another statblock in the strip: a value of the one before is no longer under the pointer, nor pointed at.
      return { ...state, hovered: action.id, shown, field: null, tool: state.tool.kind === 'point' ? BROWSE : state.tool, card: null };
    }
    case 'hoverField': {
      if (action.key === null) return state.field === null ? state : { ...state, field: null };
      const same = state.field?.statblockId === action.statblockId && state.field.key === action.key;
      return same ? state : { ...state, field: { statblockId: action.statblockId, key: action.key } };
    }
    case 'editStart':
      return { ...state, edit: { of: action.of, page: action.page, grip: action.grip, rect: action.rect, from: action.at, to: action.at } };
    case 'editMove':
      return state.edit ? { ...state, edit: { ...state.edit, to: action.at } } : state;
    case 'editEnd':
      return state.edit ? { ...state, edit: null } : state;
  }
}
