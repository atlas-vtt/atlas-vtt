import type { ColorSpace, Font, Matrix, PDFPage, Page, StrokeState, Text } from 'mupdf';
import type { Mupdf } from './mupdfLoader';
import type { TextWalkResult } from './mupdfText';
import type { RawSpan, UnmappedGlyph } from './pdfTypes';

/**
 * Runs a page through a MuPDF device to see what structured text does not say: which glyphs are
 * drawn invisibly (render mode 3) and which glyph id a glyph has. Text used only as a clip is not
 * counted as invisible: books use it to show art through lettering. Only the
 * callbacks this needs are given, since MuPDF builds wrappers just for the ones present. Every
 * wrapper the device hands over is kept by MuPDF for us and destroyed here; shades are not kept,
 * so this device never asks for them.
 */

export interface DrawnGlyph {
  readonly x: number;
  readonly y: number;
  readonly font: string;
  readonly gid: number;
  readonly unicode: number;
}

export interface GlyphWalk {
  /** Origins (page space, rounded to 0.1 pt) of glyphs drawn invisibly. */
  readonly invisible: ReadonlySet<string>;
  /** Visible glyphs, when asked for. */
  readonly drawn: readonly DrawnGlyph[];
}

export function originKey(x: number, y: number): string {
  return `${Math.round(x * 10)},${Math.round(y * 10)}`;
}

export interface GlyphWalkOptions {
  /** Report every visible glyph (with its font and glyph id), not only the invisible ones. */
  readonly visible: boolean;
}

export function walkGlyphs(mupdf: Mupdf, page: Page | PDFPage, options: GlyphWalkOptions): GlyphWalk {
  const invisible = new Set<string>();
  const drawn: DrawnGlyph[] = [];

  const read = (text: Text, ctm: Matrix, hidden: boolean): void => {
    try {
      text.walk({
        showGlyph(font: Font, trm: Matrix, gid: number, unicode: number): void {
          const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4];
          const y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
          if (hidden) {
            invisible.add(originKey(x, y));
            return;
          }
          drawn.push({ x, y, font: font.getName(), gid, unicode });
        },
      });
    } finally {
      text.destroy();
    }
  };

  const visibleText = (text: Text, ctm: Matrix, colorspace: ColorSpace, stroke?: StrokeState): void => {
    colorspace.destroy();
    stroke?.destroy();
    if (options.visible) read(text, ctm, false);
    else text.destroy();
  };

  const device = new mupdf.Device({
    ignoreText: (text: Text, ctm: Matrix): void => read(text, ctm, true),
    ...(options.visible ? {
      fillText: (text: Text, ctm: Matrix, colorspace: ColorSpace): void => visibleText(text, ctm, colorspace),
      strokeText: (text: Text, stroke: StrokeState, ctm: Matrix, colorspace: ColorSpace): void => visibleText(text, ctm, colorspace, stroke),
    } : {}),
  });
  try {
    page.runPageContents(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  return { invisible, drawn };
}

const UNKNOWN = '\uFFFD';

export function markInvisible(text: TextWalkResult, invisible: ReadonlySet<string>): RawSpan[] {
  if (invisible.size === 0) return [...text.spans];
  return text.spans.map((span) => {
    let hidden = 0;
    for (let i = 0; i < span.text.length; i++) {
      const at = (span.charStart + i) * 2;
      if (invisible.has(originKey(text.origins[at] ?? 0, text.origins[at + 1] ?? 0))) hidden++;
    }
    return hidden * 2 > span.text.length ? { ...span, invisible: true } : span;
  });
}

export function unmappedGlyphs(text: TextWalkResult, drawn: readonly DrawnGlyph[]): UnmappedGlyph[] {
  const byOrigin = new Map<string, DrawnGlyph>();
  for (const glyph of drawn) byOrigin.set(originKey(glyph.x, glyph.y), glyph);
  const result: UnmappedGlyph[] = [];
  text.spans.forEach((span, spanIndex) => {
    for (let i = 0; i < span.text.length; i++) {
      if (span.text[i] !== UNKNOWN) continue;
      const at = (span.charStart + i) * 2;
      const glyph = nearGlyph(byOrigin, text.origins[at] ?? 0, text.origins[at + 1] ?? 0);
      if (glyph) result.push({ span: spanIndex, index: i, gid: glyph.gid });
    }
  });
  return result;
}

/** Text read by the glyphs' numbers in place of letters, with every glyph the file says no letter for marked as such again. */
export function withoutNumbers(text: TextWalkResult, drawn: readonly DrawnGlyph[]): TextWalkResult {
  const nameless = new Map(drawn.filter((glyph) => glyph.unicode === UNKNOWN.charCodeAt(0)).map((glyph) => [originKey(glyph.x, glyph.y), glyph]));
  return { ...text, spans: text.spans.map((span) => ({ ...span, text: Array.from({ length: span.text.length }, (_, index) => {
    const at = (span.charStart + index) * 2;
    return nearGlyph(nameless, text.origins[at] ?? 0, text.origins[at + 1] ?? 0) ? UNKNOWN : span.text[index];
  }).join('') })) };
}

function nearGlyph(byOrigin: ReadonlyMap<string, DrawnGlyph>, x: number, y: number): DrawnGlyph | undefined {
  for (const dx of [0, -0.1, 0.1]) {
    for (const dy of [0, -0.1, 0.1]) {
      const glyph = byOrigin.get(originKey(x + dx, y + dy));
      if (glyph) return glyph;
    }
  }
  return undefined;
}
