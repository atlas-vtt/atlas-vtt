import fontkit from '@pdf-lib/fontkit';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import type { FieldValue } from '../../../src/atlasModel/statblocks/model/templateTypes';
import type { Rect } from '../../../src/geometry/rect';
import { BUILT_IN_PROFILES } from '../../../src/profiles/builtIn';
import type { ProfileVariant, ReadingProfile } from '../../../src/profiles/profileTypes';
import { PAGE_HEIGHT, PAGE_WIDTH, PageWriter, type Colour } from '../../fixtures/pdf/pageWriter';
import { FIVE_E_PROFILE } from '../../scanJob/textBooks';
import { BODY, drawLines, heightOf, NAME_SIZE, type Fonts } from './inventedPages';
import { drafts, kindA, type TruthKind } from './inventedStatblocks';

/**
 * Invented books (`inventedStatblocks`) laid out on pages, with where each labelled value stands on its page. What
 * varies: which layout reads the book (one that comes with the importer, none, or one saved in the vault), whether it
 * holds a second kind of statblock (one the layout does not know, or one it knows to pass over), how many pages its
 * statblocks fill (one, two, more, or two after a cover page carrying one statblock set otherwise, which the reading
 * misses), which statblocks print a Gear line (a few on one page, or two on two pages), whether a value holds a later
 * field's word, and whether the book holds the traps the reviews found (`inventedTraps`).
 */

export type LayoutOf = 'shipped' | 'none' | 'vault';
export type KindsOf = 'one' | 'reads-one' | 'skips-one';
export type PagesOf = 'one' | 'two' | 'many' | 'cover';

export interface BookSpec {
  readonly layout: LayoutOf;
  readonly kinds: KindsOf;
  readonly pages: PagesOf;
  /** How many of the first statblocks print a Gear line, all on one page. */
  readonly armed: number;
  /** The armed statblocks are the first and the last of the layout's kind, on two pages, in place of the first few. */
  readonly split: boolean;
  /** A Gear value names a later field's word. */
  readonly laterWord: boolean;
  /** The traps the reviews found are printed (`inventedTraps`). */
  readonly traps: boolean;
}

export type { TruthKind };

export interface TruthStatblock {
  readonly name: string;
  readonly kind: TruthKind;
  readonly page: number;
  /** The box around its lines, in page points from the top left. */
  readonly box: Rect;
  readonly values: Readonly<Record<string, FieldValue>>;
  /** Where the value of a field set as a run or as words of one stands, one box per line it runs on: what dragging over its words selects. */
  readonly spots: Readonly<Record<string, readonly Rect[]>>;
  /** Where the label printed before such a value stands. */
  readonly labels: Readonly<Record<string, Rect>>;
}

/** A book as printed: its file and the truth of what it prints, whichever layout reads it. */
export interface PrintedBook {
  readonly bytes: Uint8Array;
  readonly truth: readonly TruthStatblock[];
}

export interface InventedBook {
  readonly spec: BookSpec;
  readonly truth: readonly TruthStatblock[];
  readonly profiles: readonly ReadingProfile[];
  /** The kinds the layout reads as no statblock. */
  readonly skipped: ReadonlySet<TruthKind>;
  /**
   * Per kind, the fields a truthful drag over one statblock's value carries to every other statblock of the kind that is
   * read: those under a label every statblock of the kind prints that the rules read into no field or into another one.
   */
  readonly promised: ReadonlyMap<TruthKind, ReadonlySet<string>>;
  /** Per kind, the fields its fresh reading cannot read: those under a label the template does not know. */
  readonly taughtOnly: ReadonlyMap<TruthKind, ReadonlySet<string>>;
}

const OXANIUM = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures/pdf/oxanium.ttf');
const FONTS = { name: 'Fenwick-SemiBold', body: 'Fenwick-Regular', label: 'Fenwick-Bold' } as const;
const RED: Colour = { r: 0x8c / 255, g: 0x22 / 255, b: 0x20 / 255 };
const BLUE: Colour = { r: 0x20 / 255, g: 0x50 / 255, b: 0xa0 / 255 };
const COLUMNS = [54, 318] as const;
const TOP = 60;
const BOTTOM = 740;
const GAP = 14;
const COUNTS: Readonly<Record<PagesOf, number>> = { one: 6, two: 10, many: 20, cover: 10 };

/** The cover: a title, a line of prose and one statblock whose name is set in the labels' bold, as a sidebar sets an NPC. */
function drawCover(writer: PageWriter, fonts: Fonts): TruthStatblock {
  const draft = kindA(9, { armed: false, laterWord: false, traps: false });
  writer.text(COLUMNS[0], TOP + 20, 'The Fen Roads', fonts.label, 20);
  writer.text(COLUMNS[0], TOP + 40, 'Travellers keep to the causeway when the fog lies in the reeds.', fonts.body, BODY);
  const top = TOP + 70;
  const nameEnd = writer.text(COLUMNS[0], top + 11, 'Pond Wisp', fonts.label, 11);
  const { spots, labels, bottom } = drawLines(writer, fonts, COLUMNS[0], top + 11 + 2, draft);
  return { name: 'Pond Wisp', kind: 'cover', page: 0, box: [COLUMNS[0], top, Math.max(nameEnd, COLUMNS[0] + 200), bottom], values: { ...draft.values, name: 'Pond Wisp' }, spots, labels };
}

const nameSpot = (x: number, top: number, right: number): Rect => [x - 0.5, top + 1, right + 0.5, top + NAME_SIZE * 1.2];

export async function printedBook(spec: Omit<BookSpec, 'layout'>): Promise<PrintedBook> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const outline = readFileSync(OXANIUM);
  const fonts: Fonts = {
    name: await doc.embedFont(outline, { subset: false, customName: FONTS.name }),
    body: await doc.embedFont(outline, { subset: false, customName: FONTS.body }),
    label: await doc.embedFont(outline, { subset: false, customName: FONTS.label }),
  };
  const truth: TruthStatblock[] = [];
  let writer = new PageWriter(doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), 0);
  if (spec.pages === 'cover') {
    truth.push(drawCover(writer, fonts));
    writer = new PageWriter(doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), 1);
  }
  let column = 0;
  let top = TOP;
  for (const draft of drafts({ count: COUNTS[spec.pages], twoKinds: spec.kinds !== 'one', armed: spec.armed, split: spec.split, laterWord: spec.laterWord, traps: spec.traps })) {
    if (top + heightOf(draft, fonts) > BOTTOM) {
      column += 1;
      top = TOP;
      if (column >= COLUMNS.length) {
        if (spec.pages === 'one') throw new Error('A one-page book runs onto a second page.');
        writer = new PageWriter(doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), writer.index + 1);
        column = 0;
      }
    }
    const x = COLUMNS[column] ?? COLUMNS[0];
    const right = writer.text(x, top + NAME_SIZE, draft.name, fonts.name, NAME_SIZE, draft.kind === 'b' ? BLUE : RED);
    const { spots, labels, bottom } = drawLines(writer, fonts, x, top + NAME_SIZE * 1.4, draft);
    truth.push({ name: draft.name, kind: draft.kind, page: writer.index, box: [x, top, Math.max(right, x + 200), bottom], values: draft.values, spots: { ...spots, name: [nameSpot(x, top, right)] }, labels });
    top = bottom + GAP;
  }
  return { bytes: await doc.save(), truth };
}

const B_VARIANT = (skipped: boolean): ProfileVariant => {
  const [own] = FIVE_E_PROFILE.variants;
  if (!own) throw new Error('The 2024 layout has no kind of statblock.');
  return { ...own, id: 'b', start: `${FONTS.name}~47|15|2050a0`, signature: ['ac', 'cr', 'dex', 'hp', 'languages', 'speed', 'str', 'xp'], skipped };
};

/** The profiles a book is read with: the shipped ones, and the layout of the spec where it has one. */
export function profilesOf(spec: Pick<BookSpec, 'layout' | 'kinds'>): ReadingProfile[] {
  if (spec.layout === 'none') return [...BUILT_IN_PROFILES];
  const variants = spec.kinds === 'skips-one' ? [...FIVE_E_PROFILE.variants, B_VARIANT(true)] : FIVE_E_PROFILE.variants;
  const fieldOrder = spec.kinds === 'skips-one' ? [...FIVE_E_PROFILE.fieldOrder, { variant: 'b', labels: ['ac', 'hp', 'speed', 'str', 'dex', 'languages', 'cr', 'xp'] }] : FIVE_E_PROFILE.fieldOrder;
  const own: ReadingProfile = { ...FIVE_E_PROFILE, id: spec.layout === 'shipped' ? 'builtin:fenwick-layout' : 'fenwick-layout-q1w2e3', variants, fieldOrder };
  return [...BUILT_IN_PROFILES, own];
}

/** The book as the spec's layout reads it. */
export function inventedBook(spec: BookSpec, printed: PrintedBook): InventedBook {
  const trapped = (keys: readonly string[]): Set<string> => new Set(spec.traps ? keys : []);
  return {
    spec,
    truth: printed.truth,
    profiles: profilesOf(spec),
    skipped: new Set(spec.kinds === 'skips-one' && spec.layout !== 'none' ? ['b'] : []),
    promised: new Map<TruthKind, ReadonlySet<string>>([['a', trapped(['damage_resistances'])], ['b', trapped(['cr', 'hp'])]]),
    taughtOnly: new Map<TruthKind, ReadonlySet<string>>([['a', trapped(['damage_resistances'])], ['b', trapped(['cr'])]]),
  };
}

export function describeSpec(spec: BookSpec): string {
  const armed = spec.split ? '2 armed on two pages' : `${spec.armed} armed`;
  return `${spec.layout} layout, ${spec.kinds} kind(s), ${spec.pages} page(s), ${armed}${spec.laterWord ? ', a Gear value naming Languages' : ''}${spec.traps ? ', with the reviews\' traps' : ''}`;
}
