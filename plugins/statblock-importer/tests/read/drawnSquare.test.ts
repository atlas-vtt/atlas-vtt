import { describe, expect, it } from 'vitest';
import { drawnSquare, squareLetGo } from '../../src/read/drawnSquare';

const page = { width: 600, height: 800 };

describe('a square drawn around where the drag began', () => {
  it('has its middle there and its circle under the pointer, whichever way the pointer went', () => {
    for (const to of [{ x: 350, y: 400 }, { x: 300, y: 350 }, { x: 270, y: 440 }]) {
      expect(drawnSquare({ x: 300, y: 400 }, to, page, false)).toEqual([250, 350, 350, 450]);
    }
  });

  it('moves inwards at the page\'s edge and keeps the size drawn', () => {
    expect(drawnSquare({ x: 580, y: 400 }, { x: 480, y: 400 }, page, false)).toEqual([400, 300, 600, 500]);
    expect(drawnSquare({ x: 10, y: 795 }, { x: 10, y: 695 }, page, false)).toEqual([0, 600, 200, 800]);
  });

  it('is never larger than the page', () => {
    expect(drawnSquare({ x: 300, y: 400 }, { x: 300, y: -900 }, page, false)).toEqual([0, 100, 600, 700]);
  });

  it('has a corner there when drawn from the corner', () => {
    expect(drawnSquare({ x: 300, y: 400 }, { x: 350, y: 420 }, page, true)).toEqual([300, 400, 350, 450]);
  });

  it('is none after a hand that slipped, as far as before for both ways', () => {
    const from = { x: 300, y: 400 };
    expect([squareLetGo(from, { x: 311, y: 400 }, page, false), squareLetGo(from, { x: 311, y: 400 }, page, true)]).toEqual([null, null]);
    expect([squareLetGo(from, { x: 312, y: 400 }, page, false), squareLetGo(from, { x: 312, y: 400 }, page, true)]).toEqual([[288, 388, 312, 412], [300, 400, 312, 412]]);
  });
});
