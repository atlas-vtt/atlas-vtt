import { createContext, useContext } from 'react';
import type { FieldKey } from '../../model/templateTypes';

/** A plugin's word about one value: a doubt the user may accept, or that the plugin changed it. */
export interface HostMark {
  readonly text: string;
  readonly tone: 'doubt' | 'changed';
}

/** The marks a plugin's sheet shows on its values (`statblocks.sheet`'s `marks`), and where the answers go. */
export interface HostMarks {
  /** Each mark by the key of the value it is about: a field's key, or `<key>.<n>` for column n of a Table's first row. */
  readonly marks: ReadonlyMap<string, HostMark>;
  /** Null where the plugin takes no answer: its doubts have no check. Never throws. */
  readonly accept: ((key: string) => void) | null;
  /** The key of the value under the pointer, null once it left. Never throws. */
  readonly hover: (key: string | null) => void;
  /** Null where the plugin offers no pointing at a value's source: no crosshair. Never throws. */
  readonly fix: ((key: string) => void) | null;
}

const HostMarksContext = createContext<HostMarks | null>(null);

export const HostMarksProvider = HostMarksContext.Provider;

/** The host plugin's marks for the sheet being drawn; null beside a note and in the template editor. */
export function useHostMarks(): HostMarks | null {
  return useContext(HostMarksContext);
}

/** The key of the value in column `col` of a Table's first row. */
export function cellKey(field: FieldKey, col: number): string {
  return `${field}.${col}`;
}

/** The column of a Table's first row that `key` addresses within `field`; null for any other key. */
export function cellOf(key: string, field: FieldKey): number | null {
  if (!key.startsWith(`${field}.`)) return null;
  const rest = key.slice(field.length + 1);
  return /^\d+$/.test(rest) ? Number(rest) : null;
}

/**
 * The marks shown beside a block's values: those on its fields, and those on parts of them, but for
 * the parts the block draws on their own (`drawnApart`), which show beside the part.
 */
export function blockMarks(marks: ReadonlyMap<string, HostMark>, fields: readonly FieldKey[], drawnApart: (key: string) => boolean): [string, HostMark][] {
  return [...marks].filter(([key]) => fields.some((field) => key === field || key.startsWith(`${field}.`)) && !drawnApart(key));
}
