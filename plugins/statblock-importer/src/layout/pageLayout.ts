import { unionAll, type Rect } from '../geometry/rect';
import { splitBlocks } from './blocks';
import { findContainers } from './containers';
import { BASELINE_TOLERANCE, buildLines, type BuiltLine, type LineSpan } from './lines';
import { readingOrder, type CutOptions } from './xyCut';

/**
 * A page's layout: containers are cut out first, then the page's flow (with each container as one
 * item) and each container's inside are put in reading order by `readingOrder`, and every column
 * segment becomes a region of lines and blocks.
 */

/** Columns are at least this share of the page wide: a four-column page still has columns. */
export const MIN_COLUMN_SHARE = 0.22;
export const MIN_GUTTER = 6;
/** Regions whose left edges lie within this share of the page width are in one column. */
const COLUMN_TOLERANCE = 0.1;

export interface LayoutBlock {
  readonly lines: readonly number[];
  readonly bbox: Rect;
}

export interface LayoutRegion {
  readonly bbox: Rect;
  readonly container: number | null;
  readonly column: number;
  readonly blocks: readonly number[];
}

export interface PageLayout {
  readonly containers: readonly Rect[];
  readonly lines: readonly BuiltLine[];
  readonly blocks: readonly LayoutBlock[];
  readonly regions: readonly LayoutRegion[];
}

interface FlowItem {
  readonly bbox: Rect;
  /** A line fragment: spans of one baseline without a wide gap between them. */
  readonly spans?: readonly LineSpan[];
  readonly box?: number;
}

/**
 * Spans on one baseline closer than this (em) are one fragment. A span's box holds its own spaces,
 * so spans of one sentence touch (gap 0); the narrowest gutter in the corpus, between the columns of
 * a two-column card, is 0.57 em measured from a span's trailing space.
 */
const FRAGMENT_GAP_EM = 0.3;

/**
 * Line fragments: the cut works on these, never on single spans, so a font change inside a line
 * (a bold word in prose, Cairn 2e) can never pass for a gutter.
 */
export function lineFragments(spans: readonly LineSpan[]): FlowItem[] {
  const sorted = [...spans].sort((a, b) => a.baseline - b.baseline || a.bbox[0] - b.bbox[0]);
  const fragments: { bbox: Rect; spans: LineSpan[]; baseline: number; size: number }[] = [];
  for (const span of sorted) {
    const fragment = fragments.find((candidate) => Math.abs(candidate.baseline - span.baseline) <= BASELINE_TOLERANCE * Math.min(candidate.size, span.size)
      && span.bbox[0] - candidate.bbox[2] < FRAGMENT_GAP_EM * Math.max(candidate.size, span.size)
      && candidate.bbox[0] - span.bbox[2] < FRAGMENT_GAP_EM * Math.max(candidate.size, span.size));
    if (fragment) {
      fragment.spans.push(span);
      fragment.bbox = unionAll([fragment.bbox, span.bbox]) ?? fragment.bbox;
      fragment.size = Math.max(fragment.size, span.size);
    } else {
      fragments.push({ bbox: span.bbox, spans: [span], baseline: span.baseline, size: span.size });
    }
  }
  return fragments.map((fragment) => ({ bbox: fragment.bbox, spans: fragment.spans }));
}

interface Segment {
  readonly spans: readonly LineSpan[];
  readonly container: number | null;
}

export function layoutPage(spans: readonly LineSpan[], shapes: readonly Rect[], width: number, height: number): PageLayout {
  const { boxes, owner } = findContainers(shapes, spans, width, height);
  const options: CutOptions = { minColumnWidth: MIN_COLUMN_SHARE * width, minGutter: MIN_GUTTER };
  const flow: FlowItem[] = [
    ...lineFragments(spans.filter((_, index) => owner[index] === null)),
    ...boxes.map((bbox, box) => ({ bbox, box })),
  ];
  const segments: Segment[] = [];
  for (const leaf of readingOrder(flow, options)) {
    let pending: LineSpan[] = [];
    for (const item of [...leaf].sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])) {
      if (item.spans) {
        pending.push(...item.spans);
        continue;
      }
      if (item.box === undefined) continue;
      if (pending.length) segments.push({ spans: pending, container: null });
      pending = [];
      const inside = lineFragments(spans.filter((_, index) => owner[index] === item.box));
      for (const part of readingOrder(inside, options)) segments.push({ spans: part.flatMap((fragment) => fragment.spans ?? []), container: item.box });
    }
    if (pending.length) segments.push({ spans: pending, container: null });
  }
  return assemble(segments, boxes, width);
}

function assemble(segments: readonly Segment[], containers: readonly Rect[], width: number): PageLayout {
  const lines: BuiltLine[] = [];
  const blocks: LayoutBlock[] = [];
  const regions: Omit<LayoutRegion, 'column'>[] = [];
  for (const segment of segments) {
    const built = buildLines(segment.spans);
    const firstLine = lines.length;
    lines.push(...built);
    const regionBlocks: number[] = [];
    for (const group of splitBlocks(built)) {
      const indices = group.map((index) => firstLine + index);
      blocks.push({ lines: indices, bbox: unionAll(indices.map((index) => lines[index]?.bbox ?? [0, 0, 0, 0])) ?? [0, 0, 0, 0] });
      regionBlocks.push(blocks.length - 1);
    }
    const bbox = unionAll(built.map((line) => line.bbox));
    if (bbox) regions.push({ bbox, container: segment.container, blocks: regionBlocks });
  }
  const columns = columnStarts(regions.map((region) => region.bbox[0]), width);
  return {
    containers,
    lines,
    blocks,
    regions: regions.map((region) => ({ ...region, column: columns.findLastIndex((start) => region.bbox[0] >= start - COLUMN_TOLERANCE * width) })),
  };
}

/** Left edges of the page's columns, from the left edges of its regions. */
export function columnStarts(lefts: readonly number[], width: number): number[] {
  const starts: number[] = [];
  for (const left of [...lefts].sort((a, b) => a - b)) {
    const last = starts[starts.length - 1];
    if (last === undefined || left - last > COLUMN_TOLERANCE * width) starts.push(left);
  }
  return starts;
}
