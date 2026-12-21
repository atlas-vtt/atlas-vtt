/**
 * Label patterns of reading profiles (plan §5.6). Profiles are shared files, so their patterns are
 * untrusted input: the syntax is small on purpose and runs in time linear in the label's length,
 * never backtracking. A pattern matches a whole label in normalised form (`normKey`: lower-case
 * words and digits, single spaces).
 *
 * Syntax: letters `a–z`, digits and spaces stand for themselves; `\d` is any digit, `\s` a space;
 * `?` after one of those makes it optional, `+` lets it repeat; `|` separates alternatives
 * (`hit points|hp`, `tier \d+`). Nothing else: no groups, no wildcards, at most 80 characters.
 */

export const MAX_LABEL_PATTERN = 80;
const MAX_ALTERNATIVES = 16;

type Atom = { readonly kind: 'char'; readonly char: string } | { readonly kind: 'digit' } | { readonly kind: 'space' };

interface Item {
  readonly atom: Atom;
  /** `one`: exactly once; `optional`: at most once; `star`: any number of times (the tail of `+`). */
  readonly times: 'one' | 'optional' | 'star';
}

export interface LabelMatcher {
  readonly source: string;
  /** The whole label matches one alternative. */
  test(label: string): boolean;
}

export type LabelPatternResult = { readonly ok: true; readonly matcher: LabelMatcher } | { readonly ok: false; readonly problem: string };

const LITERAL = /^[a-z0-9 ]$/;

function matches(atom: Atom, char: string): boolean {
  if (atom.kind === 'char') return atom.char === char;
  if (atom.kind === 'digit') return char >= '0' && char <= '9';
  return char === ' ';
}

function parseAlternative(source: string): Item[] | string {
  const items: Item[] = [];
  for (let at = 0; at < source.length; at++) {
    const char = source.charAt(at);
    let atom: Atom;
    if (char === '\\') {
      const next = source.charAt(at + 1);
      if (next === 'd') atom = { kind: 'digit' };
      else if (next === 's') atom = { kind: 'space' };
      else return `"\\${next}" is not part of the label pattern syntax.`;
      at++;
    } else if (char === '?' || char === '+') {
      return `"${char}" must follow a letter, digit, space, \\d or \\s.`;
    } else if (LITERAL.test(char)) {
      atom = { kind: 'char', char };
    } else {
      return `"${char}" is not allowed in a label pattern: only lower-case letters, digits, spaces, \\d, \\s, ?, + and |.`;
    }
    const quantifier = source.charAt(at + 1);
    if (quantifier === '?') {
      items.push({ atom, times: 'optional' });
      at++;
    } else if (quantifier === '+') {
      items.push({ atom, times: 'one' }, { atom, times: 'star' });
      at++;
    } else {
      items.push({ atom, times: 'one' });
    }
    const after = source.charAt(at + 1);
    if (after === '?' || after === '+') return `"${after}" cannot follow another "?" or "+".`;
  }
  return items;
}

/** Every item from `start` on that can be reached without reading a character. */
function close(items: readonly Item[], states: Uint8Array): void {
  for (let index = 0; index < items.length; index++) {
    if (states[index] && items[index]?.times !== 'one') states[index + 1] = 1;
  }
}

/** Thompson-style simulation: the set of positions in the pattern, advanced one character at a time. */
function runs(items: readonly Item[], text: string): boolean {
  let states = new Uint8Array(items.length + 1);
  states[0] = 1;
  close(items, states);
  for (const char of text) {
    const next = new Uint8Array(items.length + 1);
    let alive = false;
    for (let index = 0; index < items.length; index++) {
      const item = items[index];
      if (!states[index] || !item || !matches(item.atom, char)) continue;
      next[item.times === 'star' ? index : index + 1] = 1;
      alive = true;
    }
    if (!alive) return false;
    close(items, next);
    states = next;
  }
  return states[items.length] === 1;
}

export function compileLabelPattern(source: string): LabelPatternResult {
  if (typeof source !== 'string' || source.trim() === '') return { ok: false, problem: 'A label pattern is empty.' };
  if (source.length > MAX_LABEL_PATTERN) return { ok: false, problem: `A label pattern is longer than ${MAX_LABEL_PATTERN} characters.` };
  const parts = source.split('|');
  if (parts.length > MAX_ALTERNATIVES) return { ok: false, problem: `A label pattern has more than ${MAX_ALTERNATIVES} alternatives.` };
  const alternatives: Item[][] = [];
  for (const part of parts) {
    if (part.trim() === '') return { ok: false, problem: 'A label pattern has an empty alternative.' };
    const parsed = parseAlternative(part);
    if (typeof parsed === 'string') return { ok: false, problem: parsed };
    alternatives.push(parsed);
  }
  return { ok: true, matcher: { source, test: (label: string): boolean => alternatives.some((items) => runs(items, label)) } };
}

const compiled = new Map<string, LabelMatcher | null>();
const CACHE_LIMIT = 4096;

/** The compiled matcher of a pattern (cached), or `null` when it is not valid. */
export function labelMatcher(source: string): LabelMatcher | null {
  const known = compiled.get(source);
  if (known !== undefined) return known;
  const result = compileLabelPattern(source);
  if (compiled.size >= CACHE_LIMIT) compiled.clear();
  const matcher = result.ok ? result.matcher : null;
  compiled.set(source, matcher);
  return matcher;
}

/** A normalised label as a pattern that matches exactly it (letters, digits and spaces need no escape). */
export function patternOfLabel(label: string): string | null {
  return label !== '' && label.length <= MAX_LABEL_PATTERN && /^[a-z0-9 ]+$/.test(label) ? label : null;
}

/** The pattern matches the label (an invalid pattern matches nothing). */
export function labelMatches(pattern: string, label: string): boolean {
  return labelMatcher(pattern)?.test(label) ?? false;
}
