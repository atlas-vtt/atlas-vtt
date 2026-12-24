import { RIBBON_SHADOW, RIBBON_SHEEN, RIBBON_STOPS, type BookmarkRibbonGeometry } from '../../read/bookmarkRibbon';

/** Cached `Path2D` per ribbon geometry so adjacent strips of a turning leaf parse the path once. */
const paths = new WeakMap<BookmarkRibbonGeometry, Path2D>();

function pathOf(ribbon: BookmarkRibbonGeometry): Path2D {
  let shape = paths.get(ribbon);
  if (!shape) {
    shape = new Path2D(ribbon.path);
    paths.set(ribbon, shape);
  }
  return shape;
}

/**
 * Paints a page's bookmark ribbon (`bookmarkRibbon`) into a canvas whose pixels show the page at `scale` pixels per
 * page point, matching `BookmarkRibbon.tsx` in path, crimson silk shading, transverse sheen, and whisper shadow.
 * A picture of part of the page (a strip of a turning leaf) translates its context to that part first.
 */
export function paintBookmarkRibbon(context: CanvasRenderingContext2D, ribbon: BookmarkRibbonGeometry, scale: number): void {
  const shape = pathOf(ribbon);
  context.save();
  context.scale(scale, scale);

  const fill = context.createLinearGradient(0, 0, 0, ribbon.height);
  for (const stop of RIBBON_STOPS) fill.addColorStop(stop.offset, stop.color);
  // Canvas shadow offset and blur are in device pixels, unaffected by `context.scale`.
  context.shadowColor = RIBBON_SHADOW.color;
  context.shadowBlur = RIBBON_SHADOW.blur * scale;
  context.shadowOffsetX = 0;
  context.shadowOffsetY = RIBBON_SHADOW.offsetY * scale;
  context.fillStyle = fill;
  context.fill(shape);

  context.shadowColor = 'transparent';
  context.shadowBlur = 0;
  context.shadowOffsetY = 0;
  const sheen = context.createLinearGradient(ribbon.x, 0, ribbon.x + ribbon.width, 0);
  for (const stop of RIBBON_SHEEN) sheen.addColorStop(stop.offset, stop.css);
  context.fillStyle = sheen;
  context.fill(shape);

  context.restore();
}
