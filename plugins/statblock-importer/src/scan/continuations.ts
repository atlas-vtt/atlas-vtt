import type { Rect, ScanBox, ScanPart } from './scanTypes';

/**
 * A long statblock runs on in a second frame that has neither name nor armour class, so no anchor
 * marks it. Such frames are found by their shape alone, and what was recognised in them decides
 * what they are.
 */

/** A box of a page with everything read inside it; `continuation` marks a frame no anchor claimed. */
export interface ScannedFrame extends ScanBox {
  readonly continuation: boolean;
}

/** What only a statblock's body says. */
const STATBLOCK_TEXT = /Attack Roll:|Saving Throw:|Hit:|Failure:|\(Recharge|\/Day\b|Trigger:|Legendary Action/;
const ARMOR_LINE = /^\W{0,2}A\s?C\s*[\dlIO]/;
/** Boxes whose left sides are less than this far apart, in pixels of the recognised raster, stand in one column. */
const SAME_COLUMN = 50;

function readsArmor(parts: readonly ScanPart[]): boolean {
  return parts.some((part) => part.ocr.some((line) => ARMOR_LINE.test(line.text)));
}

function textOf(parts: readonly ScanPart[]): string {
  return parts.flatMap((part) => part.ocr.map((line) => line.text)).join(' ');
}

/** Whether a statblock's box comes before a frame in reading order: in a column further left, or above it in its own. */
function standsBefore(box: Rect, frame: Rect): boolean {
  return box.x0 < frame.x0 - SAME_COLUMN || (box.x0 < frame.x0 + SAME_COLUMN && box.y1 <= frame.y0);
}

/**
 * The statblock boxes of one page, given all its boxes in reading order. A frame no anchor claimed
 * is a statblock of its own when it reads an armour class; it continues the statblock before it in
 * reading order when it reads like the body of one, and its parts then become further columns of
 * that box; any other frame is dropped. Frames are settled from the last to the first.
 */
export function attachContinuations(frames: readonly ScannedFrame[]): ScanBox[] {
  const out: { box: Omit<ScanBox, 'parts'>; parts: ScanPart[]; open: boolean }[] = frames.map((frame) => ({
    box: { page: frame.page, rect: frame.rect, scale: frame.scale },
    parts: [...frame.parts],
    open: frame.continuation,
  }));
  for (let i = out.length - 1; i >= 0; i--) {
    const frame = out[i];
    if (!frame?.open) continue;
    out.splice(i, 1);
    if (readsArmor(frame.parts)) {
      out.splice(i, 0, { box: { ...frame.box, unanchored: true }, parts: frame.parts, open: false });
      continue;
    }
    const host = out.filter((other) => !other.open && standsBefore(other.box.rect, frame.box.rect)).at(-1);
    if (host && STATBLOCK_TEXT.test(textOf(frame.parts))) host.parts.push(...frame.parts.map((part): ScanPart => ({ ...part, role: 'column', continued: true })));
  }
  return out.map(({ box, parts }) => ({ ...box, parts }));
}
