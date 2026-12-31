import { overlapArea, rectArea, type Rect } from '../../src/geometry/rect';
import type { LayerLine } from '../../src/scan/scanTypes';
import { parseDoubt } from '../../src/scanJob/doubtKind';
import type { ReadStatblock, StatblockFields } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { BoxedStatblock, BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../../src/worker/protocol';

/**
 * A book no layout is known for, and a reading of it that behaves as the learner does there: a box gives the creature
 * printed there, and beside it comes a second record on the same ground, framed otherwise and read poorer, and every
 * other creature of the book, which the user drew no box around.
 */

export const SHA = 'd'.repeat(64);

interface Printed {
  readonly name: string;
  readonly page: number;
  readonly rect: Rect;
  readonly hp: number;
}

/** What the book prints: a wyrmling over a dragon on page 1, an owl beside them, a worm that starts on page 2 and a moth far on. */
export const PRINTED = {
  wyrmling: { name: 'Mire Wyrmling', page: 1, rect: [40, 40, 280, 400], hp: 51 },
  dragon: { name: 'Mire Dragon', page: 1, rect: [40, 420, 280, 760], hp: 136 },
  owl: { name: 'Gloom Owl', page: 1, rect: [320, 40, 560, 360], hp: 22 },
  worm: { name: 'Tunnel Worm', page: 2, rect: [320, 600, 560, 760], hp: 255 },
  moth: { name: 'Lamp Moth', page: 6, rect: [40, 40, 280, 300], hp: 3 },
} as const satisfies Record<string, Printed>;

/** A box drawn by hand around what stands at `rect`. */
export const around = ([x0, y0, x1, y1]: Rect): Rect => [x0 - 4, y0 - 4, x1 + 4, y1 + 4];

/** Letters are half as wide as they are high; every word with its box. */
function line(text: string, x: number, y: number): LayerLine {
  const words = [...text.matchAll(/\S+/g)].map((word) => ({ text: word[0], x0: x + 5 * word.index, x1: x + 5 * (word.index + word[0].length), y0: y, y1: y + 10, top: y, bottom: y + 10 }));
  return { text, words, x0: x, x1: x + 5 * text.length, y0: y, y1: y + 10 };
}

/** What stands on `page`: each creature's name and hit points at its top. */
export function linesOn(page: number): LayerLine[] {
  const set = Object.values<Printed>(PRINTED).filter((each) => each.page === page);
  return set.flatMap(({ name, hp, rect: [x, y] }) => [line(name, x + 4, y + 4), line(`Hit Points ${hp}`, x + 4, y + 18)]);
}

export function read(id: string, { parts }: BoxedStatblock, fields: StatblockFields): ReadStatblock {
  const [first, ...rest] = parts;
  if (!first) throw new Error('A statblock stands somewhere.');
  const further = rest.map(({ page, rect }) => ({ page, rect }));
  const name = linesOn(first.page).find(({ text, x0, y0 }) => text === fields.name && x0 >= first.rect[0] && x0 < first.rect[2] && y0 >= first.rect[1] && y0 < first.rect[3]);
  return { id, page: first.page, rect: first.rect, ...(further.length > 0 ? { furtherParts: further } : {}), fields, doubts: [], ...(name ? { regions: { name: [[name.x0, name.y0, name.x1, name.y1]] } } : {}) };
}

/** The creature printed where a box is drawn, by the ground they share. */
function printedIn({ parts }: BoxedStatblock): Printed | null {
  const [first] = parts;
  const shared = (each: Printed): number => (first && each.page === first.page ? overlapArea(first.rect, each.rect) / rectArea(each.rect) : 0);
  const best = Object.values(PRINTED).reduce<Printed | null>((most, each) => (shared(each) > (most ? shared(most) : 0) ? each : most), null);
  return best && shared(best) > 0.2 ? best : null;
}

/** The number the words pointed at last say the hit points are, and where. */
function pointedHp(teaching: BookTeaching): { readonly on: BoxPart | undefined; readonly hp: number } | null {
  const fix = (teaching.fixes ?? []).findLast((each) => each.key === 'hp' && each.value.kind === 'region');
  return fix?.value.kind === 'region' ? { on: fix.statblock.parts[0], hp: Number(fix.value.words.map(({ text }) => text).join('')) } : null;
}

/** One step of teaching. Hit points pointed at carry to every statblock but the one they were pointed at on, as a rule for the book would. */
export function taught(teaching: BookTeaching): TeachReply {
  const boxes = teaching.boxes.map((box) => ({ box, printed: printedIn(box) }));
  const pointed = pointedHp(teaching);
  const hp = (own: number, { parts: [first] }: BoxedStatblock): number => {
    if (!pointed) return own;
    return first && pointed.on?.page === first.page && pointed.on.rect.join() === first.rect.join() ? pointed.hp : own + 1000;
  };
  const taken = new Set(boxes.map((each) => each.printed));
  const found: { frame: BoxedStatblock; of?: string; fields: StatblockFields }[] = [
    ...boxes.map(({ box, printed }) => ({ frame: box, ...(box.id === undefined ? {} : { of: box.id }), fields: printed ? { name: printed.name, hp: hp(printed.hp, box), traits: 'whole', ...(box.parts.length > 1 ? { more: box.parts.length } : {}) } : {} })),
    // The learner's second record of a boxed creature: a little lower, and without its traits.
    ...boxes.flatMap(({ printed }) => (printed ? [{ frame: { parts: [{ page: printed.page, rect: [printed.rect[0], printed.rect[1] + 0.4 * (printed.rect[3] - printed.rect[1]), printed.rect[2], printed.rect[3] + 20] as const }] }, fields: { name: printed.name, hp: printed.hp } }] : [])),
    // Once one is boxed the others set like it are found by their names.
    ...(boxes.length > 0 ? Object.values(PRINTED).filter((each) => !taken.has(each)) : []).map((each) => ({ frame: { parts: [each] }, fields: { name: each.name, hp: hp(each.hp, { parts: [each] }), traits: 'whole' } })),
  ];
  const statblocks = found.map(({ frame, of, fields }, at) => ({ ...read(`statblock-${at}`, { parts: frame.parts.map(({ page, rect }) => ({ page, rect })) }, fields), ...(of === undefined ? {} : { of }) }));
  const fixes = (teaching.fixes ?? []).map((_fix, at) => ({ fix: at, reach: 'kind' as const, contradicts: [] }));
  return { learning: { candidates: found.map(({ frame }) => ({ ...frame, certainty: 1 })), next: null, settled: true }, fixes, values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks }, skipped: [] };
}

/** The same reading, unsure of the hit points of statblock `name` until they were pointed at or found right. */
export function unsureOf(name: string): (teaching: BookTeaching) => TeachReply {
  return (teaching) => {
    const reply = taught(teaching);
    const sure = teaching.fixes?.some(({ key }) => key === 'hp') ?? false;
    const statblocks = reply.read.statblocks.map((statblock) => (statblock.fields.name === name && !sure ? { ...statblock, doubts: [parseDoubt('field-check:hp')] } : statblock));
    return { ...reply, read: { ...reply.read, statblocks } };
  };
}
