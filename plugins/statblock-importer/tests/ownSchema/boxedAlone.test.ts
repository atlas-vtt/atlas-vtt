import { beforeAll, describe, expect, it, vi } from 'vitest';
import { boxesOf } from '../../src/scanJob/book/ground';
import { shownDoubts } from '../../src/scanJob/book/doubts';
import { offersOf } from '../../src/scanJob/book/offers';
import type { DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { read } from './flowSupport';
import { boxAround, openedBook, type OwnBook } from './ownBookSupport';
import { partedBook } from './partedBook';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

async function opened(): Promise<{ readonly own: OwnBook; readonly of: (name: string) => DrawnStatblock }> {
  const { bytes, drawn } = await partedBook();
  const own = await openedBook(bytes);
  await read(own);
  return { own, of: (name) => {
    const found = drawn.find((each) => each.name === name);
    if (!found) throw new Error(`"${name}" is not printed.`);
    return found;
  } };
}

/** The user draws a box round what is drawn at `place`, and the book is read. */
async function box(own: OwnBook, place: Omit<DrawnStatblock, 'name'>): Promise<string> {
  const [part] = boxAround({ name: '', ...place }).parts;
  const id = part && own.extraction.frames.box(part);
  await read(own);
  return id ?? '';
}

const at = (own: OwnBook, id: string) => {
  const found = own.draft().statblocks.find((each) => each.id === id);
  if (!found) throw new Error('The statblock is gone.');
  return found;
};
const said = (own: OwnBook, id: string): string => JSON.stringify(at(own, id).fields);

describe.each([['in the next column', 'Ash Beetle', 'smell 50 ft.'], ['on the next page', 'Salt Spider', 'smell 80 ft.']])('a box round the first part of a statblock that goes on %s', (_where, name, further) => {
  it('holds that part alone, and offers the other', async () => {
    const { own, of } = await opened();
    const place = of(name);
    const id = await box(own, place);
    const statblock = at(own, id);
    expect([boxesOf(statblock).parts.length, statblock.page, statblock.fields.name]).toEqual([1, place.page, name]);
    expect(said(own, id)).not.toContain(further);
    const [offer, ...more] = offersOf(statblock, own.draft().statblocks);
    expect([offer?.page, offer?.before, more.length]).toEqual([place.rest?.page, undefined, 0]);
    expect(offer?.rect[1]).toBeLessThan((place.rest?.box[1] ?? 0) + 4);
  });

  it('takes the other in one step once it is asked to, and gives it back in one', async () => {
    const { own, of } = await opened();
    const id = await box(own, of(name));
    const before = said(own, id);
    const [offer] = offersOf(at(own, id), own.draft().statblocks);
    if (offer) own.extraction.frames.takeOffer(id, offer);
    await read(own);
    expect(said(own, id)).toContain(further);
    expect([boxesOf(at(own, id)).parts.length, offersOf(at(own, id), own.draft().statblocks)]).toEqual([2, []]);
    own.extraction.history.undo();
    await read(own);
    expect([said(own, id), offersOf(at(own, id), own.draft().statblocks)]).toEqual([before, [offer]]);
  });
});

describe('a box round the last part of a statblock that begins elsewhere', () => {
  it('takes no name from there, and begins there once that is asked for', async () => {
    const { own, of } = await opened();
    const { rest, page } = of('Salt Spider');
    if (!rest) throw new Error('It does not break.');
    const id = await box(own, rest);
    expect([at(own, id).page, said(own, id).includes('Salt Spider')]).toEqual([rest.page, false]);
    const [offer] = offersOf(at(own, id), own.draft().statblocks);
    expect([offer?.page, offer?.before]).toEqual([page, true]);
    if (offer) own.extraction.frames.takeOffer(id, offer);
    await read(own);
    expect([at(own, id).fields.name, boxesOf(at(own, id)).parts.map((part) => part.page)]).toEqual(['Salt Spider', [page, rest.page]]);
  });
});

describe('a box over two statblocks', () => {
  const saysTwo = (own: OwnBook, id: string): boolean => shownDoubts(at(own, id)).some(({ kind }) => kind === 'box-of-two');

  it('says that there may be two in it', async () => {
    const { own, of } = await opened();
    const [one, other] = [of('Bog Hound'), of('Mire Toad')];
    const [a, b] = [one.box, other.box];
    const id = await box(own, { page: one.page, box: [a[0], Math.min(a[1], b[1]), b[2], Math.max(a[3], b[3])] });
    expect(saysTwo(own, id)).toBe(true);
  });

  it('says nothing of a box over one', async () => {
    const { own, of } = await opened();
    expect(saysTwo(own, await box(own, of('Bog Hound')))).toBe(false);
  });
});
