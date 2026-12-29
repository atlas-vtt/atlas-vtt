import { keyOf } from './printedLines';
import { oneNumber, openingNumber } from './numberText';
import type { SchemaBlock, SchemaItem, TokenRole, TokenValue, TokenValues } from './schemaTypes';

/**
 * What a token takes from each statblock. It is checked, not guessed: one number or dice, under one label, that
 * nothing speaks against; else it is left empty and says why.
 */

/** The words books print for a role, in the languages rulebooks are common in, the plainest first. */
const ROLE_WORDS: Readonly<Record<TokenRole, readonly string[]>> = {
  'hit-points': [
    'hit points', 'hp', 'hps', 'hit point', 'hits total', 'total hit points', 'hits', 'health', 'health points', 'life', 'life points', 'sdp',
    'trefferpunkte', 'tp', 'lebenspunkte', 'lp', 'points de vie', 'pv', 'puntos de golpe', 'puntos de vida', 'pg', 'vida', 'punti ferita', 'punti vita', 'pf',
  ],
  armour: [
    'armor class', 'armour class', 'ac', 'defense class', 'defence class', 'armor points', 'armour points', 'armor', 'armour', 'ap', 'defense', 'defence', 'def', 'evasion', 'difficulty',
    'r\u00fcstungsklasse', 'rk', 'r\u00fcstung', 'verteidigung', 'abwehr', 'classe d armure', 'd\u00e9fense', 'armure', 'clase de armadura', 'defensa', 'armadura', 'classe armatura', 'difesa', 'armatura', 'ca',
  ],
  initiative: ['initiative', 'init', 'ini', 'initiative bonus', 'initiative modifier', 'iniciativa', 'iniziativa'],
  level: ['level', 'challenge rating', 'challenge', 'cr', 'tier', 'hit dice', 'hd', 'stufe', 'niveau', 'nivel', 'livello'],
  size: ['size', 'gr\u00f6\u00dfe', 'taille', 'tama\u00f1o', 'taglia'],
};

const ROLES = Object.keys(ROLE_WORDS) as TokenRole[];
const NUMBERED: ReadonlySet<TokenRole> = new Set(['hit-points', 'armour', 'initiative']);

/** "HP 40(6)" under "HP (DS)", "armor (Head/Body)": a note in the label's bracket names no other thing. */
export const labelWords = (label: string): string => keyOf(label.replace(/\([^)]*\)/g, ' '));

/** A label a token takes its number from, with one number: a value of its own, whatever list of names it stands among. */
export const isTokenLine = (label: string, value: string): boolean => ROLES.some((role) => NUMBERED.has(role) && ROLE_WORDS[role].includes(labelWords(label))) && oneNumber(value) !== null;

export interface RoleChoice {
  /** Items under one of these labels hold the role, the first that a statblock has. */
  readonly labels: readonly string[];
  /** The user said which property it is, or that the book prints none. */
  readonly property?: string | null;
  /** The user pointed at it: the number it opens with is meant, whatever stands behind it ("8+6"). */
  readonly said?: boolean;
}

/** The labels that say the role: the plainest of those about as many statblocks print as any other, then the rest by how many do. */
function choiceOf(role: TokenRole, blocks: readonly SchemaBlock[]): RoleChoice {
  const words = ROLE_WORDS[role];
  const seen = new Map<string, number>();
  for (const { items } of blocks) for (const label of new Set(items.flatMap((item) => [item.label, ...item.parts.map((part) => part.label)].flatMap((label) => (label !== null && words.includes(labelWords(label)) ? [labelWords(label)] : []))))) seen.set(label, (seen.get(label) ?? 0) + 1);
  const most = Math.max(0, ...seen.values());
  const usual = (count: number): number => Number(count >= 0.5 * most);
  return { labels: [...seen].sort((a, b) => usual(b[1]) - usual(a[1]) || (usual(a[1]) ? 0 : b[1] - a[1]) || words.indexOf(a[0]) - words.indexOf(b[0])).map(([label]) => label) };
}

function itemsFor(block: SchemaBlock, choice: RoleChoice): SchemaItem[] {
  if (choice.property !== undefined) return block.items.filter((item) => item.property === choice.property);
  for (const label of choice.labels) {
    const own = block.items.filter((item) => item.label !== null && (item.kind === 'value' || item.kind === 'entry') && labelWords(item.label) === label);
    if (own.length > 0) return own;
  }
  return inLists(block, choice.labels);
}

/** What parts the property of a list from the name in it a token takes its number from. */
export const LISTED = '#';

/** A role printed as one of a list of numbers ("Abilities: Athletics 6, Health 18"); its property names the list and the name in it. */
function inLists(block: SchemaBlock, labels: readonly string[]): SchemaItem[] {
  return block.items.flatMap((item) => item.parts.flatMap((part) => (item.kind === 'value' && part.label !== null && labels.includes(labelWords(part.label)) ? [{ ...item, property: `${item.property}${LISTED}${labelWords(part.label)}`, label: part.label, value: part.value }] : [])));
}

function valueFor(role: TokenRole, items: readonly SchemaItem[], said: boolean): TokenValue | null {
  const [item] = items;
  if (!item) return null;
  const at = { label: item.label, property: item.property, places: item.places };
  if (!NUMBERED.has(role)) return { ...at, value: item.value || null, doubt: item.doubt };
  const numbers = new Set(items.map((each) => (said ? openingNumber(each.value) : oneNumber(each.value))));
  const [value = null] = numbers;
  if (value === null || numbers.size > 1) return { ...at, value: null, doubt: numbers.size > 1 ? 'printed more than once' : 'no single number' };
  return item.doubt === null ? { ...at, value, doubt: null } : { ...at, value: null, doubt: item.doubt };
}

export function tokensOf(blocks: readonly SchemaBlock[], chosen: Readonly<Partial<Record<TokenRole, RoleChoice>>> = {}): TokenValues[] {
  const choices = ROLES.map((role) => ({ role, choice: chosen[role] ?? choiceOf(role, blocks) }));
  return blocks.map((block) => Object.fromEntries(choices.flatMap(({ role, choice }) => {
    const value = choice.property === null ? null : valueFor(role, itemsFor(block, choice), choice.said === true);
    return value ? [[role, value]] : [];
  })));
}
