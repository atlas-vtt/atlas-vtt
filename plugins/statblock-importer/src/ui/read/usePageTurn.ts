import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { Rect } from '../../geometry/rect';
import { COVER_OPEN, coverOf } from '../../panels/flight/coverOpen';
import type { CropInsets } from '../../read/pageCrop';
import { drawsLeaf, pageTurnOf, soundDue, type TurnView } from '../../read/pageTurn';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import { openCover } from './coverTurn';
import type { MarksOf } from './leafMarks';
import { leafPages, leafPlan, type SlotGeometry } from './leafPlan';
import { leafRoom } from './leafRoom';
import { LEAF_MS, leafBitmaps, releaseLeafPool, turnLeaf, type Leaf } from './leafTurn';
import { usePageTurns } from './PageTurnContext';

export interface TurnScene {
  /** Where the pages stand now. */
  readonly view: TurnView;
  /** The slots as laid out; `null` before they are. */
  readonly geometry: SlotGeometry | null;
  /** A page's render at hand now, at the scale the spreads are rendered ahead at. */
  readonly bitmapOf: (page: number) => PageBitmap | null;
  /** A page's highlights as they are now. */
  readonly marksOf: MarksOf;
  /** Per-book reading tone applied to turning-leaf faces and paper sheets. */
  readonly tone?: PageTone;
  /** Active normalized margin crop applied to turning-leaf faces. */
  readonly crop?: CropInsets;
  /** Raw uncropped page size in page points, for dark-mode art preservation. */
  readonly pageSizeOf?: (page: number) => { readonly width: number; readonly height: number };
  /** Cached art regions for dark-mode art preservation. */
  readonly artRectsOf?: (page: number) => readonly Rect[];
}

const keyOf = ({ view, geometry, tone, crop }: TurnScene): string => [
  view.pageCount, view.layout, view.firstPagePaired, view.view, view.zoom, view.moved,
  geometry?.slotWidth, geometry?.slotHeight, geometry?.spine,
  tone ?? 'paper',
  crop ? `${crop.top},${crop.right},${crop.bottom},${crop.left}` : '0',
].join('|');

/**
 * Turns the spread's pages as a book's: a turn page by page plays the sound of paper and draws a leaf turning over in
 * `host` while the slots under it already show the new view. A change of what is shown (another turn, a jump, a zoom,
 * a resize, another book) ends the leaf at once, and so does letting go of the spread. The leaf is drawn before the
 * new view is painted, so no frame shows the new pages without it. A book's cover brought down on two pages by its
 * flight (`COVER_OPEN`) turns open the same way, as the one leaf.
 */
export function usePageTurn(host: RefObject<HTMLDivElement | null>, scene: TurnScene): void {
  const { animate, sounds } = usePageTurns();
  const latest = useRef({ scene, animate, sounds });
  const before = useRef<TurnView | null>(null);
  const leaf = useRef<Leaf | null>(null);
  const paper = useRef<(() => void) | null>(null);
  const lastTurn = useRef(Number.NEGATIVE_INFINITY);
  const lastSound = useRef(Number.NEGATIVE_INFINITY);
  const key = keyOf(scene);

  useLayoutEffect(() => {
    latest.current = { scene, animate, sounds };
  });

  useLayoutEffect(() => {
    const now = latest.current;
    const turn = before.current ? pageTurnOf(before.current, now.scene.view) : null;
    before.current = now.scene.view;
    const element = host.current;
    if (!turn || !element) {
      leaf.current?.end();
      paper.current?.();
      return;
    }
    const win = element.ownerDocument.defaultView;
    const at = win?.performance.now() ?? 0;
    const sinceLast = at - lastTurn.current;
    lastTurn.current = at;
    const { geometry } = now.scene;
    const plan = geometry && drawsLeaf(turn, { enabled: now.animate, reducedMotion: reducedMotionIn(element), sinceLast }) ? leafPlan(turn, geometry) : null;
    const bitmaps = plan && leafBitmaps(plan, now.scene.bitmapOf);
    // Measure room before ending any previous leaf so toggling `data-turning` never triggers a write-then-read reflow.
    const room = plan && bitmaps ? leafRoom(element, leafPages(plan)) : undefined;
    leaf.current?.end();
    paper.current?.();
    if (now.sounds && win && soundDue(lastSound.current, at)) {
      lastSound.current = at;
      // The sound's landing falls where the leaf lies down; a turn without a leaf is there at once.
      now.sounds.play(win, { direction: turn.direction, durationMs: bitmaps ? LEAF_MS : 0 });
    }
    if (!plan || !bitmaps) return;
    const started = turnLeaf(element, plan, bitmaps, () => {
      if (leaf.current === started) leaf.current = null;
    }, {
      marksOf: now.scene.marksOf,
      ...(room && { room }),
      ...(now.scene.tone && { tone: now.scene.tone }),
      ...(now.scene.crop && { crop: now.scene.crop }),
      ...(now.scene.pageSizeOf && { pageSizeOf: now.scene.pageSizeOf }),
      ...(now.scene.artRectsOf && { artRectsOf: now.scene.artRectsOf }),
    });
    leaf.current = started;
    // `key` stands for the view and the slots' geometry; the scene's book is told apart by the view.
  }, [host, key, scene.view.book]);

  const laidOut = scene.geometry !== null;
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    const open = (event: Event): void => {
      const cover = coverOf(event);
      if (!cover) return;
      leaf.current?.end();
      paper.current?.();
      const opened = openCover(element, latest.current.scene, cover, () => {
        if (leaf.current === opened?.leaf) leaf.current = null;
      });
      if (!opened) return;
      event.preventDefault();
      leaf.current = opened.leaf;
      paper.current = opened.paper;
    };
    element.addEventListener(COVER_OPEN, open);
    return () => element.removeEventListener(COVER_OPEN, open);
  }, [host, laidOut]);

  useLayoutEffect(() => () => {
    leaf.current?.end();
    paper.current?.();
    releaseLeafPool(host.current);
  }, [host]);
}
