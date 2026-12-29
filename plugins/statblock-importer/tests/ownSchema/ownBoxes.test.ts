import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import type { DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { fiveEBook } from '../scanJob/textBooks';
import { boxAround, openedBook, type OwnBook } from './ownBookSupport';

// The draft's autosave and the teacher time their writes on the window.
beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** A real book of `count` statblocks, open with none of them worked on, and where each is printed. */
async function opened(count = 6): Promise<{ readonly own: OwnBook; readonly drawn: readonly DrawnStatblock[] }> {
  const { bytes, drawn } = await fiveEBook(0, count);
  return { own: await openedBook(bytes), drawn };
}

const rectOf = (statblock: DrawnStatblock): Rect => boxAround(statblock).parts[0]?.rect ?? [0, 0, 0, 0];

/** The user draws `rect` on the page of `statblock`, and the book is read through it. */
async function box(own: OwnBook, { page }: DrawnStatblock, rect: Rect): Promise<string> {
  const id = own.extraction.frames.box({ page, rect });
  await own.read();
  return id ?? '';
}

/** Two printed under each other in one column. */
function pairOf(drawn: readonly DrawnStatblock[]): readonly [DrawnStatblock, DrawnStatblock] {
  const upper = drawn.find((each, at) => drawn[at + 1]?.page === each.page && Math.abs((drawn[at + 1]?.box[0] ?? 0) - each.box[0]) < 5);
  const lower = upper && drawn[drawn.indexOf(upper) + 1];
  if (!upper || !lower) throw new Error('No two statblocks stand under each other.');
  return [upper, lower];
}

describe('a box of the user\'s on a book read by its own print', () => {
  it('drawn over two statblocks holds the first, in that one\'s frame, and shows the second beside it, not ticked', async () => {
    const { own, drawn } = await opened();
    const [upper, lower] = pairOf(drawn);
    const [one, other] = [rectOf(upper), rectOf(lower)];
    const id = await box(own, upper, [one[0], one[1], one[2], other[3]]);
    const first = own.named(upper.name);
    expect([first.id, first.included, own.named(lower.name).included]).toEqual([id, true, false]);
    expect(first.rect[3]).toBeLessThan(other[1] + 5);
  });

  it('stays as it was drawn where it holds one, a little too large', async () => {
    const { own, drawn } = await opened();
    const [upper] = pairOf(drawn);
    const [x0, y0, x1, y1] = rectOf(upper);
    const rect: Rect = [x0 - 6, y0 - 3, x1 + 9, y1 + 4];
    const id = await box(own, upper, rect);
    expect(own.named(upper.name)).toMatchObject({ id, rect, boxed: true });
  });
});

describe('a statblock the user worked on without boxing it', () => {
  it('is read in the frame it has through every later step, and keeps what they typed', async () => {
    const { own, drawn } = await opened();
    const [upper, lower] = pairOf(drawn);
    const { id, rect } = own.named(lower.name);
    own.extraction.book.edit({ type: 'setField', id, key: 'speed', value: '5 ft.' });
    await box(own, upper, rectOf(upper));
    const { ac_printed: words = [] } = own.named(lower.name).regions ?? {};
    const [line] = words;
    if (!line) throw new Error('Its armour was read nowhere.');
    await own.extraction.teacher?.correct({ statblock: { parts: [{ page: lower.page, rect }] }, correction: { kind: 'role', role: 'armour', at: { page: lower.page, rects: [[line[0], line[1], line[0] + 0.08 * (line[2] - line[0]), line[3]]] } } });
    await own.read();
    expect(own.named(lower.name)).toMatchObject({ id, rect, fields: { speed: '5 ft.', ac: 11 + drawn.indexOf(lower) } });
    expect(own.draft().statblocks.filter((statblock) => statblock.fields.name === lower.name)).toHaveLength(1);
  });
});
