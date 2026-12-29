import { Ticker, UPDATE_PRIORITY } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FrameMoves } from '../../src/app/pixi/utils/FrameMoves';

/** A ticker that counts as running and ticks only when told to. */
function running(): Ticker {
  const ticker = new Ticker();
  ticker.started = true;
  return ticker;
}

// The frames of these tests come from `ticker.update` alone.
beforeEach(() => void vi.stubGlobal('requestAnimationFrame', () => 1).stubGlobal('cancelAnimationFrame', () => undefined));
afterEach(() => void vi.unstubAllGlobals());

describe('FrameMoves', () => {
  it('hands over the last of a frame\'s moves once, before the frame\'s other work', () => {
    const ticker = running();
    const order: string[] = [];
    ticker.add(() => { order.push('frame'); }, undefined, UPDATE_PRIORITY.HIGH);
    const moves = new FrameMoves<string>(() => ticker, (move) => order.push(move));
    moves.add('a');
    moves.add('b');
    expect(order).toEqual([]);
    const now = performance.now();
    ticker.update(now + 100);
    ticker.update(now + 200);
    expect(order).toEqual(['b', 'frame', 'frame']);
  });

  it('hands over the waiting move when the gesture ends, and nothing after it', () => {
    const ticker = running();
    const taken: string[] = [];
    const moves = new FrameMoves<string>(() => ticker, (move) => taken.push(move));
    moves.add('a');
    moves.flush();
    expect(taken).toEqual(['a']);
    moves.add('b');
    moves.clear();
    ticker.update(performance.now() + 100);
    expect(taken).toEqual(['a']);
  });

  it('hands a move over at once without a running ticker', () => {
    const taken: string[] = [];
    const moves = new FrameMoves<string>(() => undefined, (move) => taken.push(move));
    moves.add('a');
    expect(taken).toEqual(['a']);
  });
});
