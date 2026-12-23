import { describe, expect, it } from 'vitest';
import { goneBack, goneForward, HISTORY_LIMIT, jumped, NO_HISTORY, type ReadingHistory, type ReadingPlace } from '../../src/read/readingHistory';

/** The way back through a book's jumps, as a browser keeps it. */

const at = (page: number, middle: ReadingPlace['middle'] = null): ReadingPlace => ({ page, middle });

describe('the way back through a book\'s jumps', () => {
  it('goes back across several hops to the very place of each, and forward again', () => {
    let history: ReadingHistory = jumped(NO_HISTORY, at(3, { x: 0.5, y: 0.8 }), 40);
    history = jumped(history, at(40), 120);
    const first = goneBack(history, at(120));
    const second = first && goneBack(first.history, first.place);
    const ahead = second && goneForward(second.history, second.place);
    expect([first?.place, second?.place, goneBack(second?.history ?? NO_HISTORY, at(3)), ahead?.place]).toEqual([at(40), at(3, { x: 0.5, y: 0.8 }), null, at(40)]);
  });

  it('drops the way forward at a new jump, keeps no place for a jump to the page in view, and keeps the last places only', () => {
    const back = goneBack(jumped(NO_HISTORY, at(1), 9), at(9));
    const fresh = jumped(back?.history ?? NO_HISTORY, at(1), 20);
    let long: ReadingHistory = NO_HISTORY;
    for (let page = 0; page < HISTORY_LIMIT + 10; page++) long = jumped(long, at(page), page + 1);
    expect([fresh.forward, jumped(NO_HISTORY, at(5), 5), long.back.length, long.back[0]?.page]).toEqual([[], NO_HISTORY, HISTORY_LIMIT, 10]);
  });
});
