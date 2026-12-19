import type { Rect } from '../geometry/rect';
import { artBoxes, CAPTION_DISTANCE, rectDistance, type FontNearArt } from '../normalise/captionFonts';
import { countSuspect, suspectKind, type SuspectGlyph, type SuspectInventory } from '../normalise/glyphRemap';
import { countWordForms, lineEndBreak, type HyphenBreak } from '../normalise/hyphenRule';
import type { LinePlace } from '../normalise/pageNoise';
import { styleTraits, type StyleTraits } from '../normalise/styleTable';
import type { PageContent } from '../source/pdfTypes';
import { EMPTY_CONTEXT } from './analysisTypes';
import { firstPass, placesOf } from './analysePage';

/**
 * What one page tells about the book, gathered in the first pass: where its lines are (for
 * repeating noise), its words and line-end breaks (for the hyphen rule), how its styles sit by
 * art (for captions), its style table rows and the glyphs it cannot map.
 */

export interface PageStyle extends StyleTraits {
  readonly key: string;
  readonly chars: number;
  readonly spans: number;
  readonly sample: string;
}

export interface PageSummary {
  readonly page: number;
  readonly places: readonly LinePlace[];
  readonly words: readonly (readonly [string, number])[];
  readonly breaks: readonly HyphenBreak[];
  readonly nearArt: readonly FontNearArt[];
  readonly styles: readonly PageStyle[];
  readonly suspects: readonly SuspectGlyph[];
}

export function summarisePage(content: PageContent): PageSummary {
  const { spans, layout } = firstPass(content, EMPTY_CONTEXT);
  const art = artBoxes(content.images.map((image) => image.bbox), layout.lines.map((line) => line.bbox), content.width, content.height);
  const inBox = new Set(layout.regions.flatMap((region) => (region.container === null ? [] : region.blocks.flatMap((block) => layout.blocks[block]?.lines.flatMap((line) => layout.lines[line]?.spans ?? []) ?? []))));
  const words = new Map<string, number>();
  for (const line of layout.lines) countWordForms(line.text, words);
  const breaks: HyphenBreak[] = [];
  for (const block of layout.blocks) {
    for (let i = 0; i + 1 < block.lines.length; i++) {
      const broken = lineEndBreak(layout.lines[block.lines[i] ?? 0]?.text ?? '', layout.lines[block.lines[i + 1] ?? 0]?.text ?? '');
      if (broken) breaks.push(broken);
    }
  }
  const styles = new Map<string, { traits: StyleTraits; chars: number; spans: number; sample: string }>();
  const families = new Map<string, { chars: number; spans: number; near: number }>();
  spans.forEach((span, index) => {
    if (span.noise) return;
    const raw = content.spans[index];
    const font = raw ? content.fonts[raw.font] : undefined;
    if (!font) return;
    const entry = styles.get(span.style) ?? { traits: styleTraits(font, span.size, span.color, span.text), chars: 0, spans: 0, sample: '' };
    entry.chars += span.text.length;
    entry.spans += 1;
    if (!entry.sample && span.text.trim().length >= 3) entry.sample = span.text.trim().slice(0, 60);
    styles.set(span.style, entry);
    const family = families.get(span.family) ?? { chars: 0, spans: 0, near: 0 };
    family.chars += span.text.length;
    family.spans += 1;
    if (!inBox.has(index) && art.some((box: Rect) => rectDistance(box, span.bbox) <= CAPTION_DISTANCE)) family.near += span.text.length;
    families.set(span.family, family);
  });
  return {
    page: content.index,
    places: placesOf(layout, spans, content.width, content.height),
    words: [...words.entries()],
    breaks,
    nearArt: [...families.entries()].map(([family, entry]) => ({ family, chars: entry.chars, spans: entry.spans, nearArt: entry.near, page: content.index })),
    styles: [...styles.entries()].map(([key, entry]) => ({ ...entry.traits, key, chars: entry.chars, spans: entry.spans, sample: entry.sample })),
    suspects: suspectsOf(content),
  };
}

function suspectsOf(content: PageContent): SuspectGlyph[] {
  const inventory: SuspectInventory = new Map();
  const gids = new Map(content.unmapped.map((glyph) => [`${glyph.span}:${glyph.index}`, glyph.gid]));
  content.spans.forEach((span, spanIndex) => {
    const font = content.fonts[span.font]?.name ?? '';
    for (let i = 0; i < span.text.length; i++) {
      const code = span.text.charCodeAt(i);
      const kind = suspectKind(code);
      if (!kind) continue;
      const gid = kind === 'unmapped' ? gids.get(`${spanIndex}:${i}`) : undefined;
      countSuspect(inventory, gid === undefined ? { font, space: 'unicode', code } : { font, space: 'gid', code: gid }, kind, content.index);
    }
  });
  return [...inventory.values()];
}
