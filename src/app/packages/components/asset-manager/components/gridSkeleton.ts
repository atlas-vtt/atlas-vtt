import { ENCOUNTER_PREVIEW_COUNT, encounterPreviewStyle } from '../utils/encounterPreviewLayout';
import type { AnyAsset } from '../types';

/** How far past the mounted rows placeholders are drawn: more than a scroll can cover before the next render. */
const REACH_PX = 2400;
/** A name's placeholder bar, as a share of the card's width and of the name's font size (`Skeleton`'s text shape). */
const NAME_BAR_WIDTH = 0.5;
const NAME_BAR_HEIGHT = 0.7;

/** Where a card's art and name lie inside its cell, in px from the cell's top left corner; a book's card has no name. */
export interface CardLayout {
  art: { x: number; y: number; width: number; height: number; radius: number };
  name: { y: number; height: number; fontSize: number } | null;
}

/** A row of the grid that is not mounted, in px from the grid's top left corner. */
export interface RestRegion {
  /** The row's index, which keys its element: a row keeps its place and size while the grid scrolls. */
  row: number;
  top: number;
  height: number;
  /** Set for a last row that is not full; otherwise the region spans the grid. */
  width?: number;
}

/** Reads a mounted card's layout. Offsets, not client rects: a cell that is animating is scaled. */
export function measureCard(cell: HTMLElement): CardLayout | null {
  const art = cell.querySelector<HTMLElement>('.atlas-asset-card-thumb');
  const name = cell.querySelector<HTMLElement>('.atlas-asset-card-name');
  if (!art || art.offsetWidth === 0) return null;
  return {
    art: { x: art.offsetLeft, y: art.offsetTop, width: art.offsetWidth, height: art.offsetHeight, radius: parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0 },
    name: name && { y: name.offsetTop, height: name.offsetHeight, fontSize: parseFloat(getComputedStyle(name).fontSize) || 0 },
  };
}

/**
 * A cell's height once at rest. A book's cover may still be growing into its shape (`_book-cards.scss`), its cell
 * with it: its height at rest is its frame around the cover, read now, and a cover as tall as the shelf.
 */
export function restingCellHeight(cell: HTMLElement, shelf: number | null): number {
  const art = cell.querySelector<HTMLElement>('.atlas-asset-card-thumb');
  const card = art?.parentElement;
  if (shelf === null || !art || !card) return cell.offsetHeight;
  // Used sizes, unrounded and untouched by the cell's transform.
  const size = (element: Element, side: 'height' | 'width' | 'marginTop'): number => parseFloat(getComputedStyle(element)[side]) || 0;
  return size(cell, 'height') - size(art, 'height') - size(card, 'marginTop') + shelf * size(art, 'width');
}

export function sameCardLayout(a: CardLayout | null, b: CardLayout | null): boolean {
  if (!a || !b) return a === b;
  const sameName = !a.name || !b.name ? a.name === b.name
    : a.name.y === b.name.y && a.name.height === b.name.height && a.name.fontSize === b.name.fontSize;
  return sameName && a.art.x === b.art.x && a.art.y === b.art.y && a.art.width === b.art.width && a.art.height === b.art.height
    && a.art.radius === b.art.radius;
}

/** The art of one card as the tab draws it: a token's circle, an encounter's group of three, a map's picture, a cover. */
function artShapes(type: AnyAsset['type'], { x, y, width, height, radius }: CardLayout['art']): string {
  const size = width;
  if (type === 'tokens') return `<circle cx='${x + size / 2}' cy='${y + size / 2}' r='${size / 2}'/>`;
  if (type !== 'encounters') return `<rect x='${x}' y='${y}' width='${width}' height='${height}' rx='${radius}'/>`;
  const share = (percent: string | number | undefined): number => (parseFloat(String(percent)) / 100) * size;
  return Array.from({ length: ENCOUNTER_PREVIEW_COUNT }, (_, index) => {
    const place = encounterPreviewStyle(index, ENCOUNTER_PREVIEW_COUNT);
    const diameter = share(place.width);
    const left = place.right === undefined ? share(place.left) : size - share(place.right) - diameter;
    return `<circle cx='${x + left + diameter / 2}' cy='${y + share(place.top) + diameter / 2}' r='${diameter / 2}'/>`;
  }).join('');
}

function nameBar(name: CardLayout['name'], cardWidth: number): string {
  if (!name) return '';
  const width = cardWidth * NAME_BAR_WIDTH;
  const height = name.fontSize * NAME_BAR_HEIGHT;
  return `<rect x='${(cardWidth - width) / 2}' y='${name.y + (name.height - height) / 2}' width='${width}' height='${height}' rx='${height / 2}'/>`;
}

/**
 * One grid cell as a mask image: the placeholder of a card's art and name where
 * a mounted card has them, tiled over the rows that are not mounted.
 */
export function cardMask(type: AnyAsset['type'], layout: CardLayout, cardWidth: number, pitchX: number, pitchY: number): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${pitchX}' height='${pitchY}'>${artShapes(type, layout.art)}${nameBar(layout.name, cardWidth)}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

interface MountedRows {
  /** The first and last mounted row; null while none is mounted. */
  firstRow: number | null;
  lastRow: number | null;
  assetCount: number;
  columns: number;
  pitchX: number;
  pitchY: number;
  gap: number;
}

/**
 * The rows around the mounted ones that hold assets, up to `REACH_PX` away: what
 * a scroll shows before the grid has rendered again. One region per row, so a
 * scroll only adds and removes rows at the ends and never resizes one (a region
 * per stretch was given a new height on every row scrolled). A last row that is
 * not full is as wide as its cards.
 */
export function unmountedRegions({ firstRow, lastRow, assetCount, columns, pitchX, pitchY, gap }: MountedRows): RestRegion[] {
  if (firstRow === null || lastRow === null || pitchY <= 0) return [];
  const reach = Math.ceil(REACH_PX / pitchY);
  const fullRows = Math.floor(assetCount / columns);
  const inLastRow = assetCount % columns;
  const rows = (from: number, to: number): RestRegion[] => Array.from({ length: Math.max(0, to - from) }, (_, index) => {
    const row = from + index;
    return { row, top: row * pitchY, height: pitchY - gap };
  });
  const below = lastRow + 1;
  const lastRowRegion = inLastRow > 0 && fullRows >= below && fullRows < below + reach
    ? [{ row: fullRows, top: fullRows * pitchY, height: pitchY - gap, width: inLastRow * pitchX - gap }]
    : [];
  return [
    ...rows(Math.max(0, firstRow - reach), firstRow),
    ...rows(below, Math.min(fullRows, below + reach)),
    ...lastRowRegion,
  ];
}
