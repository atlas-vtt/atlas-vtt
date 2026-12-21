import React, { useMemo } from 'react';
import type { ReaderPage } from '../../read/readerTypes';
import { layoutLine, type Measure, type TextSpan } from './textLayout';

/** The font the layer's text is set and measured in; it is never seen, only selected. */
const LAYER_FONT = 'sans-serif';

/** Texts whose widths are kept at once; the lines of a few books. */
const KEPT_WIDTHS = 20_000;
const widths = new Map<string, number>();
let context: CanvasRenderingContext2D | null | undefined;
/** Cached line runs per `ReaderPage`, so remounting the layer when the pointer returns skips re-measuring. */
const pageLayouts = new WeakMap<ReaderPage, readonly (readonly TextSpan[])[]>();

function measureContext(): CanvasRenderingContext2D | null {
  if (context !== undefined) return context;
  const ctx = createEl('canvas').getContext('2d');
  if (ctx) {
    ctx.font = `400 100px ${LAYER_FONT}`;
    if ('fontKerning' in ctx) ctx.fontKerning = 'none';
    if ('textRendering' in ctx) ctx.textRendering = 'geometricPrecision';
  }
  context = ctx;
  return ctx;
}

/** A text's width in the layer's font at 100 pixels, measured once per text under the exact text properties `.asi-reader-text` sets. */
const measure: Measure = (text) => {
  const known = widths.get(text);
  if (known !== undefined) return known;
  const ctx = measureContext();
  if (!ctx) return 0;
  const width = ctx.measureText(text).width;
  if (widths.size >= KEPT_WIDTHS) widths.clear();
  widths.set(text, width);
  return width;
};

function layoutOf(data: ReaderPage): readonly (readonly TextSpan[])[] {
  let cached = pageLayouts.get(data);
  if (!cached) {
    cached = data.lines.map((line) => layoutLine(line, measure));
    pageLayouts.set(data, cached);
  }
  return cached;
}

/**
 * The page's text over its picture, transparent and selectable: contiguous runs per line set where they are printed,
 * using `letter-spacing` instead of per-span transforms wherever possible to avoid layerization overhead, while native
 * selection and Ctrl/Cmd+C take the PDF's own text. Each span knows the index of its first character (`data-first`).
 */
export const TextLayer = React.memo(function TextLayer({ data, size }: { data: ReaderPage; size: { readonly width: number; readonly height: number } }): React.JSX.Element {
  const lines = useMemo(() => layoutOf(data), [data]);
  const share = (value: number, of: number): string => `${(value / Math.max(1, of)) * 100}%`;
  return (
    <div className="asi-reader-text">
      {lines.map((spans, index) => (
        <React.Fragment key={data.lines[index]?.first ?? index}>
          {spans.map((span) => (
            <span
              key={span.first}
              className="asi-reader-text__span"
              data-first={span.first}
              style={{
                left: share(span.x, size.width),
                top: share(span.y, size.height),
                fontSize: `${(span.size / Math.max(1, size.height)) * 100}cqh`,
                ...(span.letterSpacing !== null
                  ? { width: share(span.width, size.width), letterSpacing: `${span.letterSpacing}em` }
                  : { transform: `${span.angle ? `rotate(${span.angle}deg) ` : ''}scaleX(${span.scaleX})` }),
              }}
            >
              {span.text}
            </span>
          ))}
          <br />
        </React.Fragment>
      ))}
    </div>
  );
});
