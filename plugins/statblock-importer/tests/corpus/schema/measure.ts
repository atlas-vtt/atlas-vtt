import type { SchemaBlock, SchemaItem } from '../../../src/bookSchema/schemaTypes';
import { similarity } from '../sameValue';
import type { Atom } from './truthAtoms';

/**
 * How much of a statblock's truth stands in a reading as a value of its own, template or none.
 * `own`: the value of one item, or of one declared part of it, with the label the book prints;
 * `mislabelled`: a value of its own under another label; `within`: whole inside one item's value;
 * `buried`: somewhere in the text; `lost`. An item or part answers for one atom only, so an output that
 * says everything everywhere gains nothing, and `loss` charges what is said twice.
 */

export type Capture = 'own' | 'mislabelled' | 'within' | 'buried' | 'lost';

export interface AtomResult {
  readonly atom: Atom;
  readonly capture: Capture;
  /** The property of the item that answers. */
  readonly property: string | null;
  /** The reading says something else under this very label, or this value under a wrong one, and no doubt marks it. */
  readonly silent: boolean;
  /** Right, and doubted all the same. */
  readonly falseDoubt: boolean;
  /** What stands there instead, for the notes. */
  readonly shown: string;
}

const DASH = /[\u2010-\u2015\u2212]/g;

export function plain(text: string): string {
  return text.normalize('NFKC').replace(DASH, '-').replace(/[\u2018\u2019\u201b]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[*_\u00ad]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Without spaces and closing marks: what a value is compared by. */
export function tight(text: string): string {
  return plain(text).replace(/\s+/g, '').replace(/^[.,;:\u2022|]+|[.,;:\u2022|]+$/g, '');
}

const LONG = 60;

export function same(truth: string, read: string): boolean {
  const a = tight(truth);
  const b = tight(read);
  if (a === b) return true;
  if (/^-?\d+(\.\d+)?$/.test(a)) return b.replace(/^\+/, '').replace(/,/g, '') === a || b.replace(/(?<=^\d+)(st|nd|rd|th)$/, '') === a;
  return a.length > LONG && similarity(plain(truth), plain(read)) >= 0.9;
}

export function sameLabel(a: string, b: string): boolean {
  const key = (text: string): string => plain(text).replace(/[^\p{L}\p{N}#]+/gu, '');
  return key(a) === key(b);
}

/** "Str" is the printed form of "strength". */
function sameOwn(truth: string, read: string): boolean {
  if (sameLabel(truth, read)) return true;
  const a = tight(truth);
  const b = tight(read);
  return b.length >= 3 && a.startsWith(b) && !/\s/.test(read.trim());
}

interface Slot {
  readonly item: SchemaItem;
  readonly label: string | null;
  readonly value: string;
  readonly whole: boolean;
  taken: boolean;
}

function slotsOf(block: SchemaBlock): Slot[] {
  return block.items.flatMap((item): Slot[] => [
    { item, label: item.label, value: item.value, whole: true, taken: false },
    ...(item.label ? [{ item, label: null, value: `${item.label} ${item.value}`, whole: true, taken: false }] : []),
    ...item.parts.map((part) => ({ item, label: part.label, value: part.value, whole: false, taken: false })),
  ]);
}

function labelRight(atom: Atom, slot: Slot): boolean {
  // A save printed as the third number under "Dex" is the pair's value under the pair's own name.
  if (atom.kind === 'pair' && !slot.whole && slot.label === null && slot.item.label !== null && atom.labels?.includes(null) === true) return atom.own !== null && sameOwn(atom.own, slot.item.label);
  if (atom.kind === 'pair') return atom.own !== null && slot.label !== null && sameOwn(atom.own, slot.label) && (atom.labels === undefined || atom.labels.some((label) => (label === null ? true : slot.item.label !== null && sameLabel(label, slot.item.label))));
  if (atom.kind === 'entry') return atom.own !== null && slot.label !== null && sameLabel(atom.own, slot.label);
  if (atom.labels === undefined) return true;
  if (slot.item.heading !== null && atom.labels.some((each) => each !== null && sameLabel(each, slot.item.heading ?? ''))) return true;
  const label = slot.whole ? slot.label : slot.label ?? slot.item.label;
  return atom.labels.some((each) => (each === null ? label === null || slot.item.kind === 'entry' : label !== null && (sameLabel(each, label) || (slot.item.label !== null && sameLabel(each, slot.item.label)))));
}

/** The atoms of one accepted reading of a key against the slots still free. */
function captures(atoms: readonly Atom[], slots: readonly Slot[], block: SchemaBlock, everything: string): { results: AtomResult[]; taken: Slot[] } {
  const taken = new Set<Slot>();
  const results = atoms.map((atom): AtomResult => {
    const fits = (slot: Slot): boolean => {
      if (slot.taken || taken.has(slot)) return false;
      if (atom.kind === 'name') return slot.item.kind === 'name' && atom.values.some((value) => same(value, slot.value));
      if (slot.item.kind === 'heading') return false;
      return atom.values.some((value) => same(value, slot.value));
    };
    const all = slots.filter(fits);
    const right = all.find((slot) => labelRight(atom, slot));
    const named = slots.find((slot) => slot.label !== null && atom.kind !== 'name' && atom.labels?.[0] !== null && (atom.labels || atom.own) && labelRight(atom, slot));
    const answer = right ?? (atom.kind === 'entry' || atom.kind === 'pair' || atom.kind === 'score' ? undefined : all[0]);
    if (answer) {
      taken.add(answer);
      return { atom, capture: right ? 'own' : 'mislabelled', property: `${answer.item.property}${answer.whole ? '' : '/'}`, silent: !right && answer.label !== null && answer.item.doubt === null, falseDoubt: right !== undefined && answer.item.doubt !== null, shown: `${answer.label ?? '-'} = ${answer.value}` };
    }
    const wrongName = atom.kind === 'name' ? slots.find((slot) => slot.item.kind === 'name') : undefined;
    const silent = (named !== undefined && named.item.doubt === null) || (wrongName !== undefined && wrongName.item.doubt === null);
    const shown = named ? `${named.label ?? '-'} = ${named.value}` : wrongName ? `name = ${wrongName.value}` : '';
    const spelled = atom.values.map((value) => tight(atom.kind === 'entry' || atom.kind === 'pair' ? `${atom.own ?? ''}${value}` : value)).filter(Boolean);
    const inside = block.items.some((item) => item.kind !== 'text' && item.kind !== 'heading' && spelled.some((value) => (/^[\d+-]+$/.test(value) ? new RegExp(`(?<![\\d])${value.replace(/[+-]/g, '\\$&')}(?![\\d])`).test(plain(item.value)) : tight(`${item.label ?? ''}${item.value}`).includes(value))));
    const somewhere = spelled.some((value) => everything.includes(value));
    return { atom, capture: inside ? 'within' : somewhere ? 'buried' : 'lost', property: null, silent, falseDoubt: false, shown };
  });
  return { results, taken: [...taken] };
}

/** Every key's atoms in the reading that serves it best; keys with printed labels choose first. */
export function scoreBlock(truth: readonly (readonly (readonly Atom[])[])[], block: SchemaBlock): AtomResult[] {
  const slots = slotsOf(block);
  const everything = tight(block.items.map((item) => `${item.label ?? ''} ${item.value}`).join(' '));
  const order = truth.map((readings, at) => ({ readings, at, loose: readings[0]?.[0]?.labels?.[0] === null })).sort((a, b) => Number(a.loose) - Number(b.loose) || a.at - b.at);
  const out: AtomResult[][] = [];
  for (const { readings, at } of order) {
    const tried = readings.map((atoms) => captures(atoms, slots, block, everything));
    const share = (results: readonly AtomResult[]): number => results.filter((result) => result.capture === 'own').length / Math.max(1, results.length);
    const best = tried.sort((a, b) => share(b.results) - share(a.results))[0];
    for (const slot of best?.taken ?? []) {
      slot.taken = true;
      // An item answers once, as printed or with its label; its parts are pieces of the same words.
      for (const other of slots) if (other.item === slot.item && (slot.whole || other.whole)) other.taken = true;
    }
    out[at] = best?.results ?? [];
  }
  return out.flat();
}

export interface Loss {
  readonly printed: number;
  readonly lost: number;
  readonly twice: number;
  /** Words printed side by side on one line, and those of them the output keeps side by side. */
  readonly neighbours: number;
  readonly kept: number;
}

const letters = (text: string): string => plain(text).replace(/[^\p{L}\p{N}]+/gu, '');

function counted(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const char of letters(text)) counts.set(char, (counts.get(char) ?? 0) + 1);
  return counts;
}

/** `lines`: the page's own words inside the frame, line by line, from the PDF rather than from our layout. */
export function lossOf(lines: readonly (readonly string[])[], block: SchemaBlock): Loss {
  const text = block.items.map((item) => `${item.label ?? ''} ${item.value}`).join(' ');
  const printed = counted(lines.flat().join(' '));
  const said = counted(text);
  let lost = 0;
  let twice = 0;
  for (const char of new Set([...printed.keys(), ...said.keys()])) {
    const difference = (printed.get(char) ?? 0) - (said.get(char) ?? 0);
    if (difference > 0) lost += difference;
    else twice -= difference;
  }
  const flow = letters(text);
  let neighbours = 0;
  let kept = 0;
  for (const line of lines) {
    for (let at = 0; at + 1 < line.length; at++) {
      const pair = letters(`${line[at] ?? ''}${line[at + 1] ?? ''}`);
      if (pair.length < 4) continue;
      neighbours++;
      if (flow.includes(pair)) kept++;
    }
  }
  return { printed: [...printed.values()].reduce((sum, count) => sum + count, 0), lost, twice, neighbours, kept };
}
