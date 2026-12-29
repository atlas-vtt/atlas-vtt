import { overlapArea, rectArea, type Rect } from '../../src/geometry/rect';
import type { ReadStatblock, StatblockFields } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { BoxedStatblock, Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../../src/worker/protocol';

/**
 * A book no layout is known for, and a reading of it that behaves as the learner does there: untouched it finds pieces
 * that run from the end of one creature into the next, a box gives the creature printed there, and beside it comes a
 * second record on the same ground, framed otherwise and read poorer; it asks about a creature on a far page.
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

/** The pieces the reading finds untouched: from the middle of the wyrmling into the dragon, and the owl's lower half. */
export const PIECES: readonly Printed[] = [
  { name: 'Actions', page: 1, rect: [40, 260, 280, 700], hp: 136 },
  { name: 'Reactions', page: 1, rect: [320, 200, 560, 360], hp: 22 },
];

const MOTH: Candidate = { parts: [{ page: PRINTED.moth.page, rect: PRINTED.moth.rect }], certainty: 0.5 };

export function read(id: string, { parts }: BoxedStatblock, fields: StatblockFields): ReadStatblock {
  const [first, ...rest] = parts;
  if (!first) throw new Error('A statblock stands somewhere.');
  const further = rest.map(({ page, rect }) => ({ page, rect }));
  return { id, page: first.page, rect: first.rect, ...(further.length > 0 ? { furtherParts: further } : {}), fields, doubts: [] };
}

/** The creature printed where a box is drawn, by the ground they share. */
function printedIn({ parts }: BoxedStatblock): Printed | null {
  const [first] = parts;
  const shared = (each: Printed): number => (first && each.page === first.page ? overlapArea(first.rect, each.rect) / rectArea(each.rect) : 0);
  const best = Object.values(PRINTED).reduce<Printed | null>((most, each) => (shared(each) > (most ? shared(most) : 0) ? each : most), null);
  return best && shared(best) > 0.2 ? best : null;
}

/** One step of teaching. Every fix of hit points by typing carries to every statblock but the one it was made on, as a rule for the book would. */
export function taught(teaching: BookTeaching): TeachReply {
  const boxes = teaching.boxes.map((box) => ({ box, printed: printedIn(box) }));
  const refused = teaching.answers.some((answer) => answer.verdict === 'no');
  const typed = (teaching.fixes ?? []).findLast((fix) => fix.key === 'hp' && fix.value.kind === 'typed');
  const hp = (own: number, frame: BoxedStatblock): number => {
    const on = typed?.statblock.parts[0];
    const [first] = frame.parts;
    if (!typed || typed.value.kind !== 'typed') return own;
    return on && first && on.page === first.page && on.rect.join() === first.rect.join() ? Number(typed.value.text) : own + 1000;
  };
  const taken = new Set(boxes.map((each) => each.printed));
  const found: { frame: BoxedStatblock; fields: StatblockFields }[] = [
    ...boxes.map(({ box, printed }) => ({ frame: box, fields: printed ? { name: printed.name, hp: hp(printed.hp, box), traits: 'whole', ...(box.parts.length > 1 ? { more: box.parts.length } : {}) } : {} })),
    // The learner's second record of a boxed creature: a little lower, and without its traits.
    ...boxes.flatMap(({ printed }) => (printed ? [{ frame: { parts: [{ page: printed.page, rect: [printed.rect[0], printed.rect[1] + 0.4 * (printed.rect[3] - printed.rect[1]), printed.rect[2], printed.rect[3] + 20] as const }] }, fields: { name: printed.name, hp: printed.hp } }] : [])),
    // Once one is boxed the others set like it are found by their names, and the pieces are no more.
    ...(boxes.length > 0 ? Object.values(PRINTED).filter((each) => !taken.has(each) && !(refused && each === PRINTED.moth)).map((each) => ({ frame: { parts: [each] }, fields: { name: each.name, hp: hp(each.hp, { parts: [each] }), traits: 'whole' } })) : PIECES.map((each) => ({ frame: { parts: [each] }, fields: { name: each.name, hp: hp(each.hp, { parts: [each] }) } }))),
  ];
  const statblocks = found.map(({ frame, fields }, at) => read(`statblock-${at}`, { parts: frame.parts.map(({ page, rect }) => ({ page, rect })) }, fields));
  const asks = boxes.length > 0 && !teaching.answers.length;
  const fixes = (teaching.fixes ?? []).map((_fix, at) => ({ fix: at, reach: 'kind' as const, contradicts: [] }));
  return { learning: { candidates: found.map(({ frame }) => ({ ...frame, certainty: 1 })), next: asks ? MOTH : null, settled: !asks }, fixes, values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks }, skipped: [] };
}
