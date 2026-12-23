/*
 * Synthetic book for the art engine: every way the corpus places (or does not place) creature art,
 * on its own page. All names and text are invented; the pictures are generated discs. Expected
 * pairings come from what is drawn, so tests score exactly.
 */
import { PDFDocument, StandardFonts, type PDFFont, type PDFImage } from 'pdf-lib';
import { PAGE_HEIGHT, PAGE_WIDTH, PageWriter } from './pageWriter';
import { discPicture } from './png';

type Box = readonly [number, number, number, number];

export interface ExpectedArtRecord {
  readonly name: string;
  readonly page: number;
  readonly frame: Box;
  readonly group: string | null;
  /** The art's page and box, or `null` for a statblock without art. */
  readonly art: { readonly page: number; readonly bbox: Box } | null;
  readonly case: string;
}

export interface ExpectedArtBook {
  readonly pageCount: number;
  readonly records: readonly ExpectedArtRecord[];
  /** Decorative pictures by page and box, with the reason the engine must give. */
  readonly decorative: readonly { readonly page: number; readonly bbox: Box; readonly reason: string }[];
}

const SIZE = 9;
const LEADING = 12;
const COLUMNS = [54, 318] as const;
const WIDTH = 240;
const LORE = 'The reeds grow tall along the causeway and hide the slow water beneath them.';

interface Kit {
  readonly doc: PDFDocument;
  readonly bold: PDFFont;
  readonly regular: PDFFont;
  readonly caption: PDFFont;
  readonly ornament: PDFImage;
  readonly records: ExpectedArtRecord[];
  readonly decorative: { page: number; bbox: Box; reason: string }[];
  hue: number;
}

async function art(kit: Kit, size = 96, transparent = true): Promise<PDFImage> {
  kit.hue += 37;
  const colour: [number, number, number] = [(kit.hue * 3) % 200 + 30, (kit.hue * 7) % 200 + 30, (kit.hue * 11) % 200 + 30];
  return kit.doc.embedPng(discPicture(size, colour, transparent));
}

function draw(writer: PageWriter, image: PDFImage, x: number, top: number, width: number, height: number): Box {
  writer.page.drawImage(image, { x, y: PAGE_HEIGHT - top - height, width, height });
  return [x, top, x + width, top + height];
}

/** A statblock: name, then four lines. Returns its frame. */
function statblock(kit: Kit, writer: PageWriter, name: string, x: number, top: number): Box {
  writer.text(x, top + 12, name, kit.bold, 12);
  const lines = ['Armor 12 · Hit Points 18 · Speed 30', 'Bite. A quick snap at the ankles.', 'Hide. It sinks into the mud.', 'Lure. A soft light in the reeds.'];
  lines.forEach((line, index) => writer.text(x, top + 28 + index * LEADING, line, kit.regular, SIZE));
  return [x - 2, top, x + WIDTH, top + 28 + lines.length * LEADING];
}

function record(kit: Kit, entry: Omit<ExpectedArtRecord, 'group'> & { readonly group?: string }): void {
  kit.records.push({ group: null, ...entry });
}

function furniture(kit: Kit, writer: PageWriter): void {
  writer.text(54, 770, 'Invented Art Book', kit.regular, 7);
  writer.page.drawImage(kit.ornament, { x: PAGE_WIDTH / 2 - 8, y: 14, width: 16, height: 16 });
  kit.decorative.push({ page: writer.index, bbox: [PAGE_WIDTH / 2 - 8, PAGE_HEIGHT - 30, PAGE_WIDTH / 2 + 8, PAGE_HEIGHT - 14], reason: 'repeated' });
}

/** Pages 0–3: background, art inside frames, art above with captions. */
async function firstPages(kit: Kit, page: (index: number) => PageWriter): Promise<void> {
  const p0 = page(0);
  const parchment = await kit.doc.embedPng(discPicture(64, [225, 205, 160], false));
  p0.page.drawImage(parchment, { x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT });
  kit.decorative.push({ page: 0, bbox: [0, 0, PAGE_WIDTH, PAGE_HEIGHT], reason: 'page-background' });
  for (let line = 0; line < 60; line++) p0.text(54, 60 + line * 11, `${LORE} ${LORE}`.slice(0, 110), kit.regular, 10);

  const p1 = page(1);
  for (const [column, name] of [[0, 'MIRE LURKER'], [1, 'GLASS WYRMLING']] as const) {
    const x = COLUMNS[column];
    p1.box(x - 8, 80, x + WIDTH + 4, 330, { r: 0.93, g: 0.9, b: 0.82 }, { r: 0.5, g: 0.4, b: 0.3 });
    statblock(kit, p1, name, x, 86);
    const bbox = draw(p1, await art(kit), x + 60, 170, 120, 120);
    record(kit, { name, page: 1, frame: [x - 8, 80, x + WIDTH + 4, 330], art: { page: 1, bbox }, case: 'inside-frame' });
  }
  furniture(kit, p1);

  for (const index of [2, 3]) await captionedAbove(kit, page(index), index === 2 ? ['BOG WISP', 'STONE TOAD'] : ['CINDER HARE', 'REED STRIDER']);
}

/** Two statblocks, each with its art above it and a caption naming it. */
async function captionedAbove(kit: Kit, writer: PageWriter, names: readonly string[]): Promise<void> {
  const index = writer.index;
  for (const [column, name] of names.entries()) {
    const x = COLUMNS[column === 0 ? 0 : 1];
    const bbox = draw(writer, await art(kit), x + 40, 80, 140, 140);
    writer.text(x + 40, 232, name.charAt(0) + name.slice(1).toLowerCase(), kit.caption, 7);
    const frame = statblock(kit, writer, name, x, 250);
    record(kit, { name, page: index, frame, art: { page: index, bbox }, case: 'above-captioned' });
  }
  furniture(kit, writer);
}

/** Pages 4–7: art beside, above without caption, a facing-page illustration, group art. */
async function middlePages(kit: Kit, page: (index: number) => PageWriter): Promise<void> {
  const p4 = page(4);
  let frame = statblock(kit, p4, 'SALT GOLEM', COLUMNS[0], 80);
  let bbox = draw(p4, await art(kit), COLUMNS[1] + 20, 80, 130, 130);
  p4.text(COLUMNS[1] + 20, 222, 'Salt golem', kit.caption, 7);
  record(kit, { name: 'SALT GOLEM', page: 4, frame, art: { page: 4, bbox }, case: 'beside-captioned' });
  bbox = draw(p4, await art(kit), COLUMNS[0] + 40, 300, 130, 130);
  frame = statblock(kit, p4, 'COPPER BEETLE', COLUMNS[0], 450);
  record(kit, { name: 'COPPER BEETLE', page: 4, frame, art: { page: 4, bbox }, case: 'above' });
  furniture(kit, p4);

  const p5 = page(5);
  frame = statblock(kit, p5, 'MOON HERON', COLUMNS[0], 80);
  for (let line = 0; line < 20; line++) p5.text(COLUMNS[1], 92 + line * LEADING, 'Herons gather where the moon lies on the water.', kit.regular, SIZE);
  const p6 = page(6);
  bbox = draw(p6, await art(kit, 128, false), 0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  record(kit, { name: 'MOON HERON', page: 5, frame, art: { page: 6, bbox }, case: 'facing-page' });
  furniture(kit, p5);

  const p7 = page(7);
  p7.text(COLUMNS[0], 92, 'BOG GOBLINS', kit.bold, 18);
  bbox = draw(p7, await art(kit), COLUMNS[0] + 40, 104, 160, 120);
  p7.text(COLUMNS[0] + 40, 236, 'Bog goblins', kit.caption, 7);
  const tops = [[COLUMNS[0], 260], [COLUMNS[1], 80], [COLUMNS[1], 260]] as const;
  for (const [at, name] of ['BOG GOBLIN SCOUT', 'BOG GOBLIN SHAMAN', 'BOG GOBLIN BRUTE'].entries()) {
    const [x, top] = tops[at] ?? tops[0];
    frame = statblock(kit, p7, name, x, top);
    record(kit, { name, page: 7, frame, group: 'Bog Goblins', art: { page: 7, bbox }, case: 'group' });
  }
  furniture(kit, p7);
}

/** Pages 8–10: no art (with a strip and a texture), tiles, art hidden under a text panel. */
async function lastPages(kit: Kit, page: (index: number) => PageWriter): Promise<void> {
  const p8 = page(8);
  const strip = draw(p8, await art(kit, 64, false), 100, 60, 400, 12);
  kit.decorative.push({ page: 8, bbox: strip, reason: 'strip' });
  record(kit, { name: 'ASH MOTH', page: 8, frame: statblock(kit, p8, 'ASH MOTH', COLUMNS[0], 90), art: null, case: 'none' });
  const texture = draw(p8, await art(kit, 64, false), COLUMNS[1], 300, 200, 100);
  for (let line = 0; line < 9; line++) p8.text(COLUMNS[1], 300 + 10 + line * 11, 'Moths settle on warm ash and leave grey prints.', kit.regular, 10);
  kit.decorative.push({ page: 8, bbox: texture, reason: 'behind-text' });
  record(kit, { name: 'GREY LARK', page: 8, frame: statblock(kit, p8, 'GREY LARK', COLUMNS[0], 300), art: null, case: 'none' });
  furniture(kit, p8);

  const p9 = page(9);
  const left = draw(p9, await art(kit, 64, false), COLUMNS[0] + 20, 80, 110, 140);
  const right = draw(p9, await art(kit, 64, false), COLUMNS[0] + 130, 80, 110, 140);
  p9.text(COLUMNS[0] + 20, 232, 'Thornback boar', kit.caption, 7);
  record(kit, { name: 'THORNBACK BOAR', page: 9, frame: statblock(kit, p9, 'THORNBACK BOAR', COLUMNS[0], 250), art: { page: 9, bbox: [left[0], left[1], right[2], right[3]] }, case: 'tiles' });
  furniture(kit, p9);

  const p10 = page(10);
  const hidden = draw(p10, await art(kit, 96, false), COLUMNS[0] + 60, 120, 100, 100);
  p10.box(COLUMNS[0] - 10, 90, COLUMNS[0] + WIDTH + 10, 330, { r: 1, g: 1, b: 1 });
  kit.decorative.push({ page: 10, bbox: hidden, reason: 'hidden' });
  record(kit, { name: 'LANTERN EEL', page: 10, frame: statblock(kit, p10, 'LANTERN EEL', COLUMNS[0], 100), art: null, case: 'hidden-under-panel' });
  furniture(kit, p10);
}

export async function makeArtBook(): Promise<{ readonly bytes: Uint8Array; readonly expected: ExpectedArtBook }> {
  const doc = await PDFDocument.create();
  const kit: Kit = {
    doc,
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    regular: await doc.embedFont(StandardFonts.Helvetica),
    caption: await doc.embedFont(StandardFonts.TimesRomanItalic),
    ornament: await doc.embedPng(discPicture(16, [90, 30, 30], true)),
    records: [],
    decorative: [],
    hue: 0,
  };
  const page = (index: number): PageWriter => new PageWriter(doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), index);
  await firstPages(kit, page);
  await middlePages(kit, page);
  await lastPages(kit, page);
  await captionedAbove(kit, page(11), ['SILT CRAB', 'FEN OWL']);
  const bytes = await doc.save({ useObjectStreams: false });
  return { bytes, expected: { pageCount: 12, records: kit.records, decorative: kit.decorative } };
}
