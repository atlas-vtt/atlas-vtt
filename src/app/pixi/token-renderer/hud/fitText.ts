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
