import { unionAll, type Rect } from '../geometry/rect';

/**
 * Visual lines: spans of one column segment whose baselines lie within `BASELINE_TOLERANCE` of the
 * smaller font size, read left to right. Spans already hold their word spaces; a space is added
 * between two spans only where their ink is apart and neither brings one.
 */

export const BASELINE_TOLERANCE = 0.35;
export const SPACE_GAP_EM = 0.15;

export interface LineSpan {
  readonly index: number;
  readonly bbox: Rect;
  readonly baseline: number;
  readonly size: number;
  readonly text: string;
}

export interface BuiltLine {
  readonly spans: readonly number[];
  readonly bbox: Rect;
  readonly baseline: number;
  readonly size: number;
  readonly text: string;
}

export function buildLines(spans: readonly LineSpan[]): BuiltLine[] {
  const sorted = [...spans].sort((a, b) => a.baseline - b.baseline || a.bbox[0] - b.bbox[0]);
  const groups: { baseline: number; size: number; members: LineSpan[] }[] = [];
  for (const span of sorted) {
    const line = groups.find((group) => Math.abs(group.baseline - span.baseline) <= BASELINE_TOLERANCE * Math.min(group.size, span.size));
    if (line) {
      line.members.push(span);
      line.size = Math.max(line.size, span.size);
    } else {
      groups.push({ baseline: span.baseline, size: span.size, members: [span] });
    }
  }
  return groups
    .map((group) => {
      const members = [...group.members].sort((a, b) => a.bbox[0] - b.bbox[0]);
      return {
        spans: members.map((member) => member.index),
        bbox: unionAll(members.map((member) => member.bbox)) ?? [0, 0, 0, 0],
        baseline: group.baseline,
        size: group.size,
        text: joinSpanTexts(members),
      };
    })
    .sort((a, b) => a.baseline - b.baseline || a.bbox[0] - b.bbox[0]);
}

export function joinSpanTexts(spans: readonly LineSpan[]): string {
  let text = '';
  let previous: LineSpan | null = null;
  for (const span of spans) {
    if (previous) {
      const gap = span.bbox[0] - previous.bbox[2];
      const spaced = /\s$/.test(text) || /^\s/.test(span.text);
      if (!spaced && gap > SPACE_GAP_EM * Math.min(previous.size, span.size)) text += ' ';
    }
    text += span.text;
    previous = span;
  }
  return text.replace(/\s+/g, ' ').trim();
}
