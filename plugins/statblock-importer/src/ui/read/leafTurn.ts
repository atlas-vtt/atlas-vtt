import type { PageBitmap } from '../../worker/protocol';
import { drawBitmap } from '../common/BitmapCanvas';
import { leafView } from './leafDepth';
import { marksColours, paintMarks, type MarksOf, type PageMarks } from './leafMarks';
import type { HighlightColours } from './paintHighlights';
import { castFrames, fadeFrames, foldFrames, shadeFrames, spineFrames, stripFrames, type Frames } from './leafFrames';
import { leafRoom } from './leafRoom';
import { STRIPS } from './leafShape';
import { leafPages, leafReach, type Box, type LeafFace, type LeafPlan } from './leafPlan';
import { paperTone } from './paperTone';

/**
 * A leaf turning over the spread, drawn into `host` (an empty layer over the page slots) from the pages' renders, and
 * taken away once it lies down or `end` is called. It is built once and only animated after: the Web Animations API
 * moves `transform` and `opacity`, so no frame lays anything out or renders through React.
 */

export const LEAF_MS = 540;
/** Off quickly, landing softly. */
const LEAF_EASING = 'cubic-bezier(0.28, 0.32, 0.4, 1)';

/** A leaf turned otherwise than a page read through: a book's cover turning open. */
export interface LeafOptions {
  /** What the leaf's face at angle 0 shows where that face is no page. */
  readonly cover?: PageBitmap;
  /**
   * Where that face is drawn as the turn starts, in the layer, and how long it takes from there to lie on its page: the
   * page under it shows only once it lies there.
   */
  readonly settle?: { readonly from: Box; readonly ms: number };
  /** The tone of a face that shows no page yet; else read from a page the leaf shows. */
  readonly paper?: string;
  readonly ms?: number;
  readonly easing?: string;
  /**
   * The time on the document's timeline the turn began, where that was before the leaf is built: built in a long frame,
   * it plays from where it would be by the frame it first shows in, not from its first keyframe late.
   */
  readonly startTime?: number;
  /** The highlights of a page the leaf shows, painted into its pictures of the page: read as the turn begins. */
  readonly marksOf?: MarksOf;
}

/** How far either side of the spine the leaf standing over it shades the pages, as a share of a page's width. */
const SPINE_SHARE = 0.1;

/** A face settling onto its place, quickly and softly. */
const SETTLE = 'cubic-bezier(0.23, 1, 0.32, 1)';

export interface Leaf {
  /** Takes the leaf away at once; again it does nothing. */
  readonly end: () => void;
}

/** The renders of every page the plan shows, or `null` where one is not at hand: the turn then shows no leaf. */
export function leafBitmaps(plan: LeafPlan, bitmapOf: (page: number) => PageBitmap | null): ReadonlyMap<number, PageBitmap> | null {
  const pages = [plan.faceAt0.page, plan.faceAt180?.page ?? null, plan.under?.page ?? null].filter((page): page is number => page !== null);
  const found = new Map<number, PageBitmap>();
  for (const page of pages) {
    const bitmap = bitmapOf(page);
    if (!bitmap) return null;
    found.set(page, bitmap);
  }
  return found;
}

function place(element: HTMLElement, box: Box): void {
  element.style.left = `${box.left}px`;
  element.style.top = `${box.top}px`;
  element.style.width = `${box.width}px`;
  element.style.height = `${box.height}px`;
}

const part = (parent: HTMLElement, cls: string): HTMLDivElement => parent.createDiv({ cls });

/** A page's marks as its pictures paint them; their colours are read once, where the first is painted. */
interface Marks {
  readonly of: PageMarks;
  readonly colours: () => HighlightColours;
}

/** A page's picture with its `marks`, or plain paper of `tone`. */
function picture(parent: HTMLElement, bitmap: PageBitmap | null, tone: string, marks: Marks | null): void {
  if (bitmap) {
    const canvas = parent.createEl('canvas', { cls: 'asi-page-turn__picture' });
    if (drawBitmap(canvas, bitmap)) {
      if (marks) paintMarks(canvas, marks.of, marks.colours(), 0, bitmap.width / marks.of.width);
      return;
    }
    canvas.remove();
  }
  part(parent, 'asi-page-turn__paper').style.backgroundColor = tone;
}

/** Strips overlap by this much, in CSS pixels, so no seam shows between them. */
const SEAM = 1.5;

/**
 * The part of `face` a strip carries, from `x0` to `x1` from the hinge: the face seen at 180 is turned over in place,
 * so it carries its page's columns the other way round.
 */
function stripFace(parent: HTMLElement, face: LeafFace, at: 0 | 180, x0: number, x1: number, bitmap: PageBitmap | null, tone: string, marks: Marks | null): HTMLDivElement | null {
  const { box } = face;
  const far = box.left + box.width;
  const [from, to] = at === 0 ? [x0 - box.left, x1 - box.left] : [far - x1, far - x0];
  const low = Math.max(0, from - SEAM);
  const high = Math.min(box.width, to + SEAM);
  if (high <= low) return null;
  const element = part(parent, 'asi-page-turn__face');
  place(element, { left: (at === 0 ? box.left + low : far - high) - x0, top: box.top, width: high - low, height: box.height });
  if (at === 180) element.dataset.back = '';
  // The page's edges it carries have the page's corners; turned over in place, a face seen at 180 has them the same way round.
  const round = [low === 0 && 'left', high === box.width && 'right'].filter(Boolean).join(' ');
  if (round) element.dataset.round = round;
  if (bitmap?.bitmap) {
    const scale = bitmap.width / box.width;
    const canvas = element.createEl('canvas', { cls: 'asi-page-turn__picture' });
    canvas.width = Math.max(1, Math.round((high - low) * scale));
    canvas.height = bitmap.height;
    canvas.getContext('2d', { alpha: false })?.drawImage(bitmap.bitmap, low * scale, 0, (high - low) * scale, bitmap.height, 0, 0, canvas.width, canvas.height);
    if (marks) paintMarks(canvas, marks.of, marks.colours(), low * scale, bitmap.width / marks.of.width);
  } else {
    part(element, 'asi-page-turn__paper').style.backgroundColor = tone;
  }
  return element;
}

/**
 * The leaf's space moved and scaled so its face at angle 0 stands at `from`, then onto its page, about the space's
 * corner (`_page-turn.scss`): only `transform` is animated, so the compositor runs it alone.
 */
function settleFrames(plan: LeafPlan, from: Box): Keyframe[] {
  const page = plan.faceAt0.box;
  const scale = from.width / page.width;
  const [x, y] = [from.left - (plan.hinge + page.left) * scale, from.top - page.top * scale];
  return [{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: 'none' }];
}

export function turnLeaf(host: HTMLElement, plan: LeafPlan, bitmaps: ReadonlyMap<number, PageBitmap>, onEnd: () => void, options: LeafOptions = {}): Leaf {
  const bitmapOf = (page: number | null): PageBitmap | null => (page === null ? null : (bitmaps.get(page) ?? null));
  const faces = plan.faceAt180 ? ([[0, plan.faceAt0], [180, plan.faceAt180]] as const) : ([[0, plan.faceAt0]] as const);
  const pictureOf = (face: LeafFace, at: 0 | 180): PageBitmap | null => (face.page === null && at === 0 ? (options.cover ?? null) : bitmapOf(face.page));
  // Reading the paper's colour waits for the GPU: only a leaf with a blank face needs it.
  const toned = faces.some(([at, face]) => !pictureOf(face, at)) ? faces.map(([, face]) => bitmapOf(face.page)).find(Boolean) : null;
  const tone = options.paper ?? (toned ? paperTone(toned) : '');
  let colours: HighlightColours | null = null;
  const marksOn = (page: number | null): Marks | null => {
    const of = page === null ? null : (options.marksOf?.(page) ?? null);
    return of && { of, colours: () => (colours ??= marksColours(host)) };
  };
  // The one read of layout a turn makes: how much room its leaf has to rise in.
  const view = leafView(leafRoom(host, leafPages(plan)), plan);
  // Built detached so drawing every strip's canvas never forces a synchronous style or layout pass on the live tree.
  const stage = host.cloneNode(false) as HTMLElement;
  const pending: [HTMLElement, Frames][] = [];
  const timing: KeyframeAnimationOptions = { duration: options.ms ?? LEAF_MS, easing: options.easing ?? LEAF_EASING, fill: 'both' };
  const queue = (element: HTMLElement, frames: Frames): number => pending.push([element, frames]) - 1;

  if (plan.under) {
    const under = part(stage, 'asi-page-turn__page');
    // Its side of the spine, where it takes its gutter and casts no shadow (`_spine.scss`).
    if (plan.hides) under.dataset.side = plan.hides;
    place(under, plan.under.box);
    picture(under, bitmapOf(plan.under.page), tone, marksOn(plan.under.page));
  }
  for (const [face, box] of [[0, plan.shadowAt0], [180, plan.shadowAt180]] as const) {
    if (!box) continue;
    const clip = part(stage, 'asi-page-turn__clip');
    place(clip, box);
    const cast = part(clip, 'asi-page-turn__cast');
    cast.dataset.outward = (face === 0 ? plan.side : -plan.side) === 1 ? 'right' : 'left';
    queue(cast, castFrames(plan, face, box, view));
  }

  if (plan.faceAt180) {
    // Under the leaf, over the pages either side of the spine: a share of a page's width on each side.
    const pages = leafPages(plan);
    const reach = plan.faceAt0.box.width * SPINE_SHARE;
    const spine = part(stage, 'asi-page-turn__spine');
    place(spine, { left: plan.hinge - reach, top: pages.top, width: 2 * reach, height: pages.height });
    queue(spine, spineFrames(plan));
  }

  const space = part(stage, 'asi-page-turn__space');
  space.style.perspective = Number.isFinite(view.perspective) ? `${view.perspective}px` : 'none';
  space.style.perspectiveOrigin = `${plan.hinge}px ${view.originY}px`;
  if (plan.fades) queue(space, fadeFrames(plan));
  const leaf = part(space, 'asi-page-turn__leaf');
  leaf.style.left = `${plan.hinge}px`;
  // Each strip hangs on the one before it, so turning one turns every strip past it.
  const width = leafReach(plan) / STRIPS;
  const faceMarks = { 0: marksOn(plan.faceAt0.page), 180: marksOn(plan.faceAt180?.page ?? null) };
  let parent: HTMLElement = leaf;
  let firstIndex = -1;
  for (let strip = 0; strip < STRIPS; strip++) {
    const element = part(parent, 'asi-page-turn__strip');
    element.dataset.side = plan.side === 1 ? 'right' : 'left';
    element.style.left = `${strip === 0 ? Math.min(0, plan.side * width) : plan.side * width}px`;
    element.style.width = `${width}px`;
    element.style.height = `${plan.height}px`;
    const x0 = plan.side === 1 ? strip * width : -(strip + 1) * width;
    for (const [at, face] of faces) {
      const carried = stripFace(element, face, at, x0, x0 + width, pictureOf(face, at), tone, faceMarks[at]);
      if (!carried) continue;
      if (strip === 0) {
        carried.dataset.hinge = (at === 0) === (plan.side === 1) ? 'left' : 'right';
        // Over two pages a face is bound at the spine as its page is: the same gutter, so the spread at rest and the
        // turn's first and last frames show the spine alike.
        if (plan.faceAt180) {
          carried.style.setProperty('--asi-page-width', `${face.box.width}px`);
          part(carried, 'asi-page-turn__gutter');
        }
        queue(part(carried, 'asi-page-turn__fold'), foldFrames(plan));
      }
      queue(part(carried, 'asi-page-turn__shade'), shadeFrames(plan, strip, at));
    }
    const index = queue(element, stripFrames(plan, strip));
    if (firstIndex < 0) firstIndex = index;
    parent = element;
  }
  const parts = [...stage.childNodes];
  host.append(...parts);
  if (plan.hides) host.dataset.hides = plan.hides;
  host.dataset.turning = '';
  const animations = pending.map(([element, frames]) => element.animate(frames, timing));
  if (options.settle) {
    const settling = space.animate(settleFrames(plan, options.settle.from), { duration: options.settle.ms, easing: SETTLE, fill: 'backwards' });
    animations.push(settling);
    host.dataset.settling = plan.side === 1 ? 'right' : 'left';
    settling.finished.then(() => delete host.dataset.settling, () => undefined);
  }
  if (options.startTime !== undefined) for (const animation of animations) animation.startTime = options.startTime;
  const first = firstIndex >= 0 ? (animations[firstIndex] ?? null) : null;

  let ended = false;
  const end = (): void => {
    if (ended) return;
    ended = true;
    for (const animation of animations) animation.cancel();
    for (const node of parts) node.remove();
    delete host.dataset.hides;
    delete host.dataset.settling;
    delete host.dataset.turning;
    onEnd();
  };
  if (first) first.onfinish = end;
  return { end };
}
