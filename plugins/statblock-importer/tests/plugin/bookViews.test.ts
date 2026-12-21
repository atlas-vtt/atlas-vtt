import { describe, expect, it } from 'vitest';
import { BookViewsRegister } from '../../src/plugin/bookViewRegister';
import { freeView, MOST_VIEWS, viewKey, viewOf } from '../../src/plugin/bookViews';

/** A book's views: their names, the number a new one takes, which is the book's, and which was used last. */

const SHA = 'a'.repeat(64);

describe('a book\'s views', () => {
  it('are named by the book\'s hash, a further one with its number, and read back', () => {
    expect([viewKey(SHA), viewKey(SHA, 2), viewOf(viewKey(SHA, 3)), viewOf(SHA), freeView([1, 2]), freeView([1, 2, 3]), MOST_VIEWS]).toEqual([SHA, `${SHA}~2`, { sha256: SHA, number: 3 }, { sha256: SHA, number: 1 }, 3, null, 3]);
  });

  it('make the first shown the book\'s, hand that to the open view of the lowest number as it closes, and go to the one used last', () => {
    const views = new BookViewsRegister();
    const first = views.opened(viewKey(SHA));
    const second = views.opened(views.next(SHA) ?? '');
    const third = views.opened(views.next(SHA) ?? '');
    const full = views.next(SHA);
    views.used(viewKey(SHA, 2));
    const used = views.target(SHA);
    const names = [views.shownNumber(viewKey(SHA)), views.shownNumber(viewKey(SHA, 3))];
    views.closed(viewKey(SHA));
    expect([first.keepsBook, second.keepsBook, third.keepsBook, full, used, names]).toEqual([true, true, false, null, viewKey(SHA, 2), [null, 3]]);
  });

  it('give the book\'s card the book\'s own view once the others are gone, and show no number for a view alone', () => {
    const views = new BookViewsRegister();
    views.opened(viewKey(SHA));
    views.opened(viewKey(SHA, 2));
    views.closed(viewKey(SHA, 2));
    views.closed(viewKey(SHA));
    const again = views.opened(viewKey(SHA, 2));
    expect([views.target(SHA), again.keepsBook, views.shownNumber(viewKey(SHA, 2))]).toEqual([viewKey(SHA, 2), true, null]);
  });

  it('keep the promoted book view unnumbered and number a new view taking slot 1', () => {
    const views = new BookViewsRegister();
    views.opened(viewKey(SHA));
    views.opened(viewKey(SHA, 2));
    views.closed(viewKey(SHA));
    const fresh = views.next(SHA) ?? '';
    const role = views.opened(fresh);
    const third = views.opened(views.next(SHA) ?? '');
    expect([fresh, role.keepsBook, third.keepsBook, views.shownNumber(viewKey(SHA, 2)), views.shownNumber(fresh), views.shownNumber(third.key)]).toEqual([SHA, false, false, null, 2, 3]);
  });
});
