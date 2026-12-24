import type { Rect, ScanFlag } from '../scanTypes';
import type { ReadLine } from './lines';
import { Looks } from './looks';
import { distance, squash } from './textDistance';

/** The sections of a statblock, in the order the books print them. */
export const SECTIONS = ['traits', 'actions', 'bonus_actions', 'reactions', 'legendary_actions'] as const;
export type Section = (typeof SECTIONS)[number];

const HEADINGS: readonly (readonly [string, Section])[] = [
  ['TRAITS', 'traits'], ['ACTIONS', 'actions'], ['BONUSACTIONS', 'bonus_actions'], ['REACTIONS', 'reactions'], ['LEGENDARYACTIONS', 'legendary_actions'],
];

/** A heading in a statblock's body; `section` is null while the heading could not be read. */
export interface HeadingItem {
  readonly kind: 'heading';
  readonly section: Section | null;
  /** Where a heading that could not be read stands, in pixels of the page raster: its line across the column, or the gap it must stand in. */
  readonly place?: Rect;
}

export interface LineItem {
  readonly kind: 'line';
  readonly line: ReadLine;
}

export type BodyItem = HeadingItem | LineItem;

/** The line that opens the legendary actions, under their heading or in place of an unread one. */
export const LEGENDARY_INTRO = /^Legendary Action Uses/i;

/** The section a line is the heading of, a misread letter in five allowed; null for any other line. */
export function headingOf(text: string): Section | null {
  const letters = squash(text);
  if (letters.length < 5 || letters.length > 18 || /[.,:]\s/.test(text) || /\d/.test(text)) return null;
  let best: { off: number; section: Section } | null = null;
  for (const [heading, section] of HEADINGS) {
    const off = distance(letters, heading);
    if (off <= Math.max(1, Math.floor(heading.length / 5)) && (!best || off < best.off)) best = { off, section };
  }
  return best?.section ?? null;
}

/** The section a line begins with the heading of, in its first two words or its first: a speck may follow a heading on its line. */
export function leadingHeading(text: string): Section | null {
  const words = text.split(' ');
  return headingOf(words.slice(0, 2).join(' ')) ?? headingOf(words[0] ?? '');
}

function sectionAt(items: readonly BodyItem[], index: number): Section | null {
  const item = items[index];
  return item?.kind === 'heading' ? item.section : null;
}

/** The text under a heading, down to the next heading. */
function textUnder(items: readonly BodyItem[], heading: number): string {
  const out: string[] = [];
  for (let i = heading + 1; i < items.length; i++) {
    const item = items[i];
    if (!item || item.kind === 'heading') break;
    out.push(item.line.text);
  }
  return out.join(' ');
}

/**
 * The section a second look at a heading's place read: what two of its pictures agree on, or what
 * one reads where it is the section the heading was taken for anyway. Null where no picture reads a
 * heading, or two read different ones: a look that read "ACTIONS" of "BONUS ACTIONS" must not settle it.
 */
export function sectionSeen(look: string | null, inferred: Section | undefined): Section | null {
  const read = (look ?? '').split('\n').map((reading) => headingOf(reading) ?? leadingHeading(reading)).filter((section) => section !== null);
  const [first] = read;
  if (first === undefined || read.some((section) => section !== first)) return null;
  return read.length >= 2 || first === inferred ? first : null;
}

/**
 * Gives every heading that could not be read its section, from the order sections come in and what
 * stands under it. Headings are settled top to bottom, so one counts as known for those below it.
 * A second look at the heading's place, read as a single line above its rule, makes the section
 * known where it reads one (`sectionSeen`): then no flag says it was inferred.
 */
export function resolveHeadings(body: readonly BodyItem[], looks: Looks = new Looks()): { items: BodyItem[]; flags: ScanFlag[] } {
  const items = [...body];
  const flags: ScanFlag[] = [];
  const heads = items.flatMap((item, index) => (item.kind === 'heading' ? [index] : []));
  heads.forEach((index, n) => {
    if (sectionAt(items, index)) return;
    const unread = items[index];
    const look = looks.at(unread?.kind === 'heading' ? unread.place ?? null : null, 'heading');
    const before = heads.slice(0, n).map((head) => sectionAt(items, head)).filter((section) => section !== null).at(-1);
    const after = heads.slice(n + 1).map((head) => sectionAt(items, head)).find((section) => section !== null);
    const from = before ? SECTIONS.indexOf(before) + 1 : 0;
    const to = after ? SECTIONS.indexOf(after) : SECTIONS.length;
    const open: readonly Section[] = SECTIONS.slice(from, Math.max(from + 1, to));
    const text = textUnder(items, index);
    const firstOfAfter = heads.find((head) => sectionAt(items, head) === after);
    const unknownLater = heads.slice(n + 1).filter((head) => !sectionAt(items, head) && (!after || (firstOfAfter !== undefined && head < firstOfAfter))).length;
    const legendary = LEGENDARY_INTRO.test(text);
    let pick: Section | undefined;
    if (legendary && open.includes('legendary_actions')) pick = 'legendary_actions';
    else if (/\bTrigger:/.test(text) && open.includes('reactions')) pick = 'reactions';
    else if (open.includes('traits') && (open.length === 1 || unknownLater > 0 || !open.includes('actions') || !/Attack Roll:|Multiattack/.test(text))) {
      pick = open.includes('actions') && !unknownLater && after !== 'actions' && to > 1 ? 'actions' : 'traits';
    } else pick = open.find((section) => section !== 'traits') ?? open[0];
    if (!before && !after && unknownLater === 0 && open.includes('actions') && !legendary) pick = 'actions';
    if (!before && after === 'actions') pick = 'traits';
    const seen = sectionSeen(look(), pick);
    if (seen) {
      items[index] = { kind: 'heading', section: seen };
      return;
    }
    if (!pick) {
      flags.push('heading-unresolved');
      return;
    }
    items[index] = { kind: 'heading', section: pick };
    flags.push(`heading-inferred:${pick}`);
  });
  return { items, flags };
}
