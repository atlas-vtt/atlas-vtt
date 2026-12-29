import type { SchemaPart } from './schemaTypes';

/** The pieces a property's values share: a number and its note, pairs of a name and a number, a list; cut the same way for every statblock of the kind. */

export interface PropertyShape {
  readonly kind: 'number' | 'pairs' | 'list' | 'text';
  /** The first word is one of a few the statblocks share ("Medium", "Large"), and others follow it. */
  readonly ranked: boolean;
  /** Words every value repeats around the one that changes ("3rd level"). */
  readonly fixed: ReadonlySet<string>;
  readonly odd: (value: string) => boolean;
}

const NUMBER = /^[+\-\u2212\u2013]?\d[\d,./]*(?:st|nd|rd|th)?(?<!,)$/;
const PAIR = /^(.*\p{L}\p{L}[^\d+\-\u2212\u2013]*(?:\([^)]*\))?)\s*([+\-\u2212\u2013]?\s?\d+)$/u;

/** Cut at commas, semicolons, bullets outside brackets. */
export function listItems(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let open = '';
  for (const char of value) {
    if (char === '(' || char === '[') depth++;
    if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && /[,;\u2022|]/.test(char)) {
      out.push(open.trim());
      open = '';
    } else open += char;
  }
  out.push(open.trim());
  return out.filter(Boolean);
}

/** Three names with a number each, or more: a list of skills, never a label and its value. */
export function isPairList(value: string): boolean {
  const items = listItems(value);
  return items.length >= 3 && items.filter((each) => PAIR.test(each)).length >= 0.7 * items.length;
}

const share = (values: readonly string[], test: (value: string) => boolean): number => values.filter(test).length / Math.max(1, values.length);

export function shapeOf(values: readonly string[]): PropertyShape {
  const filled = values.filter(Boolean);
  const pairs = share(filled, (value) => listItems(value).every((each) => PAIR.test(each)));
  const number = share(filled, (value) => NUMBER.test(value.split(/\s+/)[0] ?? '') || /^[\u2013\u2014-]$/.test(value));
  const words = filled.map((value) => value.split(/\s+/));
  const fixed = new Set(filled.length >= 2 ? (words[0] ?? []).filter((word) => /\p{L}/u.test(word) && !/\d/.test(word) && words.every((own) => own.includes(word))) : []);
  const kind = pairs >= 0.7 ? 'pairs' : number >= 0.7 ? 'number' : share(filled, (value) => listItems(value).length > 1 && value.length < 120) >= 0.3 ? 'list' : 'text';
  const heads = filled.map((value) => /^(\p{L}+) \p{L}/u.exec(listItems(value)[0] ?? '')?.[1] ?? '');
  const ranked = kind !== 'number' && kind !== 'pairs' && filled.length >= 4 && heads.filter(Boolean).length >= 0.8 * filled.length && new Set(heads).size <= 0.5 * filled.length && Math.max(...filled.map((value) => value.length)) < 80;
  return { kind, fixed, ranked, odd: (value) => (kind === 'number' && filled.length >= 3 && !/\d/.test(value) && !/^[\u2013\u2014-]$/.test(value)) || (kind === 'number' && value.length > 60) };
}

export function valueParts(value: string, shape: PropertyShape): SchemaPart[] {
  if (shape.kind === 'pairs') return [...value.matchAll(/([^\d,;\u2022|+\u2212]*\p{L}{2}[^\d,;\u2022|+\u2212]*?)\s*([+\-\u2212\u2013]?\s?\d+)/gu)].map((match) => ({ label: (match[1] ?? '').trim(), value: match[2] ?? '' }));
  const parts: SchemaPart[] = [];
  // "+5; darkvision": a semicolon parts what one label holds.
  // "18 +4 +9": a score with what follows from it.
  const numbers = value.split(/\s+/);
  if (numbers.length >= 2 && numbers.length <= 4 && numbers.every((each) => NUMBER.test(each))) return numbers.map((each) => ({ label: null, value: each }));
  const halves = value.split(/;\s+/);
  if (halves.length === 2 && NUMBER.test(halves[0] ?? '')) return halves.map((each) => ({ label: null, value: each }));
  const bracket = /^([^()]*?)\s*\(([^()]*)\)\s*(?:\([^()]*\))?$/.exec(value);
  if (bracket?.[1] && bracket[2]) parts.push({ label: null, value: bracket[1] }, { label: null, value: bracket[2] });
  if (shape.kind === 'number') {
    const [head = '', ...rest] = value.split(/\s+/);
    if (rest.length > 0 && !bracket && NUMBER.test(head)) {
      const own = rest.filter((word) => !shape.fixed.has(word));
      parts.push({ label: own.length === 0 && /^\p{Lu}/u.test(rest[0] ?? '') ? rest.join(' ') : null, value: head }, ...(own.length > 0 ? [{ label: null, value: rest.join(' ') }] : []));
    }
  }
  const items = listItems(value);
  if (shape.ranked) {
    const [head = '', ...rest] = (items[0] ?? '').split(' ');
    const own = rest.join(' ');
    const note = /^(.*?)\s*\(([^()]*)\)$/.exec(own);
    return [head, ...(note?.[1] && note[2] ? [note[1], note[2]] : [own]), ...items.slice(1)].filter(Boolean).map((each) => ({ label: null, value: each }));
  }
  if (shape.kind === 'list') parts.push(...items.flatMap((each) => (each === value ? [] : [{ label: null, value: each }])));
  return parts;
}

const NAMED_NUMBER = /^\s*(\p{L}[^\d,;\u2022|+\u2212\u2013]*?(?:\([^()\d]*\))?)\s*([+\-\u2212\u2013]?\d+)(?=[\s,;.\u2022|]|$)[\s,;.\u2022|]*/u;

/**
 * "Stealth +4, Survival +2": every name with its number, for a value that is nothing else; null for any other. A
 * list a line break ran together ("Brawl 4 Climb 6") reads the same.
 */
export function namedNumbers(value: string): readonly (readonly [name: string, number: string])[] | null {
  const pairs: [string, string][] = [];
  let rest = value;
  while (rest !== '') {
    const match = NAMED_NUMBER.exec(rest);
    // "Agility d8" is a die, not a number of its own.
    if (!match?.[1] || !match[2] || /(?:^|\s)\d*[dDwW]$/.test(match[1].trim())) return null;
    pairs.push([match[1].trim(), match[2]]);
    rest = rest.slice(match[0].length);
  }
  return pairs.length > 0 && new Set(pairs.map(([name]) => name)).size === pairs.length ? pairs : null;
}
