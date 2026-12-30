import type { DisplayList, Matrix, Path, Text } from 'mupdf';
import { containsRect, intersection, overlapArea, rectArea, rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { Mupdf } from '../../source/mupdfLoader';
import { rectangularPath } from '../../source/mupdfPictures';
import { outlinedWord } from './outlinedWord';

interface Shape {
  readonly rect: Rect;
  readonly rectangle: boolean;
  readonly colour: string;
}

function bounds(shape: Path | Text, ctm: Matrix): Rect {
  // MuPDF accepts a null stroke for the fill bounds, though the binding only types stroked bounds.
  return (shape as unknown as { getBounds(stroke: null, matrix: Matrix): Rect }).getBounds(null, ctm);
}

function follows(a: Shape, b: Shape): boolean {
  const height = rectHeight(a.rect);
  const gap = b.rect[0] - a.rect[2];
  return a.colour === b.colour && height >= 3 && height <= 42 && rectWidth(a.rect) <= height * 1.5
    && Math.abs(a.rect[3] - b.rect[3]) < height * 0.25 && Math.abs(rectHeight(b.rect) - height) < height * 0.45
    && gap > -height * 0.2 && gap < height;
}

export function pagePaths(mupdf: Mupdf, list: DisplayList, area: Rect, framed: Rect, picture: Rect | null): {
  omit: Set<number>; vectors: Set<number>;
} {
  const shapes: (Shape | null)[] = [];
  const text: Rect[] = [];
  const omit = new Set<number>();
  let depth = 0;
  const record = (path: Path, ctm: Matrix, colour: number[]): void => {
    if (depth) return;
    const rect = bounds(path, ctm);
    if (!intersection(rect, area)) {
      shapes.push(null);
      return;
    }
    const rectangle = rectangularPath(path);
    if (!rectangle && outlinedWord(path, ctm, rect)) {
      omit.add(shapes.length);
      const panel = shapes.at(-1)?.rect;
      if (picture && panel && containsRect(panel, rect) && !containsRect(panel, picture)
        && Math.abs(panel[0] + panel[2] - rect[0] - rect[2]) < rectWidth(panel) * 0.4
        && rectArea(rect) > rectArea(panel) * 0.05) omit.add(shapes.length - 1);
    }
    shapes.push({ rect, rectangle, colour: colour.join(',') });
  };
  const device = new mupdf.Device({
    beginMask: (_area, _luminosity, space) => { space.destroy(); depth++; },
    endMask: () => void depth--,
    beginTile: () => { depth++; return 0; },
    endTile: () => void depth--,
    fillText: (run, ctm, space, _colour, alpha) => {
      try {
        if (!depth && alpha > 0) text.push(bounds(run, ctm));
      } finally {
        run.destroy();
        space.destroy();
      }
    },
    fillPath: (path, _evenOdd, ctm, space, colour) => {
      try {
        record(path, ctm, colour);
      } finally {
        path.destroy();
        space.destroy();
      }
    },
    strokePath: (path, stroke, ctm, space, colour) => {
      try {
        record(path, ctm, colour);
      } finally {
        stroke.destroy();
        path.destroy();
        space.destroy();
      }
    },
  });
  try {
    list.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }

  const vectors = new Set<number>();
  let row = 0;
  let letters = false;
  let touches = false;
  let spansFrame = false;
  shapes.forEach((shape, index) => {
    const previous = shapes[index - 1];
    if (!shape || !previous || !follows(previous, shape)) {
      row = index;
      letters = false;
    }
    if (!shape) return;
    if (!shape.rectangle) letters = true;
    if (letters && index - row >= 4) {
      for (let i = index - 4; i <= index; i++) omit.add(i);
    }
    const { rect } = shape;
    if (shape.rectangle && picture && !containsRect(rect, picture) && overlapArea(rect, picture)
      && text.some((run) => containsRect(rect, run, 2) && rectArea(run) > rectArea(rect) * 0.08)) omit.add(index);
    if (!shape.rectangle && !picture) vectors.add(index);
  });
  for (const index of vectors) {
    if (omit.has(index)) vectors.delete(index);
    else {
      const rect = shapes[index]!.rect;
      if (overlapArea(rect, framed) >= rectArea(framed) * 0.05) touches = true;
      if (rectWidth(rect) > rectWidth(framed) * 1.8 && rectHeight(rect) > rectHeight(framed)) spansFrame = true;
    }
  }
  // Many paths over a region much wider than the frame describe a scene, not an isolated drawing.
  if (!touches || (spansFrame && vectors.size > 20)) vectors.clear();
  return { omit, vectors };
}
