/** One roll on a statblock template's lookup table, as a table roll lists them (`tools/tableRolls/`). */
export interface TableRollStep {
  /** The lookup read: `p10`. */
  table: string;
  /** The row read in it: the call's key, else the total. */
  row: string;
  /** What the dice came to. */
  total: number;
  /** What the cell added: its number, or what its formula came to; 0 for text and for a missing row. */
  value: number;
  /** The cell as written, where it is no plain number. */
  text?: string;
  /** No such lookup, or no such row in it. */
  missing?: true;
  /** Rolled again because the roll before it reached the call's crit. */
  crit?: true;
  /** How many formula cells deep it was rolled; 0 for a call written in the roll itself. */
  depth: number;
}

/** Why a table roll stopped rolling before it was done: too deep, or too many rolls. */
export type TableRollStop = 'depth' | 'rolls';
