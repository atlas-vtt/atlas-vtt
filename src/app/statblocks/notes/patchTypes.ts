import type { FieldKey, FieldValue } from '../model/templateTypes';

/** A path into the frontmatter: a top-level key, then list indexes or map keys. */
export type FieldPath = readonly (string | number)[];

/**
 * One change to a statblock note's frontmatter. Every patch carries what the
 * edit started from (`base`, or the item itself for list operations), so it
 * applies only where the note still holds that value.
 */
export type NotePatch = SinglePatch | PatchGroup;

/** Patches that are written together or not at all: an item taken out of one list and put into another. */
export interface PatchGroup {
  op: 'all';
  patches: readonly SinglePatch[];
}

export type SinglePatch =
  | { op: 'set'; path: FieldPath; base: FieldValue | undefined; next: FieldValue }
  | { op: 'delete'; path: FieldPath; base: FieldValue }
  | { op: 'insert'; list: FieldKey; after: FieldValue | null; item: FieldValue }
  | { op: 'remove'; list: FieldKey; item: FieldValue }
  | MovePatch
  | { op: 'renameKey'; from: FieldKey; to: FieldKey };

/**
 * Puts an item of a list elsewhere in it, or into another list (`to`), with its own lines: as they
 * stand, comments and style included, its keys named as that list names them (`renamed`). Item and
 * neighbour are found by what they hold; `at` and `afterAt`, where they stood, only choose among
 * equal ones. One of them gone is a conflict, whichever list holds an equal item by now.
 */
export interface MovePatch {
  op: 'move';
  list: FieldKey;
  item: FieldValue;
  after: FieldValue | null;
  at?: number;
  afterAt?: number;
  to?: FieldKey;
  renamed?: Readonly<Record<string, string>>;
}

export interface PatchResult {
  text: string;
  applied: NotePatch[];
  conflicts: NotePatch[];
  /** Set where a conflict is none of the note's doing: with the patch in, the properties would pass `NOTE_YAML_LIMITS`. */
  tooLong?: true;
}
