import { describe, expect, it } from 'vitest';
import type { Text } from 'pixi.js';
import { ValueDelta } from '../../../src/app/pixi/token-renderer/hud/ValueDelta';
import { manualTicker } from '../../mocks/manualTicker';

function delta(): { shown: ValueDelta; advance: (ms: number) => void; stepping: () => number; text: () => Text } {
  const { ticker, advance } = manualTicker();
  const still = ticker.count;
  const shown = new ValueDelta(ticker, () => 0.5, () => 40);
  return { shown, advance, stepping: () => ticker.count - still, text: () => shown.view.children[0] as Text };
}

describe('the number a change of hit points leaves over a token', () => {
  it('says what was lost or won with its sign, in the colour of each', () => {
    const { shown, text } = delta();
    shown.add(-7, true);
    expect(text().text).toBe('\u22127');
    const hurt = text().style.fill;
    shown.add(3, false);
    expect(text().text).toBe('+3');
    expect(text().style.fill).not.toBe(hurt);
    shown.destroy();
  });

  it('adds blows in quick succession up, and starts over once the first is gone', () => {
    const { shown, text, advance } = delta();
    shown.add(-3, true);
    advance(300);
    shown.add(-4, true);
    expect(text().text).toBe('\u22127');
    advance(1000);
    shown.add(-2, true);
    expect(text().text).toBe('\u22122');
    shown.destroy();
  });

  it('rises over the head at one size on screen and is gone within a second, stepping no more', () => {
    const { shown, advance, stepping } = delta();
    shown.add(-7, true);
    const start = shown.view.position.y;
    expect(start).toBeLessThan(-40);
    advance(300);
    expect(shown.view.position.y).toBeLessThan(start);
    expect(shown.view.scale.x).toBeCloseTo(0.5);
    advance(700);
    expect(shown.view.visible).toBe(false);
    expect(stepping()).toBe(0);
    shown.destroy();
  });

  it('says nothing for no change, or where nothing moves', () => {
    const { shown } = delta();
    shown.add(0, true);
    expect(shown.view.visible).toBe(false);
    const still = new ValueDelta(null, () => 1, () => 0);
    still.add(-7, true);
    expect(still.view.visible).toBe(false);
    shown.destroy();
    still.destroy();
  });
});
