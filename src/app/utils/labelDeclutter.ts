import { BoxIndex } from '../pixi/viewCulling/boxIndex';

/** A box on the map, in one unit for all boxes compared (world pixels). */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** A label's box, named by the marker it belongs to. */
export interface LabelBox extends Box {
  readonly id: string;
}

const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const indexed = ({ left, top, right, bottom }: Box): { minX: number; minY: number; maxX: number; maxY: number } => ({ minX: left, minY: top, maxX: right, maxY: bottom });

/** The cells of the indexes: as wide as a label on average, so a label is filed in a cell or two. */
function cellSide(labels: readonly LabelBox[]): number {
  let sum = 0;
  let count = 0;
  for (const { left, right } of labels) {
    const width = right - left;
    if (width > 0 && Number.isFinite(width)) {
      sum += width;
      count++;
    }
  }
  return count > 0 ? sum / count : 1;
}

/**
 * Which labels show, as a map app does when markers crowd: in the order given, each one that covers
 * no label shown before it and no other marker (`markers`, by the same ids; a label never collides
 * with its own marker). Zooming in spreads the markers and brings the hidden names back. Pure. The
 * markers and the labels shown are filed in box indexes, so each label is tested only against those
 * near it, and a layout of thousands of labels costs about as many tests as labels.
 */
export function uncoveredLabels(labels: readonly LabelBox[], markers: readonly LabelBox[] = []): Set<string> {
  const shown = new Set<string>();
  if (labels.length === 0) return shown;
  const cell = cellSide(labels);
  const markerIndex = new BoxIndex<number>(cell);
  markers.forEach((marker, at) => markerIndex.set(at, indexed(marker)));
  const placed = new BoxIndex<number>(cell);
  labels.forEach((label, at) => {
    const box = indexed(label);
    if (markerIndex.touching(box).some((other) => markers[other]!.id !== label.id && overlaps(label, markers[other]!))) return;
    if (placed.touching(box).some((other) => overlaps(label, labels[other]!))) return;
    placed.set(at, box);
    shown.add(label.id);
  });
  return shown;
}
