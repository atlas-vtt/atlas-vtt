import { createStore, type StoreApi } from 'zustand/vanilla';
import type { CutChoice } from '../../cutOut/cutChoice';
import type { Rect } from '../../geometry/rect';
import type { OutlineMorph } from '../../tokens/outlineMorph';
import type { PagePoint } from '../../read/spreads';
import type { BookDraft, Crop } from '../../scanJob/book/bookDraft';
import type { SquareOwner } from '../scan/book/viewerState';
import { BRUSH, NO_STEPS, type TouchUpSteps } from './touchUpState';

/**
 * What a view of the book shows of the figures cut out of its squares, beside the viewer's state: these change as the
 * pointer passes over a list or a page, and only what shows a figure follows them.
 */

/** A click on a page that is being answered, or was a moment ago. */
export interface Take {
  readonly key: number;
  readonly page: number;
  readonly at: PagePoint;
  /** The square it stands for; `null` until that is found. */
  readonly rect: Rect | null;
  /** Nothing was found there. */
  readonly nothing: boolean;
}

/** A figure that stands on a page by itself, known before it is pointed at. */
export interface StandingFigure {
  /** The square a click on it takes. */
  readonly rect: Rect;
  /** Its outline in page points. */
  readonly outline: string;
  /** How that square is cut. */
  readonly cut: CutChoice;
}

/** The token the last click on a page made. */
export interface TakenToken {
  readonly id: string;
  /** Its squares as they were found, one for each reading of the place: any other was drawn or moved by the user. */
  readonly rects: readonly Rect[];
  /** The name it was given, and not by the user. */
  readonly name: string;
}

/** A token that has just become one of another reading of its place: its outline goes from the one to the other. */
export interface FigureMorphing {
  readonly id: string;
  readonly page: number;
  readonly way: OutlineMorph;
  readonly from: Rect;
  readonly to: Rect;
  /** It has arrived: what else shows the figure's outline may take over. */
  readonly there: boolean;
}

/** A square whose figure can be cut out: a token's, or a statblock's art. */
export type CutOwner = Exclude<SquareOwner, { readonly kind: 'frame' }>;

export interface CutStageState {
  /** The square under the pointer, on its page or by its row in the list: its figure's outline shows. */
  readonly pointed: CutOwner | null;
  /** The square touched up over its page. */
  readonly touching: CutOwner | null;
  /** What was done to it in this visit. */
  readonly steps: TouchUpSteps;
  /** The brush: whether it adds to the figure or erases, and its width in CSS pixels. */
  readonly brush: { readonly keep: boolean; readonly size: number };
  /** Alt is held, which swaps what the brush does. */
  readonly swapped: boolean;
  /** Tokens just drawn, each until its figure has come into the list or shows there otherwise. */
  readonly arriving: readonly string[];
  /** The square of the last of them while its figure is looked for: the pages stay dimmed around it as they were while it was drawn. */
  readonly framed: Crop | null;
  /** Tokens whose figures are lit on their pages before they leave: the pages are dimmed, and the figures' own squares hidden. */
  readonly lit: readonly string[];
  /** Squares drawn or moved in this view, by their owner's name: they show that their figure is being found. */
  readonly sought: ReadonlySet<string>;
  /** The last of them. */
  readonly latest: CutOwner | null;
  readonly takes: readonly Take[];
  /** The last click found nothing, or no other reading of what is taken already, which the line over the pages says for a moment. */
  readonly nothing: 'here' | 'other' | null;
  readonly taken: TakenToken | null;
  /** The first token taken by a click, while the line over the pages says that another click reads it otherwise; `undefined` before there was one. */
  readonly offer: string | null | undefined;
  readonly morph: FigureMorphing | null;
  /** A mouse or pen was moved over the pages: what it can point at is worth knowing. */
  readonly pointing: boolean;
  /** The figures standing on the pages in view, by page. */
  readonly standing: ReadonlyMap<number, readonly StandingFigure[]>;
  /** The token whose name the book just gave. */
  readonly named: string | null;
}

export interface CutStage extends StoreApi<CutStageState> {
  /** The corrections of a square whose background was turned back on, for when it is removed again. */
  readonly corrections: Map<string, CutChoice>;
  /** The way back from the close-up of the square touched up; `null` where the pages were not zoomed for it. */
  zoomBack: (() => void) | null;
  /** The pages whose standing figures are all known. */
  readonly learned: Set<number>;
}

export function createCutStage(): CutStage {
  const store = createStore<CutStageState>()(() => ({ pointed: null, touching: null, steps: NO_STEPS, brush: { keep: true, size: BRUSH.first }, swapped: false, arriving: [], framed: null, lit: [], sought: new Set<string>(), latest: null, takes: [], nothing: null, taken: null, offer: undefined, morph: null, pointing: false, standing: new Map(), named: null }));
  return Object.assign(store, { corrections: new Map<string, CutChoice>(), zoomBack: null, learned: new Set<number>() });
}

export function ownerName(owner: CutOwner): string {
  return owner.kind === 'token' ? `token:${owner.id}` : `art:${owner.statblockId}`;
}

export function isOwner(a: CutOwner | null, b: CutOwner): boolean {
  return a !== null && ownerName(a) === ownerName(b);
}

/** The square as the draft has it now; `null` once it is gone, or art that is no square of a page. */
export function cropOf(draft: Pick<BookDraft, 'tokens' | 'statblocks'>, owner: CutOwner): Crop | null {
  if (owner.kind === 'token') return draft.tokens.find(({ id }) => id === owner.id)?.crop ?? null;
  const art = draft.statblocks.find(({ id }) => id === owner.statblockId)?.art;
  return art?.kind === 'crop' ? art.crop : null;
}

/** The square's figure is looked for from now on, and its page says so while that takes a while. */
export function seek(stage: CutStage, owner: CutOwner): void {
  const { sought } = stage.getState();
  stage.setState({ latest: owner, ...(sought.has(ownerName(owner)) ? {} : { sought: new Set([...sought, ownerName(owner)]) }) });
}

export function point(stage: CutStage, owner: CutOwner, inside: boolean): void {
  const { pointed } = stage.getState();
  if (inside ? isOwner(pointed, owner) : !isOwner(pointed, owner)) return;
  stage.setState({ pointed: inside ? owner : null });
}

export function touch(stage: CutStage, owner: CutOwner): void {
  seek(stage, owner);
  stage.setState({ touching: owner, steps: NO_STEPS, pointed: null });
}

/** Done with it; `away`: its page is out of view, whose zoom is the reader's own now. */
export function doneTouching(stage: CutStage, away = false): void {
  const { zoomBack } = stage;
  stage.zoomBack = null;
  if (!away) zoomBack?.();
  if (stage.getState().touching) stage.setState({ touching: null, steps: NO_STEPS, swapped: false });
}

/** Whether the brush adds now. */
export const adds = ({ brush, swapped }: CutStageState): boolean => brush.keep !== swapped;

/** The token's figure is on its way into the list no more: its row shows it. */
export function arrived(stage: CutStage, id: string): void {
  const { arriving } = stage.getState();
  if (arriving.includes(id)) stage.setState({ arriving: arriving.filter((each) => each !== id) });
}

/** A token was drawn at `crop`, whose figure comes into the list from there. */
export function arrive(stage: CutStage, id: string, crop: Crop): void {
  seek(stage, { kind: 'token', id });
  stage.setState(({ arriving }) => ({ arriving: [...arriving, id], framed: crop, pointed: null }));
}

/** The token a click on a page made: another click on it reads its place again. */
export function takenAs(stage: CutStage, taken: TakenToken): void {
  stage.setState(({ offer }) => ({ taken, offer: offer === undefined ? taken.id : null }));
}

/** The figure looked for at `crop` is known, or no longer waited for. */
export function unframe(stage: CutStage, crop: Crop): void {
  if (stage.getState().framed === crop) stage.setState({ framed: null });
}
