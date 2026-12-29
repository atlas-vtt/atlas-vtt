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
  /** Why the reading is not sure of it. */
  readonly doubt: string | null;
  /** Where its words stand, label and value, page by page. */
  readonly places: readonly PrintedPlace[];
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
