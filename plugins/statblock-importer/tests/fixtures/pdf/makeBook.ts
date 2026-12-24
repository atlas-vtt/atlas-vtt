/*
 * Synthetic test book for the statblock importer. All text is invented (bookContent.ts); the digit
 * shapes come from Oxanium (SIL Open Font License, already in Atlas: src/app/assets/fonts).
 * Expected results come from the data the book is drawn from, so tests can score exactly.
 */
import fontkit from '@pdf-lib/fontkit';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, type PDFFont, type PDFImage, type PDFRef } from 'pdf-lib';
import { CAPTIONS, CREATURES, FOOTER, HIDDEN, INTRODUCTION, LORE, PASTEBOARD, WATERMARK, type Creature, type Run } from './bookContent';
import { PAGE_WIDTH, PageWriter, type Colour } from './pageWriter';
import { discPicture } from './png';
import { addType3Font, loadOutlineFont } from './type3Font';

const here = path.dirname(fileURLToPath(import.meta.url));
const OXANIUM = path.join(here, 'oxanium.ttf');

export const COLUMNS = [54, 318] as const;
const COLUMN_WIDTH = 240;
const TOP = 70;
const BOTTOM = 740;
const LEADING = 12;
const SIZE = 9;
const BOX: Colour = { r: 0.93, g: 0.9, b: 0.82 };

/** One corpus book's trick: digit n at U+E540 + n, but 0 at U+E53F. */
export const PUA_CODEPOINTS: Readonly<Record<string, number>> = Object.fromEntries([...'0123456789'].map((digit) => [digit, digit === '0' ? 0xe53f : 0xe540 + Number(digit)]));

/** Codes of the font whose digits have no Unicode: outside ASCII, glyph names that mean nothing. */
export const UNMAPPED_BASE = 0x80;

export interface ExpectedStatblock {
  readonly key: string;
  readonly name: string;
  readonly page: number;
  readonly column: 0 | 1 | 'full';
  readonly boxed: boolean;
  readonly continues: { readonly page: number; readonly column: 0 | 1 } | null;
}

export interface ExpectedBook {
  readonly pageCount: number;
  readonly statblocks: readonly ExpectedStatblock[];
  /** Pages (0-based) with a full-page background, art with and without alpha, tiles, ornaments. */
  readonly images: { readonly background: readonly number[]; readonly withAlpha: number; readonly withoutAlpha: number; readonly tiledPage: number; readonly ornamentPages: readonly number[] };
  readonly captionFont: string;
  readonly offPage: { readonly page: number; readonly text: string };
  readonly invisible: { readonly page: number; readonly text: string };
}

interface Fonts {
  readonly caption: PDFFont;
  readonly bold: PDFFont;
  readonly regular: PDFFont;
  readonly italic: PDFFont;
  readonly numbers: PDFFont;
  readonly pua: PDFRef;
  readonly unmapped: PDFRef;
}

function drawRun(writer: PageWriter, fonts: Fonts, run: Run, x: number, baseline: number): number {
  if ('digits' in run) {
    writer.codes(x, baseline, fonts[run.font], SIZE, [...run.digits].map((digit) => (run.font === 'pua' ? 0x30 : UNMAPPED_BASE) + Number(digit)));
    return x + fonts.numbers.widthOfTextAtSize(run.digits, SIZE);
  }
  return writer.text(x, baseline, run.text, fonts[run.font], SIZE);
}

/** Draws a creature's lines `from`… into a column from `top`; returns where it stopped. */
function drawCreature(writer: PageWriter, fonts: Fonts, creature: Creature, x: number, top: number, from = -1): { readonly next: number; readonly bottom: number } {
  let baseline = top + LEADING;
  let index = from;
  for (; index < creature.lines.length; index++) {
    if (baseline > BOTTOM) break;
    if (index === -1) {
      writer.text(x, baseline + 2, creature.name, fonts.bold, 12);
      baseline += 16;
      continue;
    }
    let cursor = x;
    for (const run of creature.lines[index] ?? []) cursor = drawRun(writer, fonts, run, cursor, baseline);
    baseline += LEADING;
  }
  return { next: index, bottom: baseline - LEADING + 4 };
}

function creatureHeight(creature: Creature): number {
  return 16 + creature.lines.length * LEADING + 4;
}

function boxed(writer: PageWriter, fonts: Fonts, creature: Creature, x0: number, x1: number, top: number): number {
  const bottom = top + creatureHeight(creature) + 12;
  writer.box(x0 - 6, top, x1 + 6, bottom, BOX, { r: 0.5, g: 0.4, b: 0.3 });
  drawCreature(writer, fonts, creature, x0, top + 2);
  return bottom + 12;
}

function furniture(writer: PageWriter, fonts: Fonts, ornament: PDFImage | null): void {
  writer.text(54, 770, FOOTER, fonts.regular, 7);
  writer.text(520, 770, `Page ${writer.index + 1}`, fonts.regular, 7);
  writer.text(230, 782, WATERMARK, fonts.regular, 6, { r: 0.6, g: 0.6, b: 0.6 });
  if (ornament) writer.page.drawImage(ornament, { x: PAGE_WIDTH / 2 - 10, y: 792 - 60, width: 20, height: 20 });
}

export async function makeBook(): Promise<{ readonly bytes: Uint8Array; readonly expected: ExpectedBook }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const oxanium = readFileSync(OXANIUM);
  const outlines = loadOutlineFont(oxanium);
  const digits = [...'0123456789'];
  const fonts: Fonts = {
    caption: await doc.embedFont(StandardFonts.TimesRomanItalic),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    regular: await doc.embedFont(StandardFonts.Helvetica),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
    numbers: await doc.embedFont(oxanium, { subset: true }),
    pua: addType3Font(doc, outlines, digits.map((digit) => ({ code: 0x30 + Number(digit), name: `uni${(PUA_CODEPOINTS[digit] ?? 0).toString(16).toUpperCase()}`, shapeOf: digit }))),
    unmapped: addType3Font(doc, outlines, digits.map((digit) => ({ code: UNMAPPED_BASE + Number(digit), name: `cell${String.fromCharCode(97 + Number(digit))}`, shapeOf: digit }))),
  };
  const parchment = await doc.embedPng(discPicture(64, [225, 205, 160], false));
  const art = await doc.embedPng(discPicture(96, [120, 60, 40], true));
  const flatArt = await doc.embedPng(discPicture(96, [60, 90, 120], false));
  const ornament = await doc.embedPng(discPicture(16, [90, 30, 30], true));
  const tileLeft = await doc.embedPng(discPicture(48, [40, 110, 60], false));
  const tileRight = await doc.embedPng(discPicture(48, [40, 60, 110], false));
  const page = (index: number): PageWriter => new PageWriter(doc.addPage([PAGE_WIDTH, 792]), index);
  const statblocks: ExpectedStatblock[] = [];
  const add = (key: string, pageIndex: number, column: 0 | 1 | 'full', box: boolean, continues: ExpectedStatblock['continues'] = null): void => {
    statblocks.push({ key, name: CREATURES[key]?.name ?? key, page: pageIndex, column, boxed: box, continues });
  };
  const creature = (key: string): Creature => CREATURES[key] ?? { name: key, lines: [] };

  const p1 = page(0);
  p1.page.drawImage(parchment, { x: 0, y: 0, width: PAGE_WIDTH, height: 792 });
  p1.text(54, 90, 'INVENTED BESTIARY', fonts.bold, 24);
  INTRODUCTION.forEach((line, index) => p1.text(COLUMNS[0], 130 + index * LEADING, line, fonts.regular, SIZE));
  LORE.forEach((line, index) => p1.text(COLUMNS[1], 130 + index * LEADING, line, fonts.regular, SIZE));
  furniture(p1, fonts, null);

  const p2 = page(1);
  p2.page.drawImage(art, { x: COLUMNS[0], y: 792 - 190, width: 120, height: 120 });
  p2.text(COLUMNS[0] + 126, 186, CAPTIONS[0], fonts.caption, 7);
  let top = drawCreature(p2, fonts, creature('mireLurker'), COLUMNS[0], 200).bottom + 14;
  add('mireLurker', 1, 0, false);
  top = boxed(p2, fonts, creature('glassWyrmling'), COLUMNS[0], COLUMNS[0] + COLUMN_WIDTH, top + 6);
  add('glassWyrmling', 1, 0, true);
  const eel = drawCreature(p2, fonts, creature('lanternEel'), COLUMNS[0], 680);
  const eelRest = drawCreature(p2, fonts, creature('lanternEel'), COLUMNS[1], TOP, eel.next);
  add('lanternEel', 1, 0, false, { page: 1, column: 1 });
  drawCreature(p2, fonts, creature('thornbackBoar'), COLUMNS[1], eelRest.bottom + 18);
  add('thornbackBoar', 1, 1, false);
  // A pasteboard: the MediaBox reaches past the CropBox, and a copy of a name sits outside it.
  p2.page.setMediaBox(-300, 0, PAGE_WIDTH + 300, 792);
  p2.page.setCropBox(0, 0, PAGE_WIDTH, 792);
  p2.text(-70, 300, PASTEBOARD, fonts.bold, 9);
  furniture(p2, fonts, ornament);

  const p3 = page(2);
  p3.page.drawImage(tileLeft, { x: COLUMNS[1], y: 792 - 190, width: 120, height: 120 });
  p3.page.drawImage(tileRight, { x: COLUMNS[1] + 120, y: 792 - 190, width: 120, height: 120 });
  p3.text(COLUMNS[1], 200, CAPTIONS[1], fonts.caption, 7);
  top = drawCreature(p3, fonts, creature('bogWisp'), COLUMNS[0], TOP).bottom + 18;
  add('bogWisp', 2, 0, false);
  drawCreature(p3, fonts, creature('stoneToad'), COLUMNS[0], top);
  add('stoneToad', 2, 0, false);
  const hare = drawCreature(p3, fonts, creature('cinderHare'), COLUMNS[1], 670);
  add('cinderHare', 2, 1, false, { page: 3, column: 0 });
  p3.invisible(COLUMNS[0], 500, HIDDEN, fonts.regular, SIZE);
  furniture(p3, fonts, ornament);

  const p4 = page(3);
  const hareRest = drawCreature(p4, fonts, creature('cinderHare'), COLUMNS[0], TOP, hare.next);
  drawCreature(p4, fonts, creature('reedStrider'), COLUMNS[1], TOP);
  add('reedStrider', 3, 1, false);
  boxed(p4, fonts, creature('ashMothSwarm'), COLUMNS[0], COLUMNS[1] + COLUMN_WIDTH, Math.max(hareRest.bottom, 200) + 30);
  add('ashMothSwarm', 3, 'full', true);
  furniture(p4, fonts, ornament);

  const p5 = page(4);
  p5.page.drawImage(flatArt, { x: COLUMNS[1], y: 792 - 190, width: 120, height: 120 });
  p5.text(COLUMNS[1], 200, CAPTIONS[2], fonts.caption, 7);
  top = drawCreature(p5, fonts, creature('saltGolem'), COLUMNS[0], TOP).bottom + 18;
  add('saltGolem', 4, 0, false);
  drawCreature(p5, fonts, creature('copperBeetle'), COLUMNS[0], top);
  add('copperBeetle', 4, 0, false);
  furniture(p5, fonts, ornament);

  const p6 = page(5);
  drawCreature(p6, fonts, creature('moonHeron'), COLUMNS[0], TOP);
  add('moonHeron', 5, 0, false);
  furniture(p6, fonts, null);

  const bytes = await doc.save({ useObjectStreams: false });
  return {
    bytes,
    expected: {
      pageCount: 6,
      statblocks,
      images: { background: [0], withAlpha: 1, withoutAlpha: 4, tiledPage: 2, ornamentPages: [1, 2, 3, 4] },
      captionFont: 'Times-Italic',
      offPage: { page: 1, text: PASTEBOARD },
      invisible: { page: 2, text: HIDDEN },
    },
  };
}
