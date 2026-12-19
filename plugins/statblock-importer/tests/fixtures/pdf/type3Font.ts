import { create as createFont, type Font } from '@pdf-lib/fontkit';
import { PDFName, PDFNumber, type PDFDocument, type PDFRef } from 'pdf-lib';

/**
 * Type 3 fonts drawn from another font's outlines, for the glyph tests: the digits of the font
 * the book's text uses, but under codes whose meaning the file hides. Named `uniE540`… a glyph
 * reads as that private-use code point (the trick of one corpus book); named `g0`… it has no Unicode at all.
 * Neither font has a ToUnicode map.
 */

export interface Type3Glyph {
  /** The character code the content stream shows. */
  readonly code: number;
  readonly name: string;
  /** The character of the outline font whose shape the glyph has. */
  readonly shapeOf: string;
}

/** Turns fontkit's SVG path (absolute M, L, Q, C, Z) into PDF path operators, quadratics as cubics. */
export function svgPathToPdf(svg: string): string {
  const tokens = svg.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  const ops: string[] = [];
  let x = 0;
  let y = 0;
  let i = 0;
  const num = (): number => Number(tokens[i++]);
  while (i < tokens.length) {
    const command = tokens[i++];
    if (command === 'M' || command === 'L') {
      x = num();
      y = num();
      ops.push(`${x} ${y} ${command === 'M' ? 'm' : 'l'}`);
    } else if (command === 'Q') {
      const cx = num();
      const cy = num();
      const ex = num();
      const ey = num();
      ops.push(`${x + (2 / 3) * (cx - x)} ${y + (2 / 3) * (cy - y)} ${ex + (2 / 3) * (cx - ex)} ${ey + (2 / 3) * (cy - ey)} ${ex} ${ey} c`);
      x = ex;
      y = ey;
    } else if (command === 'C') {
      const values = [num(), num(), num(), num(), num(), num()];
      x = values[4] ?? x;
      y = values[5] ?? y;
      ops.push(`${values.join(' ')} c`);
    } else if (command === 'Z') {
      ops.push('h');
    }
  }
  return ops.join('\n');
}

export function loadOutlineFont(bytes: Uint8Array): Font {
  return createFont(bytes);
}

export function addType3Font(doc: PDFDocument, outlines: Font, glyphs: readonly Type3Glyph[]): PDFRef {
  const scale = 1000 / outlines.unitsPerEm;
  const procs = doc.context.obj({});
  const codes = glyphs.map((glyph) => glyph.code);
  const first = Math.min(...codes);
  const last = Math.max(...codes);
  const widths = Array.from({ length: last - first + 1 }, () => 0);
  for (const glyph of glyphs) {
    const shape = outlines.glyphForCodePoint(glyph.shapeOf.charCodeAt(0));
    const box = shape.bbox;
    const width = Math.round(shape.advanceWidth * scale);
    widths[glyph.code - first] = width;
    const header = `${width} 0 ${Math.floor(box.minX * scale)} ${Math.floor(box.minY * scale)} ${Math.ceil(box.maxX * scale)} ${Math.ceil(box.maxY * scale)} d1`;
    const scaled = `${scale} 0 0 ${scale} 0 0 cm`;
    const stream = doc.context.stream(`${header}\n${scaled}\n${svgPathToPdf(shape.path.toSVG())}\nf`);
    procs.set(PDFName.of(glyph.name), doc.context.register(stream));
  }
  const differences = doc.context.obj([]);
  for (const glyph of [...glyphs].sort((a, b) => a.code - b.code)) {
    differences.push(PDFNumber.of(glyph.code));
    differences.push(PDFName.of(glyph.name));
  }
  const font = doc.context.obj({
    Type: 'Font',
    Subtype: 'Type3',
    FontBBox: [-100, -300, 1100, 1000],
    FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    CharProcs: procs,
    Encoding: doc.context.obj({ Type: 'Encoding', Differences: differences }),
    FirstChar: first,
    LastChar: last,
    Widths: widths,
    Resources: doc.context.obj({}),
  });
  return doc.context.register(font);
}
