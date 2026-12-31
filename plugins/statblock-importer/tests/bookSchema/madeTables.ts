import type { SchemaBlock } from '../../src/bookSchema/schemaTypes';
import { bold, framed, plain, type Set as Line } from './printedPage';

/** Tables made at random whose every number is known by where it was put, to hold a reading against the page. */

export type Random = () => number;
export function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) / 4294967296;
  };
}

const NAMES = ['Might', 'Guard', 'Quick', 'Wits', 'Nerve', 'Charm', 'Luck', 'Sight', 'Endurance', 'Awareness', 'Hide', 'Pluck', 'Resilience', 'Craft', 'Lore', 'Grit', 'Tact', 'Reach', 'Stamina', 'Focus', 'Poise', 'Bulk', 'Dodge', 'Aim'];
const ROWS = ['Claw', 'Tail', 'Horn', 'Sting', 'Hoof', 'Wing', 'Tusk', 'Spine'];
const X = 60;

/** Number by number, the names it stands under or beside on the page, and the line it stands on. */
export type Placed = ReadonlyMap<string, { readonly names: readonly string[]; readonly line: number }>;
export interface MadeTable { readonly kind: string; readonly lines: readonly Line[]; readonly placed: Placed }

interface Cell { readonly text: string; readonly size: number }

class Table {
  readonly lines: Line[] = [];
  readonly placed = new Map<string, { names: readonly string[]; line: number }>();
  /** Counts up with every line of numbers. */
  row = 0;
  private next: number;
  private readonly names: string[];

  constructor(readonly random: Random, first: number) {
    this.next = first;
    this.names = [...NAMES].sort(() => random() - 0.5);
  }

  pick<T>(...all: readonly T[]): T {
    return all[Math.floor(this.random() * all.length)] as T;
  }
  chance(share: number): boolean {
    return this.random() < share;
  }
  name(): string {
    return this.names.pop() ?? 'Name';
  }
  /** A number printed nowhere else, narrow or wide. */
  number(...under: readonly string[]): string {
    this.next += 1 + Math.floor(this.random() * 3);
    this.placed.set(String(this.next), { names: under, line: this.row });
    return String(this.next);
  }
  /** Cells on one line, each centred over its column or set to its left or right edge. */
  line(y: number, cells: readonly (Cell | null)[], columns: readonly number[], align: 'left' | 'middle' | 'right', width: number, strong: boolean): void {
    const runs = cells.flatMap((cell, at) => {
      if (!cell) return [];
      const own = (cell.text.length * cell.size) / 2;
      const left = (columns[at] ?? 0) + (align === 'left' ? 0 : align === 'right' ? width - own : (width - own) / 2);
      return [{ ...(strong ? bold : plain)(cell.text, { size: cell.size }), at: left }];
    });
    if (runs.length > 0) this.lines.push({ x: runs[0]?.at ?? 0, y, runs });
  }
}

/** Names over their numbers, or under them, line after line of both; some names or numbers left out. */
function bands(table: Table, under: boolean, holes: number): void {
  const count = table.pick(3, 4, 5, 6);
  const [pitch, align] = [table.pick(56, 64, 72), table.pick('left', 'middle', 'right') as 'left' | 'middle' | 'right'];
  const columns = Array.from({ length: count }, (_, at) => X + at * pitch);
  const [small, large, near] = [table.pick(7, 8, 10), table.pick(10, 14, 20), table.pick(1, 3)];
  const icons = table.chance(0.15);
  let y = 100;
  for (let band = table.pick(1, 2, 3); band > 0; band--) {
    table.row++;
    const names = columns.map(() => (table.chance(holes) ? null : table.name()));
    const numbers = names.map((name) => (table.chance(holes) ? null : table.number(...(name && !icons ? [name] : []))));
    const labels = names.map((name, at) => (name === null ? null : { text: icons ? String.fromCharCode(0xe010 + at) : name, size: small }));
    const values = numbers.map((text) => (text === null ? null : { text, size: large }));
    const [first, second] = under ? [values, labels] : [labels, values];
    table.line(y, first, columns, align, pitch - 8, !under);
    y += (under ? large : small) + near;
    table.line(y, second, columns, align, pitch - 8, under);
    y += (under ? small : large) + near + table.pick(5, 8, 12);
  }
}

/** A head of one line or two over rows named by their first cell, or by a small name under their first number. */
function grid(table: Table, holes: number, nameUnder: boolean): void {
  const count = table.pick(3, 4, 5);
  const [pitch, align, large] = [table.pick(60, 70), table.pick('left', 'middle') as 'left' | 'middle', nameUnder ? table.pick(14, 20) : 10];
  const columns = Array.from({ length: count }, (_, at) => X + at * pitch);
  const heads = columns.map((_, at) => (at === 0 && !nameUnder ? 'Blow' : table.name()));
  let y = 100;
  const twice = table.chance(0.4);
  if (twice) table.line(y, heads.map((text) => ({ text, size: 8 })), columns, align, pitch - 10, true);
  if (twice) y += 9;
  const second = twice ? heads.map(() => table.pick('score', 'check')) : heads;
  table.line(y, second.map((text) => ({ text, size: 8 })), columns, align, pitch - 10, true);
  y += 12;
  for (const row of ROWS.slice(0, table.pick(2, 3, 4, 6))) {
    table.row++;
    const under = (at: number): string[] => [heads[at] ?? '', ...(twice ? [second[at] ?? '', `${heads[at]} ${second[at]}`] : []), row];
    const numbers = columns.map((_, at) => (at === 0 && !nameUnder ? { text: row, size: 10 } : table.chance(holes) ? null : { text: table.number(...under(at)), size: large }));
    table.line(y, numbers, columns, align, pitch - 10, false);
    y += large + 1;
    if (nameUnder) table.line(y, [{ text: row, size: 7 }], columns, align, pitch - 10, true);
    y += nameUnder ? 7 + table.pick(4, 8) : 3;
  }
}

/** Names each beside their number along a line, or one under the other. */
function beside(table: Table, holes: number, down: boolean): void {
  const count = table.pick(3, 4, 5);
  const behind = table.chance(0.3);
  const pitch = table.pick(70, 84);
  const cells = Array.from({ length: count }, () => {
    const name = table.chance(holes) ? null : table.name();
    const text = table.chance(holes) ? null : table.number(...(name ? [name] : []));
    return behind ? [text, name] : [name, text];
  });
  // One pair at least is whole: a name far from a number, and nothing else, is read as a pair by anyone.
  if (!cells.some((own) => own.every(Boolean))) return beside(table, 0, down);
  const place = (at: number): [x: number, y: number] => (down ? [X, 100 + at * 13] : [X + at * pitch, 100]);
  const runs = cells.map(([first, second], at) => {
    const [x, y] = place(at);
    const wide = down ? 70 : ((first ?? '').length * 8) / 2 + 4;
    return { y, runs: [...(first ? [{ ...plain(first, { size: 8, bold: !behind }), at: x }] : []), ...(second ? [{ ...plain(second, { size: 8, bold: behind }), at: x + (first ? wide : behind ? 12 : 40) }] : [])] };
  });
  const lines = down ? runs : [{ y: 100, runs: runs.flatMap((each) => each.runs) }];
  for (const line of lines) if (line.runs.length > 0) table.lines.push({ x: line.runs[0]?.at ?? X, y: line.y, runs: line.runs });
}

/** `first`: from which number on, so that no two tables of a page print the same. */
export function madeTable(random: Random, first: number): MadeTable {
  const table = new Table(random, first);
  const holes = table.pick(0, 0.1, 0.25);
  const kind = table.pick('over', 'under', 'grid', 'scored', 'strip', 'list');
  if (kind === 'over' || kind === 'under') bands(table, kind === 'under', holes);
  else if (kind === 'grid' || kind === 'scored') grid(table, holes, kind === 'scored');
  else beside(table, holes, kind === 'list');
  return { kind: holes > 0 ? `${kind} with gaps` : kind, lines: table.lines, placed: table.placed };
}

/** The table in a statblock: a name over it and a sentence under it, `down` the page. */
export function statblockWith({ lines }: MadeTable, down = 0, name = 'Old Tusk'): { readonly lines: readonly Line[]; readonly frame: ReturnType<typeof framed> } {
  const foot = Math.max(...lines.map((line) => line.y + Math.max(...line.runs.map((run) => run.size ?? 10))));
  const own: Line[] = [{ x: X, y: 70, runs: [bold(name, { size: 16, color: 0x800000 })] }, ...lines, { x: X, y: foot + 16, runs: [plain('It sleeps by the water and wakes at the first sound of a bell.')] }];
  return { lines: own.map((line) => ({ ...line, y: line.y + down })), frame: framed({ page: 0, rect: [X - 6, 66 + down, X + 460, foot + 30 + down] }) };
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/\p{L}+/gu) ?? [];

/** Every number the statblock has under a name the page does not give it, without a sign. */
export function shifted({ items }: SchemaBlock, placed: Placed): string[] {
  const wrong = (label: string, value: string): string[] => (value.match(/\d+/g) ?? []).flatMap((number) => {
    const own = placed.get(number);
    // "Check 12" names a line by its first number.
    const first = placed.get(/\d+/.exec(label)?.[0] ?? '');
    const names = [...(own?.names ?? []), ...(first && first.line === own?.line ? first.names : [])];
    const said = wordsOf(label);
    return !own || said.length === 0 || said.every((word) => names.some((name) => wordsOf(name).includes(word))) ? [] : [`${label} = ${number}, which is ${own.names.join(' / ') || 'nameless'}`];
  });
  return items.flatMap((item) => {
    if (item.doubt !== null) return [];
    const { grid } = item;
    return [
      ...(item.label === null ? [] : wrong(item.label, item.value)),
      ...(item.kind === 'text' ? [] : item.parts.flatMap((part) => wrong(part.label ?? '', part.value))),
      ...(grid?.columns ? grid.rows.flatMap((row) => row.flatMap((cell, at) => wrong(grid.columns?.[at] ?? '', cell ?? ''))) : []),
    ];
  });
}
