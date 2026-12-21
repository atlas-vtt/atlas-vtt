import type { PreviewWindowLayout } from '../stores/pinnedNotePreviewSlice';
import { t } from '../i18n';
import { viewFrame } from '../packages/components/primitives/useKeepInView';
import { startPreviewWindowDrag, type PreviewWindowReach } from './previewWindowControls';
import { previewReach } from './previewWindowLayout';
import { NOTE_PREVIEW_LAYER_CLASS } from './uiLayers';
import { clamp } from '../utils/math';

export interface PreviewSize {
  readonly width: number;
  readonly height: number;
}

/** Standard US Letter width-over-height used while a book page's true aspect ratio is not yet known. */
export const DEFAULT_PAGE_ASPECT = 8.5 / 11;
/** Margin kept between a book page preview and its map view's edges. */
export const PAGE_EDGE_GAP = 10;
/** Smallest width and height a zoomed book page preview shrinks to. */
export const MIN_PAGE_WIDTH = 180;
export const MIN_PAGE_HEIGHT = 180;

const INITIAL_HEIGHT_SHARE = 0.58;
const INITIAL_MIN_HEIGHT = 260;
const INITIAL_MAX_HEIGHT = 560;
const WHEEL_LINE_PX = 16;
const WHEEL_MAX_STEP_PX = 240;
const WHEEL_ZOOM_SENSITIVITY = 0.0018;

function safeAspect(aspect: number): number {
  return Number.isFinite(aspect) && aspect > 0 ? aspect : DEFAULT_PAGE_ASPECT;
}

function widthBounds(bounds: PreviewSize, aspect: number): { min: number; max: number } {
  const usableW = Math.max(1, bounds.width - 2 * PAGE_EDGE_GAP);
  const usableH = Math.max(1, bounds.height - 2 * PAGE_EDGE_GAP);
  const max = Math.max(1, Math.min(usableW, usableH * aspect));
  const min = Math.min(max, Math.max(MIN_PAGE_WIDTH, MIN_PAGE_HEIGHT * aspect));
  return { min, max };
}

/** Starting size of a book page preview in a map view of `bounds`, keeping `aspect`. */
export function initialPagePreviewSize(bounds: PreviewSize, aspect: number): PreviewSize {
  const ratio = safeAspect(aspect);
  if (bounds.width <= 0 || bounds.height <= 0) {
    const height = 420;
    return { width: Math.round(height * ratio), height };
  }
  const { min, max } = widthBounds(bounds, ratio);
  const targetHeight = clamp(Math.round(bounds.height * INITIAL_HEIGHT_SHARE), INITIAL_MIN_HEIGHT, INITIAL_MAX_HEIGHT);
  const width = Math.round(clamp(targetHeight * ratio, min, max));
  return { width, height: Math.max(1, Math.round(width / ratio)) };
}

/** Reshapes an open preview to `aspect`, keeping it inside `bounds`. */
export function fitPageSizeToAspect(current: PreviewWindowLayout, bounds: PreviewSize, aspect: number): PreviewWindowLayout {
  const ratio = safeAspect(aspect);
  if (bounds.width <= 0 || bounds.height <= 0) {
    const width = Math.max(1, Math.round(current.height * ratio));
    return { ...current, width };
  }
  const { min, max } = widthBounds(bounds, ratio);
  const width = Math.round(clamp(current.height * ratio, min, max));
  const height = Math.max(1, Math.round(width / ratio));
  return {
    left: clamp(current.left, PAGE_EDGE_GAP, Math.max(PAGE_EDGE_GAP, bounds.width - width - PAGE_EDGE_GAP)),
    top: clamp(current.top, PAGE_EDGE_GAP, Math.max(PAGE_EDGE_GAP, bounds.height - height - PAGE_EDGE_GAP)),
    width,
    height,
  };
}

/**
 * Scales a book page preview by `factor` while keeping `aspect` exact and staying within `bounds`.
 * Anchors the zoom to `pointer` (in bounds-local coordinates) when it lies over the window, else the window's centre.
 */
export function zoomPagePreviewLayout(
  current: PreviewWindowLayout,
  bounds: PreviewSize,
  aspect: number,
  factor: number,
  pointer: { readonly x: number; readonly y: number } | null,
): PreviewWindowLayout {
  if (!Number.isFinite(factor) || factor <= 0) return current;
  const ratio = safeAspect(aspect);
  const hasBounds = bounds.width > 0 && bounds.height > 0;
  const limits = hasBounds ? widthBounds(bounds, ratio) : { min: MIN_PAGE_WIDTH, max: 2000 };
  const nextWidth = Math.round(clamp(current.width * factor, limits.min, limits.max));
  const nextHeight = Math.max(1, Math.round(nextWidth / ratio));

  const usePointer = pointer !== null
    && pointer.x >= current.left
    && pointer.x <= current.left + current.width
    && pointer.y >= current.top
    && pointer.y <= current.top + current.height;
  const anchorX = usePointer ? pointer.x : current.left + current.width / 2;
  const anchorY = usePointer ? pointer.y : current.top + current.height / 2;
  const shareX = current.width > 0 ? (anchorX - current.left) / current.width : 0.5;
  const shareY = current.height > 0 ? (anchorY - current.top) / current.height : 0.5;

  let left = Math.round(anchorX - shareX * nextWidth);
  let top = Math.round(anchorY - shareY * nextHeight);
  if (hasBounds) {
    left = clamp(left, PAGE_EDGE_GAP, Math.max(PAGE_EDGE_GAP, bounds.width - nextWidth - PAGE_EDGE_GAP));
    top = clamp(top, PAGE_EDGE_GAP, Math.max(PAGE_EDGE_GAP, bounds.height - nextHeight - PAGE_EDGE_GAP));
  }
  return { left, top, width: nextWidth, height: nextHeight };
}

/** Scale factor for a mouse wheel or trackpad pinch step: scrolling or pinching up grows the preview. */
export function wheelZoomFactor(
  event: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'DOM_DELTA_LINE' | 'DOM_DELTA_PAGE'>,
  pageHeight: number,
): number {
  const px = event.deltaMode === event.DOM_DELTA_LINE
    ? event.deltaY * WHEEL_LINE_PX
    : event.deltaMode === event.DOM_DELTA_PAGE
      ? event.deltaY * pageHeight
      : event.deltaY;
  return Math.exp(-clamp(px, -WHEEL_MAX_STEP_PX, WHEEL_MAX_STEP_PX) * WHEEL_ZOOM_SENSITIVITY);
}

/** Reads a page preview window's current box from layout or inline styles. */
export function readPagePreviewLayout(element: HTMLElement | null): PreviewWindowLayout {
  if (!element) return { left: 0, top: 0, width: 0, height: 0 };
  return {
    left: element.offsetLeft || parseFloat(element.style.left) || 0,
    top: element.offsetTop || parseFloat(element.style.top) || 0,
    width: element.offsetWidth || parseFloat(element.style.width) || 320,
    height: element.offsetHeight || parseFloat(element.style.height) || 420,
  };
}

/** Writes `layout` onto a page preview window's inline styles. */
export function writePagePreviewLayout(element: HTMLElement | null, layout: PreviewWindowLayout): void {
  if (!element) return;
  element.style.left = `${layout.left}px`;
  element.style.top = `${layout.top}px`;
  element.style.width = `${layout.width}px`;
  element.style.height = `${layout.height}px`;
}

/** Starts dragging a pinned book page preview from anywhere on the page, keeping its controls within view. */
export function startBookPageDrag(element: HTMLElement, event: PointerEvent, onEnd: () => void, threshold: number): () => void {
  const reach: PreviewWindowReach = {
    reach: () => {
      const controls = element.querySelector<HTMLElement>('.atlas-page-preview__controls');
      return previewReach(controls ? controls.getBoundingClientRect() : element.getBoundingClientRect(), element.getBoundingClientRect());
    },
    frame: () => viewFrame(element),
  };
  return startPreviewWindowDrag(element, event, reach, onEnd, threshold);
}

export interface PagePreviewShell {
  readonly wrapperEl: HTMLDivElement;
  readonly element: HTMLDivElement;
  readonly hostEl: HTMLDivElement;
  readonly controlsContainer: HTMLDivElement;
}

/** Builds the DOM shell of a floating book-page preview window inside `root`'s preview layer. */
export function createPagePreviewShell(root: HTMLElement): PagePreviewShell {
  const layer = root.querySelector<HTMLElement>(`.${NOTE_PREVIEW_LAYER_CLASS}`) ?? root;
  const wrapperEl = layer.createDiv({ cls: 'atlas-vtt-plugin atlas-vtt-root' });
  const element = wrapperEl.createDiv({ cls: 'atlas-page-preview-window' });
  element.setAttribute('tabindex', '-1');
  const hostEl = element.createDiv({ cls: 'atlas-page-preview__host' });
  const skeleton = element.createDiv({ cls: 'atlas-page-preview__skeleton' });
  skeleton.setAttribute('role', 'status');
  skeleton.setAttribute('aria-label', t('preview.pageLoading'));
  element.createDiv({ cls: 'atlas-page-preview__unavailable', text: t('preview.pageUnavailable') });
  const controlsContainer = element.createDiv({ cls: 'atlas-page-preview__controls-root' });
  return { wrapperEl, element, hostEl, controlsContainer };
}
