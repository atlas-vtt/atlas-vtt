import { describe, expect, it } from 'vitest';
import { BAR_REACH_PX, barsAt, reachOf, shownMark, type BarBox } from '../../src/panels/zenBars';

const PANEL = { left: 100, top: 100, right: 700, bottom: 900 };
/** The header's parts: the top row, the panel's buttons over its right end, and the reader's bar under it, one bar. */
const TOP: BarBox = { name: 'header', left: 100, top: 100, right: 700, bottom: 148 };
const BUTTONS: BarBox = { name: 'header', left: 580, top: 112, right: 688, bottom: 140 };
const BAR: BarBox = { name: 'header', left: 100, top: 148, right: 700, bottom: 190 };
const SIDE: BarBox = { name: 'side', left: 100, top: 190, right: 380, bottom: 900 };
const BARS = [TOP, BUTTONS, BAR, SIDE];

describe('the bars a pointer finds in Zen mode', () => {
  it('reaches past the panel\'s edges a bar lies at, and nowhere inside the panel', () => {
    expect(reachOf(TOP, PANEL)).toEqual({ left: 100 - BAR_REACH_PX, top: 100 - BAR_REACH_PX, right: 700 + BAR_REACH_PX, bottom: 148 });
    expect(reachOf(BAR, PANEL)).toEqual({ left: 100 - BAR_REACH_PX, top: 148, right: 700 + BAR_REACH_PX, bottom: 190 });
    expect(reachOf(SIDE, PANEL)).toEqual({ left: 100 - BAR_REACH_PX, top: 190, right: 380, bottom: 900 + BAR_REACH_PX });
  });

  it('finds the one bar under the pointer, the header over either of its rows, none over the page alone', () => {
    expect(barsAt(400, 120, PANEL, BARS, false)).toEqual(['header']);
    expect(barsAt(620, 124, PANEL, BARS, false)).toEqual(['header']);
    expect(barsAt(400, 170, PANEL, BARS, false)).toEqual(['header']);
    expect(barsAt(200, 500, PANEL, BARS, false)).toEqual(['side']);
    expect(barsAt(500, 500, PANEL, BARS, false)).toEqual([]);
  });

  it('finds a bar from the map just past the panel\'s edge while the pointer moves, and only on the bar once it rests', () => {
    expect(barsAt(400, 100 - BAR_REACH_PX + 2, PANEL, BARS, false)).toEqual(['header']);
    expect(barsAt(90, 170, PANEL, BARS, false)).toEqual(['header']);
    expect(barsAt(400, 100 - BAR_REACH_PX - 2, PANEL, BARS, false)).toEqual([]);
    expect(barsAt(90, 500, PANEL, BARS, false)).toEqual(['side']);
    expect(barsAt(400, 100 - BAR_REACH_PX + 2, PANEL, BARS, true)).toEqual([]);
    expect(barsAt(90, 500, PANEL, BARS, true)).toEqual([]);
    expect(barsAt(400, 120, PANEL, BARS, true)).toEqual(['header']);
    expect(barsAt(400, 170, PANEL, BARS, true)).toEqual(['header']);
  });

  it('marks the bars shown in one order, each once, and none as empty', () => {
    expect(shownMark(['side', 'header', 'header', 'side'])).toBe('header side');
    expect(shownMark([])).toBe('');
  });
});
