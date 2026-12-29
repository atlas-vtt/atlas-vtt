import { decideHyphen, hyphenKey, lineEndBreak } from '../normalise/hyphenRule';
import { isRepeating, keptInFlow, lineKey, linesApart, type LinePlace } from '../normalise/pageNoise';
import type { BuiltLine, LineSpan } from '../layout/lines';
import { layoutPage, type PageLayout } from '../layout/pageLayout';
import type { PageContent } from '../source/pdfTypes';
import type { BookContext, HyphenDecision, PageAnalysis, TextLine, TextSpan } from './analysisTypes';
import { normaliseSpans } from './normaliseSpans';

/**
 * One page through normalisation and layout, given what is known about the book. Pure: the worker
 * runs it per page, and the same input always gives the same regions.
 */

/** Spans the layout reads: not noise, not captions, not blank. */
function layoutOf(spans: readonly TextSpan[], content: PageContent): PageLayout {
  const live: LineSpan[] = spans.flatMap((span, index) => (span.noise || span.role || !span.text.trim()
    ? []
    : [{ index, bbox: span.bbox, baseline: span.baseline, size: span.size, text: span.text }]));
  return layoutPage(live, content.vectors.map((shape) => shape.bbox), content.width, content.height);
}

export function placeOf(line: BuiltLine, apart: boolean, spans: readonly TextSpan[], width: number, height: number): LinePlace {
  const [x0, y0, x1, y1] = line.bbox;
  const style = spans[line.spans[0] ?? -1]?.style ?? '';
  return { key: lineKey(line.text), style, apart, x0: x0 / Math.max(1, width), x1: x1 / Math.max(1, width), y: (y0 + y1) / 2 / Math.max(1, height) };
}

/** Every line of the layout as compared across pages. */
export function placesOf(layout: PageLayout, spans: readonly TextSpan[], width: number, height: number): LinePlace[] {
  const apart = linesApart(layout.lines, height);
  return layout.lines.map((line, index) => placeOf(line, apart[index] ?? false, spans, width, height));
}

/** Normalised spans and layout before book-level noise is known (the first pass, `summarise.ts`). */
export function firstPass(content: PageContent, context: BookContext): { spans: TextSpan[]; layout: PageLayout } {
  const spans = normaliseSpans(content, context);
  return { spans, layout: layoutOf(spans, content) };
}

export function analysePage(content: PageContent, context: BookContext): PageAnalysis {
  let { spans, layout } = firstPass(content, context);
  const repeated = new Set<number>();
  const places = placesOf(layout, spans, content.width, content.height);
  const repeating = places.map((place) => isRepeating(place, context.repeating));
  const kept = keptInFlow(layout.lines, repeating, content.height);
  layout.lines.forEach((line, index) => {
    if (repeating[index] && !kept[index]) for (const span of line.spans) repeated.add(span);
  });
  if (repeated.size) {
    spans = spans.map((span, index) => (repeated.has(index) ? { ...span, noise: 'repeating' } : span));
    layout = layoutOf(spans, content);
  }
  const hyphens = lineHyphens(layout, context);
  return {
    page: content.index,
    width: content.width,
    height: content.height,
    spans,
    lines: layout.lines.map((line, index): TextLine => ({
      id: `p${content.index}:l${index}`,
      spans: line.spans,
      bbox: line.bbox,
      baseline: line.baseline,
      text: line.text,
      endHyphen: hyphens.get(index) ?? null,
    })),
    blocks: layout.blocks.map((block, index) => ({ id: `p${content.index}:b${index}`, lines: block.lines, bbox: block.bbox })),
    regions: layout.regions.map((region, index) => ({ id: `p${content.index}:r${index}`, ...region })),
    containers: layout.containers,
  };
}

/** Hyphen decisions for lines that end in a broken word continued on the next line of their block. */
function lineHyphens(layout: PageLayout, context: BookContext): Map<number, HyphenDecision> {
  const decisions = new Map<number, HyphenDecision>();
  for (const block of layout.blocks) {
    for (let i = 0; i + 1 < block.lines.length; i++) {
      const index = block.lines[i] ?? 0;
      const broken = lineEndBreak(layout.lines[index]?.text ?? '', layout.lines[block.lines[i + 1] ?? 0]?.text ?? '');
      if (broken) decisions.set(index, context.hyphens[hyphenKey(broken.left, broken.right)] ?? decideHyphen(broken, new Map()));
    }
  }
  return decisions;
}
