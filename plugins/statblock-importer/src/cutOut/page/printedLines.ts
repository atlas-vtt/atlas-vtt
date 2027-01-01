import type { DisplayList, Font, Point, Quad } from 'mupdf';
import { intersection, rectHeight, rectWidth, unionAll, type Rect } from '../../geometry/rect';
import { boundedQuad } from '../../source/mupdfText';

/**
 * The lines of type of an area of a page, in its pixels: those the art was freed of, and those a scan holds unseen over
 * its picture. What the letters say is not kept, only where they stand. A line is as high as the letter of middling height
 * in it: some fonts, and in converted books a stray glyph in each line, are several times as high as what is read.
 */
export function printedLines(list: DisplayList, area: Rect, scale: number): Rect[] {
  const lines: Rect[] = [];
  let letters: Rect[] = [];
  const text = list.toStructuredText('');
  try {
    text.walk({
      beginLine(): void {
        letters = [];
      },
      onChar(char: string, origin: Point, font: Font, size: number, quad: Quad): void {
        font.destroy();
        if (char.trim() === '') return;
        const held = boundedQuad(quad, origin, size);
        const [across, down] = [[held[0], held[2], held[4], held[6]], [held[1], held[3], held[5], held[7]]];
        letters.push([Math.min(...across), Math.min(...down), Math.max(...across), Math.max(...down)]);
      },
      endLine(): void {
        const line = unionAll(letters);
        const seen = line && intersection([line[0], middling(letters, 1), line[2], middling(letters, 3)], area);
        if (seen && rectWidth(seen) > 0 && rectHeight(seen) > 0) lines.push([(seen[0] - area[0]) * scale, (seen[1] - area[1]) * scale, (seen[2] - area[0]) * scale, (seen[3] - area[1]) * scale]);
      },
    });
  } finally {
    text.destroy();
  }
  return lines;
}

function middling(letters: readonly Rect[], side: 1 | 3): number {
  return letters.map((letter) => letter[side]).sort((a, b) => a - b)[letters.length >> 1] ?? 0;
}
