import { CanvasTextMetrics, type TextStyle } from 'pixi.js';

/** `text` as it fits into `room` (in the style's own pixels): whole, or cut with an ellipsis. */
export function fitText(text: string, style: TextStyle, room: number): string {
  const width = (part: string): number => CanvasTextMetrics.measureText(part, style).width;
  if (text === '' || width(text) <= room) return text;
  let fits = 1;
  let over = text.length;
  while (over - fits > 1) {
    const middle = (fits + over) >> 1;
    if (width(`${text.slice(0, middle).trimEnd()}…`) <= room) fits = middle;
    else over = middle;
  }
  return `${text.slice(0, fits).trimEnd()}…`;
}

/**
 * The part of `text` a field `room` wide shows while it is written, from which letter to which: as in any
 * text field the letters keep their size, and what is seen moves along with the caret. `from` is where the
 * part began that was seen before.
 */
export function writtenPart(text: string, caret: number, from: number, room: number, width: (part: string) => number): { from: number; to: number } {
  let start = Math.min(from, caret, text.length);
  while (start < caret && width(text.slice(start, caret)) > room) start++;
  // No room stays empty at the end while letters wait before the beginning
  while (start > 0 && width(text.slice(start - 1)) <= room) start--;
  let end = caret;
  while (end < text.length && width(text.slice(start, end + 1)) <= room) end++;
  return { from: start, to: end };
}
