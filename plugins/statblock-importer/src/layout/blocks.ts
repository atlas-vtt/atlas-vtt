import type { Rect } from '../geometry/rect';

/**
 * Blocks: runs of lines in one column segment without a paragraph gap between them. A new block
 * starts where the white space above a line is larger than `BLOCK_GAP` times the segment's usual
 * line height, or where the size changes by `SIZE_JUMP` or more (a heading).
 */

export const BLOCK_GAP = 0.6;
export const SIZE_JUMP = 1.25;

export interface BlockLine {
  readonly bbox: Rect;
  readonly size: number;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Groups consecutive line indices (lines given top to bottom) into blocks. */
export function splitBlocks(lines: readonly BlockLine[]): number[][] {
  if (lines.length === 0) return [];
  const usual = median(lines.map((line) => line.bbox[3] - line.bbox[1]));
  const blocks: number[][] = [[0]];
  for (let i = 1; i < lines.length; i++) {
    const previous = lines[i - 1];
    const line = lines[i];
    if (!previous || !line) continue;
    const gap = line.bbox[1] - previous.bbox[3];
    const ratio = Math.max(line.size, previous.size) / Math.max(0.1, Math.min(line.size, previous.size));
    if (gap > BLOCK_GAP * usual || ratio >= SIZE_JUMP) blocks.push([i]);
    else blocks[blocks.length - 1]?.push(i);
  }
  return blocks;
}
