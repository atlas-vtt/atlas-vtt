import type { PageContent, RawSpan } from '../../source/pdfTypes';
import type { Alphabet } from './alphabet';
import { glyphId } from './drawnGlyphs';
import { SPACE } from './glyphReadings';

/**
 * A page of letterless fonts with the letters the Book's alphabet has for its glyphs, as MuPDF hands a page that has them:
 * every glyph where it is drawn, one for several letters shared out among them. A glyph with no letter stays as it was,
 * and one the alphabet is not sure of is told (`unsure`).
 */

/** Points a space may reach out of the letter it is drawn under. */
const UNDER = 0.3;

export function letteredContent(content: PageContent, alphabet: Alphabet): PageContent {
  const gids = new Map(content.unmapped.map((glyph) => [`${glyph.span}:${glyph.index}`, glyph.gid]));
  const quads: number[] = [];
  const unsure = new Set<number>();
  const unmapped: PageContent['unmapped'][number][] = [];
  // The right edge of the last letter drawn: a space set back under a ligature is none.
  let edge = -Infinity;
  let baseline = NaN;
  const spans = content.spans.map((span, at): RawSpan => {
    const charStart = quads.length / 8;
    const font = content.fonts[span.font]?.name ?? '';
    if (span.origin[1] !== baseline) [edge, baseline] = [-Infinity, span.origin[1]];
    let text = '';
    for (let index = 0; index < span.text.length; index++) {
      const quad = [...content.quads.subarray((span.charStart + index) * 8, (span.charStart + index + 1) * 8)];
      const [x0 = 0, , x1 = 0] = quad;
      const gid = gids.get(`${at}:${index}`);
      const letter = gid === undefined ? undefined : alphabet.get(glyphId({ font, gid }));
      const said = letter?.text ?? span.text[index] ?? '';
      if (letter && said === SPACE && x1 <= edge + UNDER) continue;
      if (said !== SPACE) edge = x1;
      if (gid !== undefined && !letter) unmapped.push({ span: at, index: text.length, gid });
      const width = (x1 - x0) / Math.max(1, said.length);
      for (let unit = 0; unit < said.length; unit++) {
        if (letter && !letter.sure) unsure.add(quads.length / 8);
        const [left, right] = [x0 + unit * width, x0 + (unit + 1) * width];
        quads.push(...(said.length === 1 ? quad : [left, quad[1] ?? 0, right, quad[3] ?? 0, left, quad[5] ?? 0, right, quad[7] ?? 0]));
      }
      text += said;
    }
    return { ...span, text, charStart };
  });
  return { ...content, spans, quads: Float32Array.from(quads), unmapped, ...(unsure.size > 0 ? { unsure } : {}) };
}
