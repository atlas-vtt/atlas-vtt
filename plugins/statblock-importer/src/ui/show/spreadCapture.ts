import type { Rect } from '../../geometry/rect';
import { croppedPageSize, NO_CROP, type CropInsets } from '../../read/pageCrop';
import type { PagePicture } from '../../read/pagePictures';
import type { PageSize } from '../read/placed';
import type { CaptureSlice } from './captureImage';
import type { PickedPicture } from './showState';

/**
 * Coordinate space for single-page or two-page spread selection: maps a selection rectangle across the spine into exact
 * PDF-page slices (accounting for active margin crop and mixed page heights) and projects embedded PDF pictures from
 * both pages into the shared spread space. Pure.
 */

/** Minimum overlap in PDF points for a slice to count (ignores sub-point grazing at the spine). */
const MIN_SLICE_PT = 0.5;

export interface SpreadPagePlacement {
  readonly page: number;
  /** Full uncropped PDF page dimensions in points. */
  readonly pageSize: PageSize;
  /** Visible rectangle of this page inside the spread coordinate space (in points). */
  readonly box: Rect;
  /** Offset from visible (0, 0) to full PDF page (0, 0) in points (from active crop insets). */
  readonly pdfOffset: { readonly x: number; readonly y: number };
}

export interface SpreadSpace {
  readonly size: PageSize;
  readonly pages: readonly SpreadPagePlacement[];
}

/** An embedded PDF picture projected into spread coordinates, preserving its source page and PDF rect for `draws`. */
export interface SpreadPicture extends PagePicture {
  readonly page: number;
  readonly sourceRect: Rect;
}

/** Coordinate space for a single page mounted in its own `.asi-reader-tool` surface (full uncropped PDF coordinates). */
export function singlePageSpace(page: number, pageSize: PageSize): SpreadSpace {
  return {
    size: pageSize,
    pages: [{ page, pageSize, box: [0, 0, pageSize.width, pageSize.height], pdfOffset: { x: 0, y: 0 } }],
  };
}

/**
 * Coordinate space for `.asi-book-spread__layer` matching `SpreadView`'s active slots (`[page]` in single-page layout,
 * or `[left | null, right | null]` in two-page spread layout): single page centred in its slot, left page right-aligned
 * against the spine, right page left-aligned against the spine, all vertically centred within `slotSize`.
 */
export function spreadSlotSpace(
  slots: readonly (number | null)[],
  pageSizeOf: (page: number) => PageSize,
  slotSize: PageSize,
  crop: CropInsets = NO_CROP,
): SpreadSpace {
  const two = slots.length === 2;
  const pages: SpreadPagePlacement[] = [];
  slots.forEach((page, index) => {
    if (page === null) return;
    const pageSize = pageSizeOf(page);
    const vis = croppedPageSize(pageSize, crop);
    const top = (slotSize.height - vis.height) / 2;
    const left = !two
      ? (slotSize.width - vis.width) / 2
      : index === 0
        ? slotSize.width - vis.width
        : slotSize.width;
    pages.push({
      page,
      pageSize,
      box: [left, top, left + vis.width, top + vis.height],
      pdfOffset: { x: crop.left * pageSize.width, y: crop.top * pageSize.height },
    });
  });
  return {
    size: { width: slotSize.width * (two ? 2 : 1), height: slotSize.height },
    pages,
  };
}

/**
 * Coordinate space for a two-page spread mounted in `.asi-book-spread__layer` (`SPINE = 0`).
 * Matches `SpreadView` slot layout: left page right-aligned in the left slot, right page left-aligned in the right
 * slot, both vertically centred within `slotSize`.
 */
export function twoPageSpace(
  leftPage: number,
  rightPage: number,
  pageSizeOf: (page: number) => PageSize,
  slotSize: PageSize,
  crop: CropInsets = NO_CROP,
): SpreadSpace {
  return spreadSlotSpace([leftPage, rightPage], pageSizeOf, slotSize, crop);
}

/** Splits a spread-space selection rectangle into 1 or 2 PDF page slices, left to right. */
export function splitSpreadRect(space: SpreadSpace, rect: Rect): readonly CaptureSlice[] {
  const slices: CaptureSlice[] = [];
  for (const placement of space.pages) {
    const ix0 = Math.max(rect[0], placement.box[0]);
    const iy0 = Math.max(rect[1], placement.box[1]);
    const ix1 = Math.min(rect[2], placement.box[2]);
    const iy1 = Math.min(rect[3], placement.box[3]);
    if (ix1 - ix0 <= MIN_SLICE_PT || iy1 - iy0 <= MIN_SLICE_PT) continue;
    slices.push({
      page: placement.page,
      pageSize: placement.pageSize,
      rect: [
        placement.pdfOffset.x + (ix0 - placement.box[0]),
        placement.pdfOffset.y + (iy0 - placement.box[1]),
        placement.pdfOffset.x + (ix1 - placement.box[0]),
        placement.pdfOffset.y + (iy1 - placement.box[1]),
      ],
      offsetY: iy0 - rect[1],
    });
  }
  return slices;
}

/** Projects each page's embedded PDF pictures into `space` coordinates (clipped to each page's visible box). */
export function spreadPictures(space: SpreadSpace, picturesByPage: ReadonlyMap<number, readonly PagePicture[]>): readonly SpreadPicture[] {
  const projected: SpreadPicture[] = [];
  for (const placement of space.pages) {
    const pictures = picturesByPage.get(placement.page);
    if (!pictures) continue;
    const dx = placement.box[0] - placement.pdfOffset.x;
    const dy = placement.box[1] - placement.pdfOffset.y;
    for (const picture of pictures) {
      const x0 = Math.max(placement.box[0], picture.rect[0] + dx);
      const y0 = Math.max(placement.box[1], picture.rect[1] + dy);
      const x1 = Math.min(placement.box[2], picture.rect[2] + dx);
      const y1 = Math.min(placement.box[3], picture.rect[3] + dy);
      if (x1 - x0 <= MIN_SLICE_PT || y1 - y0 <= MIN_SLICE_PT) continue;
      projected.push({
        page: placement.page,
        rect: [x0, y0, x1, y1],
        order: picture.order,
        sourceRect: picture.rect,
        draws: picture.draws,
      });
    }
  }
  return projected;
}

export interface ResolvedCapture {
  readonly slices: readonly CaptureSlice[];
  readonly totalWidth: number;
  readonly totalHeight: number;
  readonly pages: readonly number[];
}

/** Resolves a confirmed selection (picked embedded image or drawn single/spread box) into PDF render slices. */
export function resolveCapture(
  space: SpreadSpace,
  rect: Rect,
  source: PickedPicture | undefined,
  pageSizeOf: (page: number) => PageSize,
): ResolvedCapture {
  if (source) {
    const pageSize = pageSizeOf(source.page);
    return {
      slices: [{ page: source.page, pageSize, rect: source.rect, ...(source.draws && { draws: source.draws }) }],
      totalWidth: source.rect[2] - source.rect[0],
      totalHeight: source.rect[3] - source.rect[1],
      pages: [source.page],
    };
  }
  const slices = splitSpreadRect(space, rect);
  return {
    slices,
    totalWidth: rect[2] - rect[0],
    totalHeight: rect[3] - rect[1],
    pages: slices.map((slice) => slice.page),
  };
}
