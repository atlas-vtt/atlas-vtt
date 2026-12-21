import type { Rect } from '../../geometry/rect';
import { cutCover, type CoverOpen } from '../../panels/flight/coverOpen';
import type { CropInsets } from '../../read/pageCrop';
import type { PageTurn } from '../../read/pageTurn';
import type { PageTone } from '../../read/readerTypes';
import { viewSlots } from '../../read/spreads';
import type { PageBitmap } from '../../worker/protocol';
import type { MarksOf } from './leafMarks';
import { leafPlan, type Box, type LeafPlan, type SlotGeometry } from './leafPlan';
import { turnLeaf, type Leaf, type LeafOptions } from './leafTurn';
import { paperOver, type PaperSheet } from './paperSheets';
import { paperTone, plainPaper } from './paperTone';

/**
 * A book opening on two pages: its cover, brought down closed on the right page by its flight, turns open over the
 * spine as a leaf, its back the left page, the right page lying under it. No sound plays: no page is turned.
 */

/**
 * The cover's turn takes this long: quicker than a page read through (`LEAF_MS`), as a book just set down is opened
 * with one movement, and short enough that the open, begun as the cover still settles, is hardly longer than a landing.
 */
export const COVER_MS = 360;
/** Slowly while the cover settles on its page, then falling open, landing softly. */
const COVER_EASING = 'cubic-bezier(0.5, 0, 0.25, 1)';

/** The view the reader shows, as far as a cover opening onto it tells. */
export interface CoverScene {
  readonly view: { readonly layout: 'single' | 'spread'; readonly view: number; readonly pageCount: number; readonly zoom: number };
  readonly geometry: SlotGeometry | null;
}

export interface OpenCoverScene extends CoverScene {
  readonly bitmapOf: (page: number) => PageBitmap | null;
  readonly marksOf?: MarksOf;
  readonly tone?: PageTone;
  readonly crop?: CropInsets;
  readonly pageSizeOf?: (page: number) => { readonly width: number; readonly height: number };
  readonly artRectsOf?: (page: number) => readonly Rect[];
}

/** The cover's turn onto the spread `scene` shows, and the pages it opens onto; null where that is not two pages at the size that fits. */
export function coverOpening({ view, geometry }: CoverScene): { readonly plan: LeafPlan; readonly left: number; readonly right: number } | null {
  if (!geometry || view.layout !== 'spread' || view.zoom !== 1) return null;
  const [left = null, right = null] = viewSlots(view.view, view.pageCount, 'spread');
  if (left === null || right === null) return null;
  const turn: PageTurn = { direction: 1, layout: 'spread', front: null, back: left, reveals: right, under: null, lands: 'left', zoomed: false };
  return { plan: leafPlan(turn, geometry), left, right };
}

/** Where the two pages a cover opens onto stand in `layer`, and the slots they are drawn in. */
function sheetsOf(plan: LeafPlan, layer: HTMLElement): PaperSheet[] {
  const slot = (side: 'left' | 'right'): Element | null => layer.parentElement?.querySelector(`:scope > .asi-book-slot[data-side="${side}"]`) ?? null;
  const back = plan.faceAt180?.box;
  const sheets: [Box | null | undefined, 'left' | 'right'][] = [
    [back && { left: plan.hinge - back.left - back.width, top: back.top, width: back.width, height: back.height }, 'left'],
    [plan.shadowAt0, 'right'],
  ];
  return sheets.flatMap(([box, side]) => {
    const at = slot(side);
    return box && at ? [{ box, slot: at, side }] : [];
  });
}

/**
 * How the leaf of `open` turns in `layer`: from where the flight draws the cover now, the cover cut to its page as its
 * face, a page not drawn yet paper of `paper`. Null where the cover cannot be drawn.
 */
function coverLeaf(layer: HTMLElement, plan: LeafPlan, { picture, from, settleMs, startTime }: CoverOpen, paper: string): LeafOptions | null {
  const at = layer.getBoundingClientRect();
  const scale = layer.offsetWidth > 0 ? at.width / layer.offsetWidth : 1;
  const face = plan.faceAt0.box;
  const cover = cutCover(picture, face.width, face.height, layer.ownerDocument.defaultView?.devicePixelRatio ?? 1);
  if (!cover) return null;
  const start: Box = { left: (from.x - at.left) / scale, top: (from.y - at.top) / scale, width: from.width / scale, height: from.height / scale };
  return { cover: { width: cover.width, height: cover.height, bitmap: cover, rgba: null }, settle: { from: start, ms: settleMs }, ms: COVER_MS, easing: COVER_EASING, paper, ...(startTime !== null && { startTime }) };
}

/**
 * Turns `cover` open in `layer` onto the spread `scene` shows: the leaf, and plain paper over a page not drawn yet that
 * stays until it is (`paperOver`); null where the spread is not two pages at the size that fits.
 */
export function openCover(layer: HTMLElement, scene: OpenCoverScene, cover: CoverOpen, onEnd: () => void): { readonly leaf: Leaf; readonly paper: () => void } | null {
  const opening = coverOpening(scene);
  if (!opening) return null;
  const { plan, left, right } = opening;
  const [onLeft, onRight] = [scene.bitmapOf(left), scene.bitmapOf(right)];
  const drawn = onLeft ? new Map([[left, onLeft]]) : new Map<number, PageBitmap>();
  const known = onLeft ?? onRight;
  const pageTone = scene.tone ?? 'paper';
  const paperColor = known ? paperTone(known, pageTone) : plainPaper(pageTone);
  const options = coverLeaf(layer, plan, cover, paperColor);
  if (!options) return null;
  const paper = paperOver(layer, sheetsOf(plan, layer), paperColor);
  const leaf = turnLeaf(layer, plan, drawn, onEnd, {
    ...options,
    tone: pageTone,
    ...(scene.crop && { crop: scene.crop }),
    ...(scene.pageSizeOf && { pageSizeOf: scene.pageSizeOf }),
    ...(scene.artRectsOf && { artRectsOf: scene.artRectsOf }),
    ...(scene.marksOf && { marksOf: scene.marksOf }),
  });
  // The leaf has drawn what it shows of the cover.
  options.cover?.bitmap?.close();
  return { leaf, paper };
}
