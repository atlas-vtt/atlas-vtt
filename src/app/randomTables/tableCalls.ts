/**
 * How a link in a rolled cell asks for its table: how many times, with what
 * modifier, and options after a pipe. Written as in Rollem: `[[2 x Gems]]`,
 * `[[1d4 x Gems | unique]]`, `[[Storm +2]]`, `[[Hits | col=Plate]]`,
 * `[[Hits | at=12]]`, `[[Hits | roll=1d10]]`, `[[Gems | sep=" and "]]`. The
 * count and the modifier can also be options (`[[Gems|times=2]]`,
 * `[[Storm|mod=2]]`), which keeps the link one Obsidian resolves. What follows a
 * pipe is options only when every part of it is one; otherwise it is the link's
 * alias, as Obsidian reads it. Pure.
 */

import { parseFormula, type ParsedFormula } from '../tools/parseFormula';

export interface TableCall {
  /** The link as Obsidian reads it: everything before the first pipe. */
  link: string;
  /** The table it names once a count or a modifier written in the link is taken off; `link` without them. */
  target: string;
  /** How many results; one when absent. */
  times?: ParsedFormula;
  /** Added to every roll of the table's die. */
  modifier?: ParsedFormula;
  /** Never the same row twice in this call. */
  unique: boolean;
  /** Between several results; ", " when absent. */
  separator?: string;
  /** The result column to read, by its header; the first when absent. */
  column?: string;
  /** The number to read the row of, instead of rolling. */
  at?: ParsedFormula;
  /** Dice rolled instead of the table's own. */
  roll?: ParsedFormula;
}

const COUNT = /^(.+?)\s*[x×]\s+(\S.*)$/;
const MODIFIER = /^(.*\S)\s+([+-]\S+)$/;
const QUOTED = /^(["“'‘])(.*)(["”'’])$/;

function formula(text: string): ParsedFormula | null {
  const parsed = parseFormula(text.trim());
  return parsed.ok ? parsed : null;
}

function unquote(text: string): string {
  const trimmed = text.trim();
  return (QUOTED.exec(trimmed)?.[2] ?? trimmed).replace(/\\n/g, '\n');
}

type Options = Omit<TableCall, 'link' | 'target'>;

/** One option written after a pipe into `options`; false when it is no option, so the text is an alias. */
function readOption(part: string, options: Options): boolean {
  const equals = part.indexOf('=');
  const key = (equals < 0 ? part : part.slice(0, equals)).trim().toLowerCase();
  const value = equals < 0 ? null : part.slice(equals + 1);
  if (value === null) {
    if (key !== 'unique' && key !== 'norepeat') return false;
    options.unique = true;
    return true;
  }
  if (key === 'sep') {
    options.separator = unquote(value);
    return true;
  }
  if (key === 'col' || key === 'column') {
    options.column = unquote(value);
    return options.column !== '';
  }
  const numeric = ({ times: 'times', mod: 'modifier', at: 'at', roll: 'roll', dice: 'roll' } as const)[key];
  const parsed = numeric ? formula(value) : null;
  if (!numeric || !parsed) return false;
  options[numeric] = parsed;
  return true;
}

/** The count and the modifier written in the link's own text, and the table name left. */
function readHead(link: string): Pick<TableCall, 'target' | 'times' | 'modifier'> {
  let target = link;
  const call: Pick<TableCall, 'times' | 'modifier'> = {};
  const count = COUNT.exec(target);
  const times = count ? formula(count[1]!) : null;
  if (count && times) {
    call.times = times;
    target = count[2]!.trim();
  }
  const sign = MODIFIER.exec(target);
  const modifier = sign ? formula(sign[2]!) : null;
  if (sign && modifier) {
    call.modifier = modifier;
    target = sign[1]!.trim();
  }
  return { target, ...call };
}

/**
 * The call a link's inner text (between `[[` and `]]`) makes. Without `head`, a count or a
 * modifier in the link's own text is part of the name: for a note that is named so.
 */
export function parseTableCall(inner: string, { head: readsHead = true }: { head?: boolean } = {}): TableCall {
  const [head = '', ...rest] = inner.split('|');
  const link = head.trim();
  const parts = rest.filter((part) => part.trim() !== '');
  const written: Options = { unique: false };
  const options = parts.length > 0 && parts.every((part) => readOption(part, written)) ? written : { unique: false };
  const fromHead: Pick<TableCall, 'target' | 'times' | 'modifier'> = readsHead ? readHead(link) : { target: link };
  return {
    link,
    target: fromHead.target,
    ...options,
    ...(fromHead.times && !options.times && { times: fromHead.times }),
    ...(fromHead.modifier && !options.modifier && { modifier: fromHead.modifier }),
  };
}
