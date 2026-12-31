import type { Rect } from '../../../geometry/rect';
import type { BoxGrip } from '../../../read/boxEdit';
import type { DraggedWord } from '../../../textReader/teach/fixes/fixTypes';
import { viewOf, type PageLayout, type PagePoint } from '../../../read/spreads';
import { pageViewReducer, type PageView, type PageViewAction } from '../../read/pageView';
import { MIN_ZOOM } from '../../read/spreadZoom';
import { valueOf } from './checkQueue';
import type { Mark } from './markWords';

/**
 * What the book view shows and what the pointer does on a page, as one state changed by one
 * reducer: Read's page view (the page, the layout and the zoom), and over it the mode (statblocks or
 * tokens), the tool (browsing, drawing a square for a statblock's art or a token, drawing the box
 * of a statblock or of a part of one, or pointing at the words a value stands in), the square or frame being moved or
 * resized, the statblock under the pointer, the one or the token open in the strip and whether the user picked it on its
 * page, the card that follows a pointing, and the page the view was just turned to. The strip lists what the mode is
 * about until the user opens one of it, by a click, a box drawn or a way to a statblock; that one stays whatever pages
 * are in view, until the user goes back or opens another. Pure.
 */

export type ViewerMode = 'statblocks' | 'tokens';

export type CropTarget = { readonly kind: 'art'; readonly statblockId: string } | { readonly kind: 'token' };

export interface Drag {
  readonly page: number;
  readonly origin: PagePoint;
  readonly to: PagePoint;
}

export type Tool =
  | { readonly kind: 'browse' }
  | { readonly kind: 'crop'; readonly for: CropTarget; readonly drag: Drag | null }
  /** A free rectangle around a statblock, or around a further part of statblock `partOf`. */
  | { readonly kind: 'box'; readonly partOf: string | null; readonly drag: Drag | null }
  /** A drag over the words the value `key` of a statblock stands in: it snaps to the words it touches. */
  | { readonly kind: 'point'; readonly statblockId: string; readonly key: string; readonly drag: Drag | null }
  /** A drag over words of a statblock's own frame, which nothing armed: it lasts while the pointer is held. */
  | { readonly kind: 'mark'; readonly statblockId: string; readonly drag: Drag };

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

/** What a box on a page that is moved or resized is: the square a statblock's art or a token is taken from, or a part of a statblock's frame, numbered from 0. */
export type SquareOwner =
  | { readonly kind: 'art'; readonly statblockId: string }
  | { readonly kind: 'token'; readonly id: string }
  | { readonly kind: 'frame'; readonly statblockId: string; readonly part: number };

/** A box on a page held by its middle, an edge or a corner; it is changed in the draft only once let go. */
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
  readonly tool: Tool;
  readonly edit: SquareEdit | null;
  /** The statblock under the pointer, on the page or in the strip. */
  readonly hovered: string | null;
  /** The statblock open in the strip; `null`: the strip lists them. */
  readonly shown: string | null;
  /** The token open in the strip, by its key in the grid (`tokenGrid`); `null`: the strip lists them. */
  readonly token: string | null;
  /** The user picked that statblock: its frame carries what can be done with it. */
  readonly picked: boolean;
  /** A box was just drawn, moved or taken away and nothing done since: Escape, pressed to end a tool that is off already, leaves nothing. */
  readonly boxed: boolean;
  readonly field: HoveredField | null;
  readonly card: ValueCardState | null;
  /** The words marked on the page, which the user is asked about there. */
  readonly mark: Mark | null;
  /** A value fixed on a book of scanned pages, which only that statblock takes: the line says so until the pages turn. */
  readonly fixedHere: HoveredField | null;
  /** The page the view was just turned to (`goto`), whose question's card scrolls into the view; `null` once that turn is drawn. */
  readonly turn: number | null;
}

export type ViewerAction =
  /** `goto`'s `show` names the statblock the strip shows there. */
  | PageViewAction
  | { readonly type: 'mode'; readonly mode: ViewerMode }
  /** The strip opens this statblock; the view stays where it is. */
  | { readonly type: 'open'; readonly id: string }
  /** The strip opens a token, by its key in the grid. */
  | { readonly type: 'openToken'; readonly key: string }
  /** From what is open in the strip back to the list it is of. */
  | { readonly type: 'back' }
  | { readonly type: 'pickArt'; readonly statblockId: string }
  /** The user picked a statblock; the strip shows it. */
  | { readonly type: 'select'; readonly id: string }
  /** The page is armed for a statblock's box, or with `partOf` for a further part of that statblock. */
  | { readonly type: 'addBox'; readonly partOf?: string }
  /** A box was drawn, moved or taken away: the tool is off, and the strip shows the statblock it frames where there is one. */
  | { readonly type: 'boxed'; readonly id: string | null }
  /** A step was taken back or made again: the tool and what is held are off, and a strip that shows a statblock shows the one it was about; `null` for none. */
  | { readonly type: 'wentBack'; readonly id: string | null }
  /**
   * The user armed the page to point at the words of value `key` of a statblock; its region lit. `turn`: the page the view
   * turns to, the statblock's, as `goto` does.
   */
  | { readonly type: 'point'; readonly statblockId: string; readonly key: string; readonly turn?: number }
  /** A card asks what a pointing could not settle; `null` puts it away. */
  | { readonly type: 'card'; readonly card: ValueCardState | null }
  /** A drag over the words of statblock `statblockId` begins, which the strip then shows. */
  | { readonly type: 'markStart'; readonly statblockId: string; readonly page: number; readonly from: PagePoint; readonly to: PagePoint }
  /** The words marked, by a drag or a click on their line of the sheet; `null` lets go of them. */
  | { readonly type: 'marked'; readonly mark: Mark | null }
  | { readonly type: 'fixedHere'; readonly statblockId: string; readonly key: string }
  /** The turn of the view is drawn: a card drawn after it keeps the view where it is. */
  | { readonly type: 'turned' }
  /** Value `key` of a statblock was answered, a part of it or every value (`null`): pointing at it and its follow-up end. */
  | { readonly type: 'answered'; readonly statblockId: string; readonly key: string | null }
  /** Escape: what is held or drawn goes, then the card or the tool, then the user's pick, then what is open in the strip. */
  | { readonly type: 'cancel' }
  | { readonly type: 'dragStart'; readonly page: number; readonly at: PagePoint }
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
  return { mode: 'statblocks', tool: BROWSE, page: Math.max(0, page), layout, firstPagePaired, zoom: MIN_ZOOM, moved: 'jump', edit: null, hovered: null, shown: null, token: null, picked: false, boxed: false, field: null, card: null, mark: null, fixedHere: null, turn: null };
}

export function sameOwner(a: SquareOwner, b: SquareOwner): boolean {
  if (a.kind === 'token') return b.kind === 'token' && a.id === b.id;
  if (a.kind === 'art') return b.kind === 'art' && a.statblockId === b.statblockId;
  return b.kind === 'frame' && a.statblockId === b.statblockId && a.part === b.part;
}

/** The tool without the square or box half drawn with it; pointing at a value belongs to the pages it was armed on. */
function undrawn(tool: Tool): Tool {
  if (tool.kind === 'point' || tool.kind === 'mark') return BROWSE;
  return tool.kind !== 'browse' && tool.drag ? { ...tool, drag: null } : tool;
}

/** The strip shows statblock `id`, `picked` by the user: a value of the one before is no longer under the pointer, nor pointed at. */
function showing(state: ViewerState, id: string, picked: boolean): ViewerState {
  if (state.shown === id) return state.picked === picked ? state : { ...state, picked };
  return { ...state, shown: id, picked, field: null, tool: (toolOf(state.tool) ?? id) === id && state.tool.kind !== 'point' ? state.tool : BROWSE, card: null, mark: null };
}

/** The statblock a tool is taken up for; `null` for one that is about none, or about any. */
function toolOf(tool: Tool): string | null {
  if (tool.kind === 'point' || tool.kind === 'mark') return tool.statblockId;
  if (tool.kind === 'box') return tool.partOf;
  return tool.kind === 'crop' && tool.for.kind === 'art' ? tool.for.statblockId : null;
}

/** The strip on its list again: what was pointed at, asked or picked of the statblock it showed goes with it. */
function listing(state: ViewerState): ViewerState {
  if (state.mode === 'tokens') return state.token === null ? state : { ...state, token: null };
  const ofOne = toolOf(state.tool) !== null;
  if (state.shown === null && !ofOne) return state;
  return { ...state, shown: null, picked: false, field: null, card: null, mark: null, ...(ofOne ? { tool: BROWSE } : {}) };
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
  const turned = left ? { ...next, tool: undrawn(state.tool), edit: null, hovered: null, picked: false, boxed: false, field: null, card: null, mark: null, fixedHere: null } : next;
  if (action.type !== 'goto') return turned;
  const away = turned.tool.kind === 'point' || turned.card !== null ? { ...turned, tool: turned.tool.kind === 'point' ? BROWSE : turned.tool, card: null } : turned;
  const shown = action.show === undefined ? away : showing(viewerReducer(away, { type: 'mode', mode: 'statblocks' }), action.show, true);
  return shown.turn === next.page ? shown : { ...shown, turn: next.page };
}

export function viewerReducer(state: ViewerState, action: ViewerAction): ViewerState {
  switch (action.type) {
    case 'mode':
      return state.mode === action.mode ? state : { ...state, mode: action.mode, tool: restingTool(action.mode), shown: null, token: null, picked: false, field: null, card: null, edit: null, hovered: null, mark: null };
    case 'open':
      return showing(state.mode === 'statblocks' ? state : viewerReducer(state, { type: 'mode', mode: 'statblocks' }), action.id, false);
    case 'openToken':
      return state.token === action.key ? state : { ...state, token: action.key };
    case 'back':
      return listing(state);
    case 'goto':
    case 'step':
    case 'layout':
    case 'zoom':
      return viewed(state, action);
    case 'pickArt':
      return { ...state, mode: 'statblocks', tool: { kind: 'crop', for: { kind: 'art', statblockId: action.statblockId }, drag: null } };
    case 'addBox':
      return { ...state, mode: 'statblocks', tool: { kind: 'box', partOf: action.partOf ?? null, drag: null }, hovered: null, card: null, mark: null, boxed: false };
    case 'boxed': {
      const done: ViewerState = { ...state, tool: restingTool(state.mode), edit: null, mark: null };
      return { ...(action.id === null ? { ...done, picked: false } : showing(done, action.id, true)), boxed: true };
    }
    case 'wentBack': {
      const done: ViewerState = { ...state, tool: restingTool(state.mode), edit: null, boxed: false };
      // The list shows a step in it as well as the statblock does.
      return action.id === null || state.shown === null ? done : showing(done, action.id, true);
    }
    case 'select':
      return { ...showing(state, action.id, true), boxed: false };
    case 'point':
      return { ...(action.turn === undefined ? state : viewed(state, { type: 'goto', page: action.turn, pageCount: action.turn + 1, show: action.statblockId })), mode: 'statblocks', tool: { kind: 'point', statblockId: action.statblockId, key: action.key, drag: null }, shown: action.statblockId, picked: true, boxed: false, field: { statblockId: action.statblockId, key: action.key }, card: null, mark: null };
    case 'markStart':
      return { ...showing(state, action.statblockId, true), boxed: false, mark: null, tool: { kind: 'mark', statblockId: action.statblockId, drag: { page: action.page, origin: action.from, to: action.to } } };
    case 'marked':
      return { ...state, mark: action.mark, tool: state.tool.kind === 'mark' ? BROWSE : state.tool };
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
      if (state.tool.kind === 'mark') return { ...state, tool: BROWSE };
      if (state.mark) return { ...state, mark: null };
      if (state.tool.kind !== 'browse' && state.tool.drag) return { ...state, tool: { ...state.tool, drag: null } };
      if (state.tool.kind === 'browse' && state.card) return { ...state, card: null };
      if (state.tool.kind === 'box' || state.tool.kind === 'point' || (state.tool.kind === 'crop' && state.tool.for.kind === 'art')) return { ...state, tool: restingTool(state.mode) };
      if (state.picked) return { ...state, picked: false };
      return listing(state);
    case 'dragStart':
      return state.tool.kind !== 'browse' ? { ...state, tool: { ...state.tool, drag: { page: action.page, origin: action.at, to: action.at } } } : state;
    case 'dragMove':
      return state.tool.kind !== 'browse' && state.tool.drag ? { ...state, tool: { ...state.tool, drag: { ...state.tool.drag, to: action.at } } } : state;
    case 'dragEnd': {
      const { tool } = state;
      if (tool.kind === 'browse') return state;
      // Tokens are drawn one after another, each into the grid, whatever was open over it; art, a statblock's box and a pointing once.
      return tool.kind === 'crop' && tool.for.kind === 'token' ? { ...state, tool: { ...tool, drag: null }, token: null } : { ...state, tool: restingTool(state.mode) };
    }
    case 'hover':
      return state.hovered === action.id ? state : { ...state, hovered: action.id };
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
