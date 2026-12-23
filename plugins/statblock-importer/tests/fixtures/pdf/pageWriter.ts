import {
  beginText, endText, moveText, PDFHexString, popGraphicsState, pushGraphicsState, rgb, setFillingRgbColor, setFontAndSize,
  setTextRenderingMode, showText, TextRenderingMode, type PDFFont, type PDFPage, type PDFRef,
} from 'pdf-lib';

/** Draws on a fixture page with a top-left origin, as the pipeline reads pages. */

export const PAGE_WIDTH = 612;
export const PAGE_HEIGHT = 792;

export interface Colour {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export const INK: Colour = { r: 0.12, g: 0.12, b: 0.12 };

export class PageWriter {
  private fontKeys = 0;

  constructor(readonly page: PDFPage, readonly index: number) {}

  /** Text with its baseline `baseline` points below the top of the page. */
  text(x: number, baseline: number, text: string, font: PDFFont, size: number, colour: Colour = INK): number {
    this.page.drawText(text, { x, y: PAGE_HEIGHT - baseline, font, size, color: rgb(colour.r, colour.g, colour.b) });
    return x + font.widthOfTextAtSize(text, size);
  }

  /** Raw character codes in a font the document added by hand (a Type 3 font). */
  codes(x: number, baseline: number, fontRef: PDFRef, size: number, codes: readonly number[]): void {
    const key = this.page.node.newFontDictionary(`T3F${this.fontKeys++}`, fontRef);
    const hex = codes.map((code) => code.toString(16).padStart(2, '0')).join('');
    this.page.pushOperators(
      pushGraphicsState(), setFillingRgbColor(INK.r, INK.g, INK.b), beginText(), setFontAndSize(key, size),
      moveText(x, PAGE_HEIGHT - baseline), showText(PDFHexString.of(hex)), endText(), popGraphicsState(),
    );
  }

  /** Text drawn in render mode 3: in the file, never on the page. */
  invisible(x: number, baseline: number, text: string, font: PDFFont, size: number): void {
    const key = this.page.node.newFontDictionary(`Inv${this.fontKeys++}`, font.ref);
    this.page.pushOperators(
      pushGraphicsState(), beginText(), setFontAndSize(key, size), setTextRenderingMode(TextRenderingMode.Invisible),
      moveText(x, PAGE_HEIGHT - baseline), showText(font.encodeText(text)), endText(), popGraphicsState(),
    );
  }

  /** A filled box from `top` to `bottom` (points below the top of the page). */
  box(x0: number, top: number, x1: number, bottom: number, fill: Colour, border?: Colour): void {
    this.page.drawRectangle({
      x: x0, y: PAGE_HEIGHT - bottom, width: x1 - x0, height: bottom - top, color: rgb(fill.r, fill.g, fill.b),
      ...(border ? { borderColor: rgb(border.r, border.g, border.b), borderWidth: 1 } : {}),
    });
  }
}
