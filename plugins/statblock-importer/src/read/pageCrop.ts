/**
 * Per-book margin cropping model: normalized page insets (`top`, `right`, `bottom`, `left`),
 * safe clamping, persistence parsing, and visible-page size helpers. Pure.
 */

export const PAGE_CROP_MODES = ['off', 'auto', 'custom'] as const;

export type PageCropMode = (typeof PAGE_CROP_MODES)[number];

/** Normalized margin insets trimmed from each edge of a page, each in `[0, MAX_CUSTOM_INSET]`. */
export interface CropInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Per-book crop preference persisted in `ReaderRecord` (omitted when `'off'`). */
export type PageCrop =
  | { readonly mode: 'off' }
  | { readonly mode: 'auto' }
  | { readonly mode: 'custom'; readonly x: number; readonly y: number };

export interface CropPageSize {
  readonly width: number;
  readonly height: number;
}

export const NO_CROP: CropInsets = { top: 0, right: 0, bottom: 0, left: 0 };
/** Maximum normalized inset per side for custom cropping (keeps >= 50% width and height visible). */
export const MAX_CUSTOM_INSET = 0.25;
/** Maximum normalized inset per side for auto-detection. */
export const MAX_AUTO_INSET = 0.22;
/** Default custom crop when switching from Full without an active auto-crop. */
export const DEFAULT_CUSTOM_CROP = { x: 0.06, y: 0.06 } as const;

export function roundInset(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clampSide(value: number, max: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return roundInset(Math.min(max, value));
}

/** Clamps normalized insets safely so every side stays within `[0, max]` and visible width/height >= 50%. */
export function clampInsets(insets: CropInsets, max = MAX_CUSTOM_INSET): CropInsets {
  const cap = Math.min(MAX_CUSTOM_INSET, Math.max(0, max));
  let left = clampSide(insets.left, cap);
  let right = clampSide(insets.right, cap);
  let top = clampSide(insets.top, cap);
  let bottom = clampSide(insets.bottom, cap);
  if (left + right > 0.5) {
    const k = 0.5 / (left + right);
    left = roundInset(left * k);
    right = roundInset(right * k);
  }
  if (top + bottom > 0.5) {
    const k = 0.5 / (top + bottom);
    top = roundInset(top * k);
    bottom = roundInset(bottom * k);
  }
  return left === 0 && right === 0 && top === 0 && bottom === 0 ? NO_CROP : { top, right, bottom, left };
}

export function insetsForCustom(x: number, y: number): CropInsets {
  const cx = clampSide(x, MAX_CUSTOM_INSET);
  const cy = clampSide(y, MAX_CUSTOM_INSET);
  return cx === 0 && cy === 0 ? NO_CROP : { top: cy, right: cx, bottom: cy, left: cx };
}

export function isCropActive(insets: CropInsets): boolean {
  return insets.top > 0 || insets.right > 0 || insets.bottom > 0 || insets.left > 0;
}

export function sameInsets(a: CropInsets, b: CropInsets): boolean {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

/** Visible normalized width and height remaining after trimming `insets`. */
export function cropVisible(insets: CropInsets): CropPageSize {
  return {
    width: Math.max(0.5, roundInset(1 - insets.left - insets.right)),
    height: Math.max(0.5, roundInset(1 - insets.top - insets.bottom)),
  };
}

/** Effective visible page dimensions in page points after applying `insets`. */
export function croppedPageSize(size: CropPageSize, insets: CropInsets): CropPageSize {
  if (!isCropActive(insets)) return size;
  const visible = cropVisible(insets);
  return { width: size.width * visible.width, height: size.height * visible.height };
}

/** Parses and sanitizes an untrusted crop value from disk or an action; returns `null` when off or invalid. */
export function cropOf(value: unknown): Exclude<PageCrop, { readonly mode: 'off' }> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.mode === 'auto') return { mode: 'auto' };
  if (raw.mode === 'custom' && typeof raw.x === 'number' && Number.isFinite(raw.x) && typeof raw.y === 'number' && Number.isFinite(raw.y)) {
    return { mode: 'custom', x: clampSide(raw.x, MAX_CUSTOM_INSET), y: clampSide(raw.y, MAX_CUSTOM_INSET) };
  }
  return null;
}

export function sameCrop(a: PageCrop | undefined, b: PageCrop | null | undefined): boolean {
  const left = a && a.mode !== 'off' ? a : null;
  const right = b && b.mode !== 'off' ? b : null;
  if (left === right) return true;
  if (!left || !right || left.mode !== right.mode) return false;
  return left.mode === 'auto' || (right.mode === 'custom' && left.x === right.x && left.y === right.y);
}

export {
  detectBookCrop,
  insetsFromBoxes,
  pageContentBox,
  pixelContentBox,
  samplePagesForCrop,
  type CropDocument,
  type CropTextLine,
  type NormalizedBox,
} from './detectPageCrop';
