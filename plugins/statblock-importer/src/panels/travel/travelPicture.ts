import type { Rect } from '../panelGeometry';
import { PAGES_SHOWN } from '../flight/flightPlaces';

/** How a panel's ground looks at one end of a travel: a floating surface, the whole view's, or none (its page's shape). */
export type GroundLook = 'floating' | 'full' | 'none';

/**
 * A panel drawn as it was when it set out to change its size: its ground, its pages and the rest of it, which the
 * travel moves while the panel itself, laid out at its new size, is hidden under it.
 */
export interface TravelPicture {
  /** Over the layer's panels, at the panel's depth. */
  readonly element: HTMLElement;
  /** The ground it had, laid out where it stood; none where it had none. */
  readonly ground: HTMLElement | null;
  /** The panel as it stood, its own ground taken off. */
  readonly still: HTMLElement;
  /** Its pages, where it shows a book open. */
  readonly pages: HTMLElement | null;
  /** Everything of it but its pages and what holds them: what fades as it sets out. */
  readonly rest: readonly HTMLElement[];
  /** Where it stood, and its pages, in the layer. */
  readonly from: Rect;
  readonly pagesFrom: Rect | null;
}

/** The parts of a panel that are not drawn into its picture: its edges to resize it by, and a leaf turning over. */
const LEFT_OUT = '.asi-panel__edge, .asi-page-turn';

/** A frame's ground: what its mode and shape give it. */
export function groundOf(frame: HTMLElement): GroundLook {
  if (frame.dataset.mode === 'full') return 'full';
  return frame.hasAttribute('data-shaped') ? 'none' : 'floating';
}

/** `element`'s box, from `origin`. */
export const rectIn = (element: Element, origin: DOMRect): Rect => {
  const box = element.getBoundingClientRect();
  return { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height };
};

/** A panel's ground of `look` in `picture`, laid out at `at` and under what is in it already; none for `none`. */
export function groundIn(picture: HTMLElement, look: GroundLook, at: Rect): HTMLElement | null {
  if (look === 'none') return null;
  const element = picture.ownerDocument.createElement('div');
  element.className = 'asi-panel asi-panel-travel__ground';
  element.dataset.mode = look;
  Object.assign(element.style, { inset: 'auto', left: `${at.x}px`, top: `${at.y}px`, width: `${at.width}px`, height: `${at.height}px` });
  picture.prepend(element);
  return element;
}

const isElement = (node: Element): node is HTMLElement => 'style' in node;

/** Copies what every canvas of `from` shows onto its copy in `to`, which a copy of an element leaves blank. */
function copyCanvases(from: HTMLElement, to: HTMLElement): void {
  const sources = from.querySelectorAll('canvas');
  const copies = to.querySelectorAll('canvas');
  sources.forEach((source, index) => {
    const copy = copies[index];
    if (!copy || source.width === 0 || source.height === 0) return;
    copy.width = source.width;
    copy.height = source.height;
    copy.getContext('2d')?.drawImage(source, 0, 0);
  });
}

/** The elements beside the way from `still` down to `pages`: everything of the panel that is not its pages. */
function restBeside(still: HTMLElement, pages: HTMLElement | null): HTMLElement[] {
  if (!pages) return [...still.children].filter(isElement);
  const rest: HTMLElement[] = [];
  for (let on: HTMLElement = pages; on !== still && on.parentElement; on = on.parentElement) {
    for (const beside of on.parentElement.children) if (beside !== on && isElement(beside)) rest.push(beside);
    // What holds the pages lets them grow past it, and paints no ground of its own: the picture's ground is its own.
    if (on !== pages) Object.assign(on.style, { background: 'none', boxShadow: 'none', borderColor: 'transparent', overflow: 'visible' });
  }
  return rest;
}

/**
 * Draws `frame` as it stands into `layer`, at `depth`: a copy of it, its canvases copied, standing where it stands with
 * its own ground taken off, over a ground of its look. Everything in it is still; the travel moves it.
 */
export function takePicture(frame: HTMLElement, layer: HTMLElement, depth: number): TravelPicture {
  const origin = layer.getBoundingClientRect();
  const from = rectIn(frame, origin);
  const original = frame.querySelector<HTMLElement>(PAGES_SHOWN);
  const pagesFrom = original ? rectIn(original, origin) : null;
  const element = layer.ownerDocument.createElement('div');
  element.className = 'asi-panel-travel';
  element.setAttribute('aria-hidden', 'true');
  element.style.zIndex = String(depth);
  const still = frame.cloneNode(true) as HTMLElement;
  copyCanvases(frame, still);
  for (const left of still.querySelectorAll(LEFT_OUT)) left.remove();
  for (const name of ['role', 'aria-modal', 'aria-label', 'data-travel', 'data-flying']) still.removeAttribute(name);
  for (const dialog of still.querySelectorAll('[role="dialog"], [aria-modal]')) {
    dialog.removeAttribute('role');
    dialog.removeAttribute('aria-modal');
  }
  still.dataset.picture = '';
  still.inert = true;
  Object.assign(still.style, { inset: 'auto', left: `${from.x}px`, top: `${from.y}px`, width: `${from.width}px`, height: `${from.height}px`, zIndex: 'auto', transform: 'none', opacity: '1' });
  const pages = still.querySelector<HTMLElement>(PAGES_SHOWN);
  const rest = restBeside(still, pages);
  element.append(still);
  const ground = groundIn(element, groundOf(frame), from);
  layer.append(element);
  return { element, ground, still, pages, rest, from, pagesFrom };
}
