import type { TableRow } from './corrections/printedTable';
import type { Word } from './frameWords';

/** A piece of a statblock as it is cut from the page: words, not yet a property. */
export interface Draft {
  readonly kind: 'name' | 'value' | 'entry' | 'heading' | 'text';
  readonly label: Word[];
  readonly value: Word[];
  /** The heading it stands under. */
  readonly heading: string | null;
  /** The look its label is set in. */
  readonly look?: string | undefined;
  /** The table it was cut from has other values than labels, or its lines were read across for want of clear columns. */
  readonly unsure?: boolean;
  /** The cells of a table's line, each under its column's name. */
  readonly cells?: readonly { readonly column: readonly Word[]; readonly words: readonly Word[] }[];
  /** The labels of the printed table it is a cell or a line of. */
  readonly table?: string;
  /** The label the user typed for a value the book prints none for. */
  readonly typed?: string;
  /** A line or a table the user wants as the page prints it, wide gaps and all: which of their stretches it is of, from 1. */
  readonly printed?: number;
  /** The table, where the lines of that stretch share columns. */
  readonly grid?: { readonly named: boolean; readonly rows: readonly TableRow[] };
  /** The user said what it is. */
  readonly sure?: boolean;
}
