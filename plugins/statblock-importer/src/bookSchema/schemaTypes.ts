/**
 * What a book's own statblock says, read without any template: every printed word of the frame stands
 * in exactly one item, in reading order. A value has the label the book prints for it, or none; what
 * is neither value nor entry stays as text in its place.
 */

export interface SchemaPart {
  readonly label: string | null;
  readonly value: string;
}

export type ItemKind = 'name' | 'value' | 'entry' | 'heading' | 'text';

export interface SchemaItem {
  readonly kind: ItemKind;
  /** The property it is in the book's schema: the same for the statblocks of a kind. */
  readonly property: string;
  readonly label: string | null;
  readonly value: string;
  /** The pieces the schema cuts the value in for every statblock of the kind ("13 (3d8)": the number and the note). */
  readonly parts: readonly SchemaPart[];
  /** The heading it stands under. */
  readonly heading: string | null;
  /** Why the reading is not sure of it. */
  readonly doubt: string | null;
}

export interface SchemaBlock {
  readonly items: readonly SchemaItem[];
}

/** What Atlas takes from a statblock beyond showing it; level and size only for display. */
export type TokenRole = 'hit-points' | 'armour' | 'initiative' | 'level' | 'size';
