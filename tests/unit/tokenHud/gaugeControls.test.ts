// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Container } from 'pixi.js';
import { GaugeControls, type GaugeControlsHost, type GaugeStep } from '../../../src/app/pixi/token-renderer/hud/GaugeControls';
import { ResourceBarHitArea } from '../../../src/app/pixi/ResourceBarHitArea';
import type { ResourceSlot } from '../../../src/app/pixi/token-renderer/resources/ResourceStack';
import { wheelSlot } from '../../../src/app/pixi/token-renderer/resources/wheelGeometry';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';

const HP = { key: 'hp', color: '#cc3333' };
const HOPE = { key: 'hope', color: '#e0b040' };
const BAR: ResourceSlot = { key: 'hp', kind: 'bar', left: -28, top: 10, width: 56, height: 11 };

let restoreGraphics: () => void;
let controls: GaugeControls;
beforeEach(() => { restoreGraphics = stubJsdomGraphics(); });
afterEach(() => { controls.destroy(); restoreGraphics(); });

/** The controls of a token with a bar and a wheel, worked by a host that changes nothing of it. */
function made(more: Partial<GaugeControlsHost> = {}): { stepped: GaugeStep[]; pressed: string[] } {
  const [stepped, pressed]: [GaugeStep[], string[]] = [[], []];
  controls = new GaugeControls({
    slots: () => [BAR, wheelSlot('hope', 2)], anchors: () => ({ below: { x: 0, y: 31 }, right: { x: 60, y: 50 }, left: { x: -60, y: 50 }, wheelScale: 1, open: 0.5 }),
    panel: () => ({ box: { x: -40, y: 6, width: 80, height: 30 } }), finger: () => false, zoom: () => 1, viewWidth: () => 800, nameOf: () => null,
    stepped: (step) => stepped.push(step), pressed: ({ key }) => pressed.push(key), grounded: () => undefined, ...more,
  });
  controls.layOut([HP, HOPE]);
  return { stepped, pressed };
}
const ground = (): Container => controls.below.children.find(({ label }) => label === 'hudGround')!;

describe('the controls of a token\'s gauges, whoever works them', () => {
  it('say what was pressed and change nothing themselves', () => {
    const { stepped } = made();
    for (const { button } of controls.steps()) button.emit('pointerdown', {} as never);
    expect(stepped.map(({ resource, by }) => [resource, by])).toEqual([['hp', -1], ['hp', 1], ['hope', -1], ['hope', 1]]);
  });

  it('show a hand over a gauge only where a press on it does something; elsewhere it is the panel\'s', () => {
    const { pressed } = made();
    const gauge = (): Container => controls.below.children.find((child) => child instanceof ResourceBarHitArea)!;
    gauge().emit('pointerdown', {} as never);
    expect([gauge().cursor, pressed]).toEqual(['pointer', ['hp']]);
    controls.destroy();
    const grounded = vi.fn();
    made({ pressed: null, grounded });
    gauge().emit('pointerdown', {} as never);
    expect([gauge().cursor, grounded.mock.calls.length]).toEqual(['default', 1]);
  });

  it('are only those of the gauges asked for, and a wheel\'s not under a finger, which cannot point at it', () => {
    made({ finger: () => true });
    expect(controls.steps().map(({ resource }) => resource)).toEqual(['hp', 'hp']);
    controls.layOut([]);
    expect(controls.steps()).toEqual([]);
  });

  it('stand where the token UI has its anchors, as far there as its panel', () => {
    made();
    expect(controls.followAnchors()).toBe(0.5);
    expect([controls.below.y, controls.beside.x, controls.leftOf.x]).toEqual([31, 60, -60]);
  });

  it('take the pointer all over the panel, or only where the host says so: its buttons always do', () => {
    made();
    expect(ground().hitArea!.contains(0, 20)).toBe(true);
    controls.destroy();
    const covers = vi.fn(({ x }: { readonly x: number }) => x > 0);
    made({ covers });
    expect([ground().hitArea!.contains(-10, 20), ground().hitArea!.contains(10, 20), ground().hitArea!.contains(60, 20)]).toEqual([false, true, false]);
    expect(controls.steps().every(({ button }) => button.hitArea!.contains(0, 0))).toBe(true);
  });
});
