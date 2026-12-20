import type { Rect } from '../geometry/rect';
import type { TurnSlot } from './pageTurn';
import type { PageLayout } from './spreads';

/**
 * The bookmark ribbon carried by a bookmarked page: one pure geometry and palette shared by the page's SVG overlay
 * (`BookmarkRibbon.tsx`) and the turning leaf's canvas painter (`paintBookmarkRibbon.ts`), so a page turning shows
 * the same ribbon from its first frame to its last without a pop. Pure.
 */

/** Which top corner of the page holds the ribbon: the outer corner of each page. */
export type RibbonSide = 'left' | 'right';

export interface RibbonStop {
  readonly offset: number;
  readonly color: string;
  readonly opacity: number;
  readonly css: string;
}

export interface BookmarkRibbonGeometry {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly notch: number;
  readonly bounds: Rect;
  readonly path: string;
}

/** Ribbon width as a share of the page's shorter side (~22 pt on US Letter). */
const WIDTH_SHARE = 0.036;
/** Total hanging length to width, tails included. */
const ASPECT = 2.25;
/** Swallowtail notch depth as a share of total hanging length. */
const NOTCH_SHARE = 0.25;
/** Outer horizontal inset as a share of the page's shorter side: clear of the page's outer rounded corner. */
const OUTER_INSET_SHARE = 0.058;
/** Softness of the sheared swallowtail tips and inner cleft, as shares of ribbon width. */
const TIP_SHARE = 0.06;
const CLEFT_SHARE = 0.07;

/**
 * Deep Venetian crimson along the ribbon's length: darkened subtly where it folds over the paper's top edge, warm and
 * rich along the body, gently receding at the cut tails. Reads clearly on white and tinted paper in both themes while
 * staying distinct from highlight and search colours.
 */
export const RIBBON_STOPS: readonly { readonly offset: number; readonly color: string }[] = [
  { offset: 0, color: '#7d1f24' },
  { offset: 0.14, color: '#a62e34' },
  { offset: 0.55, color: '#b0343a' },
  { offset: 1, color: '#98292f' },
];

/** Soft transverse silk sheen: subtle off-centre crown highlight and shaded selvage edges without any hard outline. */
export const RIBBON_SHEEN: readonly RibbonStop[] = [
  { offset: 0, color: 'rgb(30 8 10)', opacity: 0.14, css: 'rgb(30 8 10 / 0.14)' },
  { offset: 0.1, color: 'rgb(30 8 10)', opacity: 0.03, css: 'rgb(30 8 10 / 0.03)' },
  { offset: 0.36, color: 'rgb(255 240 236)', opacity: 0.09, css: 'rgb(255 240 236 / 0.09)' },
  { offset: 0.68, color: 'rgb(255 240 236)', opacity: 0.02, css: 'rgb(255 240 236 / 0.02)' },
  { offset: 0.9, color: 'rgb(30 8 10)', opacity: 0.03, css: 'rgb(30 8 10 / 0.03)' },
  { offset: 1, color: 'rgb(30 8 10)', opacity: 0.14, css: 'rgb(30 8 10 / 0.14)' },
];

/** Whisper of contact shadow beneath the cloth, in page points, so it scales proportionally with the page. */
export const RIBBON_SHADOW = {
  offsetY: 1.1,
  blur: 2.2,
  stdDeviation: 1.1,
  reach: 4,
  below: 5,
  rgb: 'rgb(28 14 14)',
  opacity: 0.18,
  color: 'rgb(28 14 14 / 0.18)',
} as const;

/** Motion timings and easings for setting and removing a bookmark on a visible page. */
export const RIBBON_DROP_MS = 220;
export const RIBBON_RETRACT_MS = 160;
export const RIBBON_DROP_EASING = 'cubic-bezier(0.23, 1, 0.32, 1)';
export const RIBBON_RETRACT_EASING = 'cubic-bezier(0.4, 0, 1, 1)';

/** Which corner carries the ribbon for a page in `layout`: left outer corner on a spread's left (odd) page, right outer corner otherwise. */
export function ribbonSide(layout: PageLayout, page: number): RibbonSide {
  return layout === 'spread' && page % 2 === 1 ? 'left' : 'right';
}

/** Which corner carries the ribbon for a rendered page slot. */
export function ribbonSideOf(side: TurnSlot = 'single'): RibbonSide {
  return side === 'left' ? 'left' : 'right';
}

const r = (value: number): string => String(Math.round(value * 1000) / 1000);

/**
 * The bookmark ribbon's geometry in page points for a page of `page` dimensions on `side`.
 * Its swallowtail foot uses soft quadratic curves at both sheared tips and the inner cleft so it reads as cut cloth.
 */
export function bookmarkRibbon(page: { readonly width: number; readonly height: number }, side: RibbonSide): BookmarkRibbonGeometry {
  const unit = Math.min(page.width, page.height);
  const width = unit * WIDTH_SHARE;
  const height = width * ASPECT;
  const notch = height * NOTCH_SHARE;
  const inset = unit * OUTER_INSET_SHARE;
  const x = side === 'left' ? inset : page.width - inset - width;
  const xR = x + width;
  const cx = x + width / 2;
  const yApex = height - notch;
  const tip = width * TIP_SHARE;
  const cleft = width * CLEFT_SHARE;
  const slope = notch / (width / 2);
  const cleftY = cleft * slope * 0.92;
  const tipX = tip * 0.9;
  const tipY = tip * 0.85;
  const path = [
    `M ${r(x)} 0`,
    `L ${r(xR)} 0`,
    `L ${r(xR)} ${r(height - tip)}`,
    `Q ${r(xR)} ${r(height)} ${r(xR - tipX)} ${r(height - tipY)}`,
    `Q ${r(x + width * 0.72)} ${r(yApex + notch * 0.42)} ${r(cx + cleft)} ${r(yApex + cleftY)}`,
    `Q ${r(cx)} ${r(yApex)} ${r(cx - cleft)} ${r(yApex + cleftY)}`,
    `Q ${r(x + width * 0.28)} ${r(yApex + notch * 0.42)} ${r(x + tipX)} ${r(height - tipY)}`,
    `Q ${r(x)} ${r(height)} ${r(x)} ${r(height - tip)}`,
    'Z',
  ].join(' ');
  return { x, y: 0, width, height, notch, bounds: [x, 0, xR, height], path };
}
