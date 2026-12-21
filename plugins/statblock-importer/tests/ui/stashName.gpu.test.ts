import { afterEach, beforeAll, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { stage } from '../support/flightStage';

/**
 * The open stash with books in two columns, in the real panel layer and the importer's stylesheet: a book's name, shown
 * as the book is hovered or focused, lies on the book itself and covers no other book, in either column.
 */

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const overlaps = (a: DOMRect, b: DOMRect): boolean => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
const inside = (inner: DOMRect, outer: DOMRect): boolean => inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5 && inner.top >= outer.top - 0.5 && inner.bottom <= outer.bottom + 0.5;

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

it('names a hovered book on its own cover, over no other book, in every column of the open stash', async () => {
  const at = stage({ x: 560, y: 90, width: 800, height: 820 }, false);
  await at.pictures.decode(at.covers.light, document);
  await at.pictures.decode(at.covers.dark, document);
  for (let book = 0; book < 8; book++) {
    at.layer.open(at.book(`The long-named book number ${book}`, book % 2 ? at.covers.dark : at.covers.light)).stash();
    await wait(650);
  }
  document.querySelector<HTMLButtonElement>('.asi-stash__heap')!.click();
  await wait(900);
  const cards = [...document.querySelectorAll<HTMLElement>('.asi-stash__card')];
  const columns = new Set(cards.map((card) => Math.round(card.getBoundingClientRect().left)));
  expect(columns.size, 'the open stash has two columns').toBe(2);
  for (const card of cards) {
    card.querySelector<HTMLButtonElement>('.asi-stash__face')!.focus();
    const label = card.querySelector('.asi-stash__label')!;
    const shown = label.getBoundingClientRect();
    const own = card.getBoundingClientRect();
    expect(shown.width * shown.height, 'the name shows').toBeGreaterThan(0);
    expect(inside(shown, own), `the name ${JSON.stringify(shown)} lies on its own book ${JSON.stringify(own)}`).toBe(true);
    const covered = cards.filter((other) => other !== card && overlaps(shown, other.getBoundingClientRect()) && getComputedStyle(other).zIndex > getComputedStyle(card).zIndex);
    expect(covered, 'books lying over the name').toEqual([]);
    const over = cards.filter((other) => other !== card && overlaps(shown, other.getBoundingClientRect()) && !overlaps(own, other.getBoundingClientRect()));
    expect(over, 'books the name lies over').toEqual([]);
  }
});

it('lifts the books of the open stash off a map with a shadow under each, and none on the heap beyond its own', async () => {
  const at = stage({ x: 560, y: 90, width: 800, height: 820 }, false);
  await at.pictures.decode(at.covers.light, document);
  await at.pictures.decode(at.covers.dark, document);
  for (let book = 0; book < 4; book++) {
    at.layer.open(at.book(`Book ${book}`, book % 2 ? at.covers.dark : at.covers.light)).stash();
    await wait(650);
  }
  const shadow = (): number => getComputedStyle(document.querySelector('.asi-stash__face')!).boxShadow.split(/,(?![^(]*\))/).length;
  const closed = shadow();
  document.querySelector<HTMLButtonElement>('.asi-stash__heap')!.click();
  await wait(900);
  expect([closed, shadow()]).toEqual([3, 4]);
  await page.screenshot({ path: '__screenshots__/stash-open.png' });
});
