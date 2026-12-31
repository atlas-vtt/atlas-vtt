/*
 * A small text-layer book in a chosen layout, for the book reader's tests: invented statblocks set
 * one after another down two columns, the name in one font and the body in another, both drawn with
 * Oxanium (SIL Open Font License, already in Atlas: src/app/assets/fonts) under the font names the
 * layout is set in. Where each statblock was drawn is handed back, so a test can hold its box to it.
 */
import fontkit from '@pdf-lib/fontkit';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, type PDFFont } from 'pdf-lib';
import { PAGE_HEIGHT, PAGE_WIDTH, PageWriter, type Colour } from './pageWriter';

const here = path.dirname(fileURLToPath(import.meta.url));
const OXANIUM = path.join(here, 'oxanium.ttf');

const COLUMNS = [54, 318] as const;
const COLUMN_WIDTH = 240;
const TOP = 60;
const BOTTOM = 740;
const GAP = 14;

export interface TextBookLayout {
  /** The font names the names, the bodies and the labels in them are set in. */
  readonly fonts: { readonly name: string; readonly body: string; readonly label?: string };
  readonly nameSize: number;
  readonly bodySize: number;
  readonly nameColour: Colour;
}

/** A line of a statblock: plain body text, or a label in the label font followed by body text, kept on one line. */
/** A line of body text, or one opening with a label; `then` goes on the line after the text, a label and its text. */
export type TextLine = string | { readonly label: string; readonly text: string; readonly then?: { readonly label: string; readonly text: string } };

export interface TextStatblock {
  readonly name: string;
  readonly lines: readonly TextLine[];
  /** Its lines from this one on stand at the top of the next column, or of the next page. */
  readonly breaksAt?: number;
}

/** Where a statblock was drawn: its page and the box around its lines, in page points from the top left. */
export interface DrawnStatblock {
  readonly name: string;
  readonly page: number;
  readonly box: readonly [number, number, number, number];
  /** Where it goes on, for one that breaks. */
  readonly rest?: Omit<DrawnStatblock, 'name' | 'rest'>;
}

function wrap(text: string, font: PDFFont, size: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > COLUMN_WIDTH) {
      out.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
}

export async function makeTextBook(layout: TextBookLayout, statblocks: readonly TextStatblock[]): Promise<{ bytes: Uint8Array; drawn: DrawnStatblock[] }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const outline = readFileSync(OXANIUM);
  const nameFont = await doc.embedFont(outline, { subset: false, customName: layout.fonts.name });
  const bodyFont = await doc.embedFont(outline, { subset: false, customName: layout.fonts.body });
  const labelFont = layout.fonts.label ? await doc.embedFont(outline, { subset: false, customName: layout.fonts.label }) : bodyFont;
  const drawn: DrawnStatblock[] = [];
  const leading = layout.bodySize * 1.3;
  let writer = new PageWriter(doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), 0);
  let column = 0;
  let top = TOP;
  const turn = (): void => {
    column += 1;
    top = TOP;
    if (column < COLUMNS.length) return;
    writer = new PageWriter(doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), writer.index + 1);
    column = 0;
  };
  for (const statblock of statblocks) {
    const body = statblock.lines.flatMap((line): TextLine[] => (typeof line === 'string' ? wrap(line, bodyFont, layout.bodySize) : [line]));
    const labelled = (label: string, text: string): number => labelFont.widthOfTextAtSize(`${label} `, layout.bodySize) + bodyFont.widthOfTextAtSize(text, layout.bodySize);
    const widthOf = (line: TextLine): number => (typeof line === 'string' ? bodyFont.widthOfTextAtSize(line, layout.bodySize) : labelled(line.label, line.text) + (line.then ? labelled(` ${line.then.label}`, line.then.text) : 0));
    const height = layout.nameSize * 1.4 + body.length * leading;
    if (top + height > BOTTOM) turn();
    let x = COLUMNS[column] ?? COLUMNS[0];
    let baseline = top + layout.nameSize;
    const upper = body.slice(0, statblock.breaksAt);
    const right = Math.max(writer.text(x, baseline, statblock.name, nameFont, layout.nameSize, layout.nameColour), ...upper.map((line) => x + widthOf(line)));
    baseline += layout.nameSize * 0.4;
    let box: DrawnStatblock['box'] | null = null;
    const { index: page } = writer;
    for (const [at, line] of body.entries()) {
      if (at === statblock.breaksAt) {
        box = [x, top, right, baseline + layout.bodySize * 0.3];
        turn();
        x = COLUMNS[column] ?? COLUMNS[0];
        baseline = top;
      }
      baseline += leading;
      if (typeof line === 'string') writer.text(x, baseline, line, bodyFont, layout.bodySize);
      else {
        const end = writer.text(writer.text(x, baseline, `${line.label} `, labelFont, layout.bodySize), baseline, line.text, bodyFont, layout.bodySize);
        if (line.then) writer.text(writer.text(end, baseline, ` ${line.then.label} `, labelFont, layout.bodySize), baseline, line.then.text, bodyFont, layout.bodySize);
      }
    }
    const last = { page: writer.index, box: [x, top, box ? Math.max(...body.slice(statblock.breaksAt).map((line) => x + widthOf(line))) : right, baseline + layout.bodySize * 0.3] } as const;
    drawn.push({ name: statblock.name, ...(box ? { page, box, rest: last } : last) });
    top = baseline + GAP;
  }
  return { bytes: await doc.save(), drawn };
}
