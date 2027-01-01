import { cut, type PlacedText } from './placedText';
import { MODIFIER, numberOf, partsOf } from './printedNumbers';
import type { ReadValues } from './readValues';

/** The lines of numbers: Perception, the attribute modifiers, Armor Class with the saves, and Hit Points with what the creature withstands. Pure. */

/** Puts the group `at` of a match in `from` as a number under `key`. */
function putNumber(values: ReadValues, key: string, text: string | undefined, from: PlacedText): void {
  const value = numberOf(text ?? '');
  if (value === null) values.doubt(key);
  else values.put(key, value, from);
}

const PERCEPTION = new RegExp(String.raw`^(${MODIFIER})\s*(\([^)]*\))?\s*[;,]?\s*`);

/** "+7; darkvision, locate aeon". */
export function readPerception(values: ReadValues, body: PlacedText): void {
  const found = PERCEPTION.exec(body.text);
  putNumber(values, 'perception', found?.[1], cut(body, 0, found?.[1]?.length ?? 0));
  if (!found) {
    values.put('senses', body.text, body);
    return;
  }
  const rest = cut(body, found[0].length);
  values.put('senses', [found[2], rest.text].filter(Boolean).join('; '), rest);
}

const ATTRIBUTES = ['Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'];

/** "+1, Dex +4, Con +2, …", the first name being the item's own. */
export function readAttributes(values: ReadValues, first: string, body: PlacedText): void {
  const line = `${first} ${body.text}`;
  const read = ATTRIBUTES.map((name) => numberOf(new RegExp(String.raw`\b${name}\s*(${MODIFIER})`).exec(line)?.[1] ?? ''));
  values.put('attributes', read, body);
  if (read.includes(null)) values.doubt('attributes');
}

const SAVES = [['fort', 'Fort'], ['ref', 'Ref'], ['will', 'Will']] as const;

/** Where each word of `words` stands outside brackets, in the order of the text. */
function wordsAt(text: string, words: RegExp): { readonly word: string; readonly at: number }[] {
  const found: { word: string; at: number }[] = [];
  for (const match of text.matchAll(words)) {
    const before = text.slice(0, match.index);
    if ((before.match(/[([]/g)?.length ?? 0) === (before.match(/[)\]]/g)?.length ?? 0)) found.push({ word: match[1] ?? match[0], at: match.index });
  }
  return found;
}

/** A line of values cut at the names in it: what stands before the first, then each name with what follows it, without the separator at its end. */
function namedParts(body: PlacedText, names: RegExp): { readonly name: string | null; readonly value: PlacedText }[] {
  const found = wordsAt(body.text, names);
  const ends = (at: number): number => found[at]?.at ?? body.text.length;
  const part = (from: number, to: number): PlacedText => cut(body, from, from + body.text.slice(from, to).replace(/[\s,;]+$/, '').length);
  return [{ name: null, value: part(0, ends(0)) }, ...found.map(({ word, at }, index) => ({ name: word, value: part(at + word.length, ends(index + 1)) }))];
}

/** A number at the start of a value, and what is said after it. */
function leading(value: PlacedText): { readonly number: string; readonly from: PlacedText; readonly rest: PlacedText } {
  const number = /^(?:[+\-\u2013\u2212]\s?)?\d+/.exec(value.text)?.[0] ?? '';
  return { number, from: cut(value, 0, number.length), rest: cut(value, number.length + (/^[\s,;]*/.exec(value.text.slice(number.length))?.[0].length ?? 0)) };
}

/** What a line of numbers says beside them: abilities it only names, and notes. */
export interface Beside {
  readonly named: PlacedText[];
  readonly notes: string[];
}

/** `rest`, said after the number of `label`: a word with a letter first names an ability, anything else is a note on that number. */
function putBeside({ named, notes }: Beside, label: string, rest: PlacedText): void {
  for (const outer of partsOf(rest.text, ';')) {
    const whole = cut(rest, outer.from, outer.to);
    for (const { from, to } of partsOf(whole.text, ',')) {
      const part = cut(whole, from, to);
      if (/^\p{Ll}/u.test(part.text)) named.push(part);
      else notes.push(`${label} ${part.text}`);
    }
  }
}

/** "16; Fort +5, Ref +7, Will +7; +1 status to all saves vs. magic". */
export function readArmour(values: ReadValues, body: PlacedText, beside: Beside): void {
  const [armour, ...saves] = namedParts(body, /\b(Fort|Ref|Will)\b/g);
  if (armour) {
    const { number, from, rest } = leading(armour.value);
    putNumber(values, 'ac', number, from);
    putBeside(beside, 'AC', rest);
  }
  for (const [key, name] of SAVES) {
    const save = saves.find((each) => each.name === name);
    if (!save) continue;
    const { number, from, rest } = leading(save.value);
    putNumber(values, key, number, from);
    // What follows the last save is said of them all; brackets are said of the one before them.
    const own = /^\([^)]*\)/.exec(rest.text)?.[0] ?? '';
    if (own) beside.notes.push(`${name} ${own}`);
    const all = rest.text.slice(own.length).replace(/^[\s;,]+/, '');
    if (all) beside.notes.push(all);
  }
}

const WITHSTOOD = [['immunities', /^immunit/i], ['weaknesses', /^weakness/i], ['resistances', /^resistance/i]] as const;

/** "35; Hardness 6; Immunities bleed, …; Weaknesses fire 5", `first` being the item's own name. */
export function readHitPoints(values: ReadValues, first: string, body: PlacedText, beside: Beside): void {
  const [own, ...others] = namedParts(body, /\b(HP|Hardness|BT|Immunit(?:y|ies)|Weakness(?:es)?|Resistances?)\b/g);
  for (const { name, value } of [{ name: first, value: own?.value }, ...others]) {
    if (!name || !value?.text) continue;
    const list = WITHSTOOD.find(([, word]) => word.test(name));
    if (list) {
      values.put(list[0], value.text, value);
      continue;
    }
    // Some creatures have more than one body ("HP (head) 15"): the first line is the creature's.
    const of = /^\([^)]*\)\s*/.exec(value.text)?.[0] ?? '';
    const key = name.toLowerCase();
    const { number, from, rest } = leading(cut(value, of.length));
    if (of) values.doubt(key);
    if (values.fields[key] !== undefined) beside.notes.push(`${name} ${value.text}`);
    else {
      putNumber(values, key, number, from);
      const broken = /^\(BT (\d+)\)/.exec(rest.text);
      if (broken) values.put('bt', Number(broken[1]), rest);
      const left = cut(rest, broken?.[0].length ?? 0);
      // "335 (fast healing 15)": brackets that name an ability say it as a comma would.
      const inside = /^\((\p{Ll}[^()]*)\)$/u.exec(left.text);
      putBeside(beside, name, inside ? cut(left, 1, left.text.length - 1) : left);
    }
  }
}
