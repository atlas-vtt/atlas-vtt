/**
 * Reading statblocks out of scanned books: a page is one picture with a hidden text layer of poor
 * quality. Nothing here knows Obsidian, a document or MuPDF; a `ScanSource` hands in the pages.
 *
 * Two coordinate systems meet: page units (the PDF's points) and raster pixels. A raster of a page
 * is always the whole page, so a raster coordinate is a page coordinate times the raster's scale.
 */

export interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** One byte of luminance per pixel, row by row; 0 is black. */
export interface GrayImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface OcrWord extends Rect {
  readonly text: string;
  /** 0 to 100, as the recogniser reports it. */
  readonly confidence: number;
}

export interface OcrLine extends Rect {
  readonly text: string;
  /** The y the letters stand on, at the line's left end. */
  readonly baseline: number;
  readonly words: readonly OcrWord[];
}

/** A word of the page's embedded text layer. */
export interface LayerWord extends Rect {
  readonly text: string;
}

/**
 * A word of a layer line: boxed with the line's top and bottom, as the scan reader reads it, and with its own glyphs'
 * top and bottom, as Extract's screen shows it, which a tall glyph elsewhere on the line does not lift.
 */
export interface LineWord extends LayerWord {
  readonly top: number;
  readonly bottom: number;
}

/**
 * A line of the embedded text layer, in page units. Its words are split at white space (`wordsOfRuns` makes them from
 * a line's characters).
 */
export interface LayerLine extends Rect {
  readonly text: string;
  readonly words: readonly LineWord[];
}

/**
 * What a second look at a place is taken as, where it is not a number (read with only the
 * characters a number has): `line` is the place read as one line of running text, `name` a line of
 * display type, `raw` the same from the band as it was scanned, before its levels were set, and
 * `heading` a section heading, cut free of the rule under it.
 */
export type TextLook = 'line' | 'name' | 'raw' | 'heading';

/**
 * A second look at one place of a band: what the recogniser read there alone, as a single line.
 * `rect` is the place that was asked about, in pixels of the page raster; `text` is empty where
 * nothing was read. A look at a number (no `kind`) holds the reading two pictures of the place
 * agreed on; a look at text holds the reading of each picture, one a line.
 */
export interface ScanLook {
  readonly rect: Rect;
  readonly text: string;
  readonly kind?: TextLook;
}

/** A band of a statblock's box that reads top to bottom: its header across, or one column. */
export interface ScanPart {
  readonly role: 'header' | 'column';
  /** In pixels of the page raster that was recognised, as are the words. */
  readonly rect: Rect;
  readonly ocr: readonly OcrLine[];
  readonly layer: readonly LayerWord[];
  /** The second looks taken in this band, where its first reading left a number in doubt. */
  readonly looks?: readonly ScanLook[];
  /** Set on a column that stands in a frame of its own, in which the statblock runs on. */
  readonly continued?: true;
}

/** One statblock's printed box with everything read inside it. */
export interface ScanBox {
  readonly page: number;
  /** In pixels of the page raster that was recognised. */
  readonly rect: Rect;
  /** Raster pixels per page unit. */
  readonly scale: number;
  /** In reading order: the header band, if the box has one, then its columns, then those of the frames it runs on in. */
  readonly parts: readonly ScanPart[];
  /** Set on a box that was found by its frame alone and reads an armour class: no anchor marked it. */
  readonly unanchored?: true;
}

/** How often each word stands somewhere, by its lower-case letters and digits. */
export type WordCounts = ReadonlyMap<string, number>;

/** How often each word stands in the book, by its key, as the recogniser read it and as the embedded layer has it. */
export interface WordEvidence {
  readonly ours: WordCounts;
  readonly layer: WordCounts;
}

/** What a reader may know about the book around a statblock. */
export interface ReadContext {
  /** The embedded layer's words on the statblock's page and the pages beside it. */
  readonly pageWords?: WordCounts;
  /** The words recognised in all the book's statblocks. */
  readonly bookWords?: WordCounts;
  /**
   * Every word of the book, however short, as two readings have it: the recogniser's in all its
   * statblocks and the embedded layer's on all its pages. What a word of running text is held to.
   */
  readonly bothReadings?: WordEvidence;
  /** Names a second look at a statblock's name is held to, as a closed list (compact key to printed name). */
  readonly knownNames?: ReadonlyMap<string, string>;
}

/** A thin dark line (`dip`) or a step in luminance, brighter to the right (`up`) or to the left (`down`). */
export type EdgeKind = 'dip' | 'up' | 'down';

/** A straight run of edge pixels: one pixel thick, so `x0 === x1` when vertical and `y0 === y1` when horizontal. */
export interface EdgeRun extends Rect {
  readonly kind: EdgeKind;
}

/** The long straight edges of one page raster. */
export interface PageEdges {
  /** Raster pixels per page unit. */
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly vertical: readonly EdgeRun[];
  readonly horizontal: readonly EdgeRun[];
}

export interface OcrEngine {
  /** The lines of one cropped picture, in its own pixels, each with at least one word. */
  recognise(image: GrayImage): Promise<OcrLine[]>;
  /**
   * One line that should be a number, read with only the characters a number has; `''` where
   * nothing was read. An engine without it takes no second looks.
   */
  recogniseDigits?(image: GrayImage): Promise<string>;
  /**
   * One line of text, read as a single line where a band is read as a block; `''` where nothing
   * was read. An engine without it takes no second looks at words, headings and names.
   */
  recogniseLine?(image: GrayImage): Promise<string>;
}

export interface FiveEEntry {
  name: string;
  desc: string;
}

/** One ability or skill with its bonus, as the statblock template stores it: `{ wisdom: 5 }`. */
export type FiveEBonus = Record<string, number>;

/** The fields of the built-in template `builtin:5e-2024-monster`, as far as a statblock printed them. */
export interface FiveEFields {
  name?: string;
  size?: string;
  type?: string;
  subtype?: string;
  alignment?: string;
  /** A number, or the line as printed where it is more than one ("13 plus your Wisdom modifier"). */
  ac?: number | string;
  initiative?: number;
  hp?: number | string;
  hit_dice?: string;
  speed?: string;
  /** Strength to Charisma; null where the table's row was not found. */
  stats?: (number | null)[];
  saves?: FiveEBonus[];
  skillsaves?: FiveEBonus[];
  damage_vulnerabilities?: string;
  damage_resistances?: string;
  damage_immunities?: string;
  condition_immunities?: string;
  gear?: string;
  senses?: string;
  languages?: string;
  cr?: string;
  traits?: FiveEEntry[];
  actions?: FiveEEntry[];
  bonus_actions?: FiveEEntry[];
  reactions?: FiveEEntry[];
  legendary_description?: string;
  legendary_actions?: FiveEEntry[];
}

/** A score's short label as the reader prints it in a doubt (`CHA:doubtful`). */
export type AbilityTag = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA';

/** A doubt of the reader that stands alone. */
export type ScanPlainFlag =
  | 'ac-from-layer' | 'ac-unread' | 'ac-doubtful' | 'no-ac' | 'initiative-unchecked' | 'hp-unchecked' | 'no-hp' | 'no-speed'
  | 'no-cr' | 'cr-unread' | 'cr-xp-differ' | 'pb-differs' | 'no-name' | 'name-unverified' | 'no-meta' | 'heading-unresolved';

/** A doubt of the reader with a detail after its colon: the armour class the layer gives, the section entries were filed under, the line no field took, the rows the table has. */
export type ScanDetailFlag = 'ac-differs' | 'heading-inferred' | 'stray' | 'table-rows';

/** Everything the reading of a statblock could not make sure of, as the reader writes it; `src/scanJob/doubt.ts` has their words and the values they are about. */
export type ScanFlag = ScanPlainFlag | `${ScanDetailFlag}:${string}` | `${AbilityTag}:${'doubtful' | 'ambiguous'}`;

/** A statblock as read, with a flag for everything the reading could not make sure of. */
export interface ScanRecord {
  fields: FiveEFields;
  flags: ScanFlag[];
}
