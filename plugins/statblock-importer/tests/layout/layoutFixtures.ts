import type { Rect } from '../../src/geometry/rect';
import type { LineSpan } from '../../src/layout/lines';

/** Hand-made spans for the layout tests: one span per line, 9 pt, 12 pt leading. */

export interface Placed {
  readonly bbox: Rect;
  readonly text: string;
}

let next = 0;

export function span(x0: number, baseline: number, text: string, width = text.length * 4.5, size = 9): LineSpan {
  return { index: next++, bbox: [x0, baseline - size * 0.8, x0 + width, baseline + size * 0.25], baseline, size, text };
}

/** `count` lines of a column starting at `top`, each `width` wide. */
export function column(x0: number, top: number, count: number, label: string, width = 230): LineSpan[] {
  return Array.from({ length: count }, (_, line) => span(x0, top + line * 12, `${label} ${line + 1}`, width));
}

export function texts(leaves: readonly (readonly { readonly text?: string | undefined }[])[]): string[][] {
  return leaves.map((leaf) => leaf.map((item) => item.text ?? 'BOX'));
}
