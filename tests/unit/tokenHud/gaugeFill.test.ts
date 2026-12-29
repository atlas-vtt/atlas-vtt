import { describe, expect, it, vi } from 'vitest';
import { GaugeFill, type GaugeReading } from '../../../src/app/pixi/token-renderer/resources/GaugeFill';
import { canvasBadgeColors } from '../../../src/app/pixi/utils/canvasBadgeColors';
import { manualTicker } from '../../mocks/manualTicker';

const GREEN = 0x22c55e;
const RED = 0xef4444;
/** The light of a change: a page without a theme is a light one, where it darkens. */
const LIGHT = canvasBadgeColors().stroke;
const bar = (share: number, more: Partial<GaugeReading> = {}): GaugeReading => ({ share, color: GREEN, lost: RED, points: false, ...more });

interface Part { from: number; to: number; color: number; alpha: number; thickness?: number }

function gauge(): { fill: GaugeFill; advance: (ms: number) => void; stepping: () => number; painted: () => Part[]; shells: () => Array<{ from: number; to: number; alpha: number }>; beats: number[] } {
  const { ticker, advance } = manualTicker();
  const still = ticker.count;
  let parts: Part[] = [];
  let empties: Array<{ from: number; to: number; alpha: number }> = [];
  const beats: number[] = [];
  const fill = new GaugeFill((_g, from, to, color, alpha, thickness) => parts.push({ from, to, color, alpha, ...(thickness !== undefined && { thickness }) }), (_g, from, to, _color, alpha) => empties.push({ from, to, alpha }), ticker, (beat) => beats.push(beat));
  const read = <T,>(list: () => T): T => {
    parts = [];
    empties = [];
    fill.repaint();
    return list();
  };
  return { fill, advance, stepping: () => ticker.count - still, painted: () => read(() => parts), shells: () => read(() => empties), beats };
}
/** How far the fill itself reaches: the solid part from the gauge's start. */
const reach = (parts: Part[]): number => Math.max(0, ...parts.filter(({ from, alpha }) => from === 0 && alpha === 1).map(({ to }) => to));
/** What stands past the fill: the part just lost. */
const past = (parts: Part[]): Part | undefined => parts.find(({ from, to }) => from >= reach(parts) && to > from);

describe('a resource gauge that changes', () => {
  it('shows its first reading at once, still', () => {
    const { fill, painted, stepping } = gauge();
    fill.set(bar(0.5), true);
    expect(painted()).toEqual([{ from: 0, to: 0.5, color: GREEN, alpha: 1 }]);
    expect(stepping()).toBe(0);
  });

  it('is down to a loss at once, in extent and colour, so it never says another thing than its number', () => {
    const { fill, painted } = gauge();
    fill.set(bar(0.8), true);
    fill.set(bar(0.2, { color: RED }), true);
    expect(painted()).toContainEqual({ from: 0, to: 0.2, color: RED, alpha: 1 });
    expect(reach(painted())).toBe(0.2);
  });

  it('keeps what was lost clear of a number across the gauge: no line through it, no white behind it', () => {
    const lossOf = (numbered: number): Part => {
      const { fill, painted } = gauge();
      fill.numbered = numbered;
      fill.set(bar(0.8), true);
      fill.set(bar(0.2), true);
      return past(painted())!;
    };
    expect(lossOf(0).thickness).toBeLessThan(0.5);
    const across = lossOf(1);
    expect(across.thickness).toBe(1);
    // Nearer to the colour lost than to white from the first frame
    const green = (across.color >> 8) & 0xff;
    expect(green).toBeLessThan((0xff + ((RED >> 8) & 0xff)) / 2);
  });

  it('flashes what was lost, holds it for a beat, then closes it up and rests', () => {
    const { fill, painted, advance, stepping } = gauge();
    fill.set(bar(0.8), true);
    fill.set(bar(0.2), true);
    const flash = past(painted())!;
    expect(flash.to).toBe(0.8);
    advance(150);
    expect(past(painted())!.to).toBeCloseTo(0.8);
    expect(past(painted())!.alpha).toBeLessThan(flash.alpha);
    advance(250);
    expect(past(painted())!.to).toBeLessThan(0.8);
    expect(past(painted())!.to).toBeGreaterThan(0.2);
    advance(1500);
    expect(painted()).toEqual([{ from: 0, to: 0.2, color: GREEN, alpha: 1 }]);
    expect(stepping()).toBe(0);
  });

  it('draws what was lost as a thin line past a gap, so what is left is the only full part', () => {
    const { fill, painted } = gauge();
    fill.set(bar(0.8), true);
    fill.set(bar(0), true);
    expect(painted()).toHaveLength(1);
    expect(painted()[0]).toMatchObject({ from: 0, to: 0.8 });
    expect(painted()[0]!.thickness).toBeLessThan(0.5);
    fill.set(bar(0.8), false);
    fill.set(bar(0.3), true);
    expect(past(painted())!.from).toBeGreaterThan(0.3);
  });

  it('keeps all of a volley of blows in sight as one lost part', () => {
    const { fill, painted, advance } = gauge();
    fill.set(bar(0.9), true);
    fill.set(bar(0.6), true);
    advance(100);
    fill.set(bar(0.3), true);
    advance(150);
    // Held again from the last blow on
    expect(past(painted())!.to).toBeCloseTo(0.9);
  });

  it('is up to a gain at once, in extent and colour, while a light runs over what was won', () => {
    const { fill, painted, advance } = gauge();
    fill.set(bar(0.2, { color: RED }), true);
    fill.set(bar(0.8), true);
    const lit = (): number => Math.max(...painted().filter(({ color, to }) => color === LIGHT && to > 0.2).map(({ to }) => to), 0.2);
    expect(painted()[0]).toEqual({ from: 0, to: 0.8, color: GREEN, alpha: 1 });
    expect(lit()).toBeCloseTo(0.2);
    let previous = 0.2;
    for (let frame = 0; frame < 8; frame++) {
      advance(16);
      expect(reach(painted())).toBe(0.8);
      expect(lit()).toBeGreaterThan(previous);
      previous = lit();
    }
    advance(1500);
    expect(painted()).toEqual([{ from: 0, to: 0.8, color: GREEN, alpha: 1 }]);
  });

  it('takes a second gain up from where the light has come, and after a rest lights the next one only', () => {
    const { fill, painted, advance } = gauge();
    fill.set(bar(0.2), true);
    fill.set(bar(0.6), true);
    advance(100);
    const front = (): number => Math.max(...painted().filter(({ color }) => color === LIGHT).map(({ from }) => from));
    const underway = front();
    fill.set(bar(0.8), true);
    expect(front()).toBeCloseTo(underway);
    advance(2000);
    fill.set(bar(0.9), true);
    advance(32);
    const lit = painted().filter(({ color }) => color === LIGHT);
    expect(Math.min(...lit.map(({ from }) => from))).toBeCloseTo(0.8);
  });

  it('drops the light of a gain at the next blow', () => {
    const { fill, painted, advance } = gauge();
    fill.set(bar(0.2), true);
    fill.set(bar(0.8), true);
    advance(60);
    fill.set(bar(0.5), true);
    expect(reach(painted())).toBe(0.5);
    expect(painted()).toHaveLength(2);
    expect(past(painted())!.to).toBe(0.8);
  });

  it('puts a lost point out where it stood, and lights a won one at once', () => {
    const { fill, painted, shells, advance } = gauge();
    const points = (count: number): GaugeReading => bar(count / 4, { points: true });
    fill.set(points(3), true);
    fill.set(points(2), true);
    expect(shells()).toEqual([{ from: 0.5, to: 0.75, alpha: 1 }]);
    advance(200);
    const [shell] = shells();
    expect(shell).toMatchObject({ from: 0.5, to: 0.75 });
    expect(shell!.alpha).toBeLessThan(1);
    advance(1500);
    expect(shells()).toEqual([]);
    fill.set(points(4), true);
    expect(reach(painted())).toBe(1);
    // On a light theme it darkens for a moment: white would empty it
    expect(painted()).toContainEqual(expect.objectContaining({ from: 0.5, to: 1, color: canvasBadgeColors().stroke }));
  });

  it('gives the number one beat per change, that ends at rest', () => {
    const { fill, advance, beats } = gauge();
    fill.set(bar(0.5), true);
    fill.set(bar(0.5, { color: RED }), true);
    expect(beats).toEqual([]);
    fill.set(bar(0.4), true);
    expect(beats).toEqual([1]);
    advance(1500);
    expect(beats.at(-1)).toBe(0);
    expect(beats).toEqual([...beats].sort((a, b) => b - a));
  });

  it('jumps without a word when nothing may move', () => {
    const { fill, painted, stepping, beats } = gauge();
    fill.set(bar(1), true);
    fill.set(bar(0.6), true);
    fill.set(bar(0.3), false);
    expect(painted()).toEqual([{ from: 0, to: 0.3, color: GREEN, alpha: 1 }]);
    expect(stepping()).toBe(0);
    expect(beats.at(-1)).toBe(0);
  });

  it('ends in its mark where it has one, which leaves even a sliver most of its colour', () => {
    const { fill, painted } = gauge();
    const MARK = 0x171717;
    fill.set(bar(0.5, { endMark: MARK }), true);
    const mark = (): Part => painted().find(({ color }) => color === MARK)!;
    expect(mark().to).toBe(0.5);
    fill.set(bar(0.01, { endMark: MARK }), false);
    expect(mark().from).toBeGreaterThan(0.006);
    // A full gauge has no end to mark
    fill.set(bar(1, { endMark: MARK }), false);
    expect(mark()).toBeUndefined();
  });

  it('is empty for a value that is no number, and full for one over its maximum', () => {
    const paint = vi.fn();
    const fill = new GaugeFill(paint, vi.fn(), null);
    fill.set(bar(Number.NaN), true);
    expect(paint).not.toHaveBeenCalled();
    fill.set(bar(3), true);
    expect(paint).toHaveBeenLastCalledWith(fill.view, 0, 1, GREEN, 1);
  });

  it('comes to rest without a number beside it to beat, too', () => {
    const { ticker, advance } = manualTicker();
    const still = ticker.count;
    const fill = new GaugeFill(() => undefined, () => undefined, ticker);
    for (const share of [0.8, 0.3, 0.6]) fill.set(bar(share), true);
    expect(ticker.count).toBe(still + 1);
    for (let i = 0; i < 180; i++) advance(16);
    expect(ticker.count).toBe(still);
  });

  it('stops stepping once it is gone', () => {
    const { fill, stepping } = gauge();
    fill.set(bar(1), true);
    fill.set(bar(0.5), true);
    expect(stepping()).toBe(1);
    fill.destroy();
    expect(stepping()).toBe(0);
  });
});
