import type { BookLine, LineSpan } from '../../src/detect/detectTypes';
import { joinSpans } from '../../src/detect/bookPages';

/**
 * Hand-written book lines for the reading's unit tests. A run is `[text, face]` with faces named
 * like the book's styles; every text is invented.
 */

export interface Face {
  readonly name: string;
  readonly size: number;
  readonly color?: number;
  readonly bold?: boolean;
  readonly italic?: boolean;
}

export const FACES = {
  name: { name: 'Display-Bold', size: 14, color: 0x8c2220, bold: true },
  tier: { name: 'Slab-BoldItalic', size: 9, bold: true, italic: true },
  lede: { name: 'Sans-LightItalic', size: 8, italic: true },
  label: { name: 'Sans-Bold', size: 8, bold: true },
  body: { name: 'Sans-Light', size: 8 },
  entry: { name: 'Sans-BoldItalic', size: 8, bold: true, italic: true },
  head: { name: 'Sans-Bold', size: 10, bold: true },
  heading: { name: 'Display-Bold', size: 20, color: 0x8c2220, bold: true },
} satisfies Record<string, Face>;

export type Run = readonly [text: string, face: Face];

interface Cursor {
  page: number;
  y: number;
  column: number;
  spans: number;
}

export class LineBook {
  readonly lines: BookLine[] = [];
  private readonly cursor: Cursor = { page: 0, y: 40, column: 0, spans: 0 };

  page(page: number): this {
    this.cursor.page = page;
    this.cursor.y = 40;
    this.cursor.column = 0;
    return this;
  }

  column(column: number): this {
    this.cursor.column = column;
    this.cursor.y = 40;
    return this;
  }

  gap(points: number): this {
    this.cursor.y += points;
    return this;
  }

  line(...runs: readonly Run[]): this {
    const x0 = 50 + this.cursor.column * 260;
    let x = x0;
    const size = Math.max(...runs.map(([, face]) => face.size));
    const spans: LineSpan[] = runs.map(([text, face]) => {
      const width = text.length * face.size * 0.5;
      const id: LineSpan['id'] = `p${this.cursor.page}:s${this.cursor.spans++}`;
      const span: LineSpan = {
        id,
        raw: [id],
        text,
        bbox: [x, this.cursor.y, x + width, this.cursor.y + face.size],
        look: `${face.name}|${face.size}|${(face.color ?? 0).toString(16).padStart(6, '0')}`,
        face: face.name,
        size: face.size,
        color: face.color ?? 0,
        bold: face.bold ?? false,
        italic: face.italic ?? false,
        symbol: false,
      };
      x += width;
      return span;
    });
    const first = spans[0];
    this.lines.push({
      index: this.lines.length,
      id: `p${this.cursor.page}:l${this.lines.length}`,
      page: this.cursor.page,
      region: this.cursor.column,
      column: this.cursor.column,
      container: null,
      block: this.lines.length,
      bbox: [x0, this.cursor.y, x, this.cursor.y + size],
      regionBox: [x0, 40, x0 + 240, 760],
      text: joinSpans(spans),
      spans,
      look: first?.look ?? '',
      size,
      bullet: false,
      onArt: false,
      endHyphen: null,
    });
    this.cursor.y += size * 1.3;
    return this;
  }
}

/** An invented adversary in the style of a two-column bestiary: name, tier line, lede, stat lines (`more` after its motives), features. */
export function adversary(book: LineBook, name: string, tier: number, kind: string, stats: { difficulty: number; hp: number; stress: number; weapon: string }, features: readonly (readonly [string, string])[], more: readonly (readonly Run[])[] = []): void {
  book.line([name.toUpperCase(), FACES.name])
    .line([`Tier ${tier} ${kind}`, FACES.tier])
    .line([`A ${kind.toLowerCase()} made up for this test.`, FACES.lede])
    .line(['Motives & Tactics:', FACES.label], [' Lurk, pounce, vanish', FACES.body]);
  for (const runs of more) book.line(...runs);
  book.line(['Difficulty:', FACES.label], [` ${stats.difficulty} | `, FACES.body], ['Thresholds:', FACES.label], [' 5/9 | ', FACES.body], ['HP:', FACES.label], [` ${stats.hp} | `, FACES.body], ['Stress:', FACES.label], [` ${stats.stress}`, FACES.body])
    .line(['ATK:', FACES.label], [' +1 | ', FACES.body], [`${stats.weapon}:`, FACES.label], [' Melee | 1d8+1 phy', FACES.body])
    .line(['FEATURES', FACES.head]);
  for (const [feature, text] of features) book.line([`${feature}:`, FACES.entry], [` ${text}`, FACES.body]);
  book.gap(14);
}
