import type { Rect } from '../geometry/rect';

/**
 * What a book's own statblock says, read without any template: every printed word of the frame stands
 * in exactly one item, in reading order. A value has the label the book prints for it, or none; what
 * is neither value nor entry stays as text in its place.
 */

/** Words marked on a page: one rectangle per printed line. */
export interface PrintedPlace {
  readonly page: number;
  readonly rects: readonly Rect[];
}

export interface SchemaPart {
  readonly label: string | null;
  readonly value: string;
}

export type ItemKind = 'name' | 'value' | 'entry' | 'heading' | 'text';

export interface SchemaItem {
  readonly kind: ItemKind;
  /** What it is in the book's schema, by what is printed: the same for every statblock of a kind, in whatever order they come. */
  readonly property: string;
  readonly label: string | null;
  readonly value: string;
  /** The pieces the schema cuts the value in for every statblock of the kind ("13 (3d8)": the number and the note). */
  readonly parts: readonly SchemaPart[];
  /** The heading it stands under. */
  readonly heading: string | null;
  /** The printed table it is a cell or a line of, by the table's own labels. */
  readonly table?: string | undefined;
  /** Of lines set as printed that share columns: the names over them, `null` where the page prints none, and the cells, `null` for an empty one. */
  readonly grid?: { readonly columns: readonly string[] | null; readonly rows: readonly (readonly (string | null)[])[] };
  /** Why the reading is not sure of it. */
  readonly doubt: string | null;
  /** The user said what it is, so nothing doubts it. */
  readonly sure?: boolean;
  /** A letter of its words was read from the page's picture, and is not certain; a number's doubt is the item's own. */
  readonly unsureLetters?: true;
  /** Where its words stand, label and value, page by page. */
  readonly places: readonly PrintedPlace[];
  /** Every number its words print, sign included, for what is written of it to be held against. */
  readonly numbers: readonly string[];
}

export interface SchemaBlock {
  readonly items: readonly SchemaItem[];
}

/** What Atlas takes from a statblock beyond showing it; level and size only for display. */
export type TokenRole = 'hit-points' | 'armour' | 'initiative' | 'level' | 'size';

/** One value a token takes: a number or dice as printed, or none with the reason, and where it stands on the page. */
export interface TokenValue {
  readonly value: string | null;
  /** The printed label it stands under. */
  readonly label: string | null;
  readonly property: string;
  readonly doubt: string | null;
  readonly places: readonly PrintedPlace[];
}

/** A role the statblock prints nothing for is left out. */
export type TokenValues = Readonly<Partial<Record<TokenRole, TokenValue>>>;

/**
 * What the user said of words on the page. It names a place and what it is, never a value to copy: each
 * statblock set alike is read from its own print.
 */
export type SchemaCorrection =
  | { readonly kind: 'name'; readonly at: PrintedPlace }
  /** These words are a value of their own, under the words of `label` or the label typed. */
  | { readonly kind: 'value'; readonly at: PrintedPlace; readonly label: PrintedPlace | string }
  /** An entry starts with these words: its name. */
  | { readonly kind: 'entry'; readonly at: PrintedPlace }
  /** These words belong to what stands before them. */
  | { readonly kind: 'joined'; readonly at: PrintedPlace }
  /** These words stand as the page prints them, line by line; said of this statblock alone. */
  | { readonly kind: 'printed'; readonly at: PrintedPlace }
  /** These words, read as the name, are none: they stand as text where the page has them; said of this statblock alone. */
  | { readonly kind: 'unnamed'; readonly at: PrintedPlace }
  /** What the token takes for the role; null where the book prints none. */
  | { readonly kind: 'role'; readonly role: TokenRole; readonly at: PrintedPlace | null };

export interface FrameCorrection { readonly frame: number; readonly correction: SchemaCorrection }
