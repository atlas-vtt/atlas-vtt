// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import 'pixi.js/events';
import { Container, EventBoundary, FederatedPointerEvent, type Rectangle, Text } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { ResourceBarHitArea } from '../../../src/app/pixi/ResourceBarHitArea';
import { SELECTED_TOKEN_UI_SCREEN_SCALE } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { TokenControlsUI } from '../../../src/app/pixi/TokenControlsUI';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { AMMO, HP, STRESS, wireControls } from '../../mocks/resourceFixtures';

const hero: Character = { id: 'hero', kind: 'character', name: '', imagePath: 'hero.png', x: 0, y: 0,
  resources: { hp: { current: 7, max: 10 }, stress: { current: 3, max: 6 }, ammo: { current: 4, max: 6 } } };

let restoreGraphics: () => void;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
});
afterEach(() => { restoreGraphics(); vi.useRealTimers(); });

function mount(): { wheel: ResourceBarHitArea; bar: ResourceBarHitArea; litOf: (gauge: ResourceBarHitArea) => boolean; plus: Container; send: (target: Container, type: 'pointerover' | 'pointerout' | 'pointerdown') => void; said: () => string | null; lit: () => boolean; destroy: () => void } {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, 'wheel-hover');
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { hero } } });
  const viewport = Object.assign(new Container(), { options: { events: { domElement: document.body.createEl('canvas') } } }) as Viewport;
  const controls = new TokenControlsUI(viewport, store);
  wireControls(controls, store, [HP, STRESS, AMMO]);
  controls.show('hero', 0, 0, 62, 1);
  const everything = (node: Container): Container[] => node.children.flatMap((child) => [child, ...everything(child)]);
  const gauges = everything(controls.getContainer()).filter((part): part is ResourceBarHitArea => part instanceof ResourceBarHitArea);
  const [bar, wheel] = [gauges[0]!, gauges.at(-1)!];
  const litOf = (gauge: ResourceBarHitArea): boolean => gauge.context.instructions.some(({ data }) => (data as { style: { alpha: number } }).style.alpha > 0);
  const plus = wheel.parent!.children[wheel.parent!.children.indexOf(wheel) + 2]!;
  return {
    wheel, bar, plus, litOf, destroy: () => { controls.destroy(); viewport.destroy(); },
    send: (target, type) => { target.emit(type, new FederatedPointerEvent(new EventBoundary(viewport))); },
    said: () => {
      const chip = everything(controls.getContainer()).find(({ label, visible }) => label === 'hintChip' && visible);
      return chip?.children.find((child): child is Text => child instanceof Text)?.text ?? null;
    },
    lit: () => litOf(wheel),
  };
}

describe('a wheel and its buttons under the pointer', () => {
  it('stay one lit and named place on the way from the wheel to its +, and while that is pressed', () => {
    const { wheel, plus, send, said, lit, destroy } = mount();
    send(wheel, 'pointerover');
    expect(said()).toBeNull();
    vi.advanceTimersByTime(200);
    expect(said()).toBe('Ammo  4 / 6');
    send(wheel, 'pointerout');
    vi.advanceTimersByTime(100);
    send(plus, 'pointerover');
    vi.advanceTimersByTime(1000);
    expect([said(), lit()]).toEqual(['Ammo  4 / 6', true]);
    send(plus, 'pointerdown');
    expect([said(), lit()]).toEqual(['Ammo  5 / 6', true]);
    destroy();
  });

  it('let go together, a moment after the pointer left them', () => {
    const { wheel, plus, send, said, lit, destroy } = mount();
    send(wheel, 'pointerover');
    vi.advanceTimersByTime(300);
    send(wheel, 'pointerout');
    vi.advanceTimersByTime(100);
    expect([said(), lit(), plus.alpha]).toEqual(['Ammo  4 / 6', true, 1]);
    vi.advanceTimersByTime(600);
    expect([said(), lit(), plus.alpha]).toEqual([null, false, 0]);
    destroy();
  });

  it('are each taken in 24 screen pixels, without one reaching into the other', () => {
    const { wheel, plus, destroy } = mount();
    const minus = wheel.parent!.children[wheel.parent!.children.indexOf(plus) - 1]!;
    const areas = [plus, minus].map((button) => {
      const { x, y, width, height } = button.hitArea as Rectangle;
      expect(Math.min(width, height) * SELECTED_TOKEN_UI_SCREEN_SCALE).toBeGreaterThanOrEqual(24);
      expect(Math.abs(x + width / 2)).toBeCloseTo(0);
      return { top: button.position.y + y, bottom: button.position.y + y + height };
    });
    expect(areas[0]!.bottom).toBeLessThanOrEqual(areas[1]!.top + 1e-6);
    destroy();
  });

  it('are not named when the pointer only brushes them', () => {
    const { wheel, send, said, lit, destroy } = mount();
    send(wheel, 'pointerover');
    vi.advanceTimersByTime(60);
    send(wheel, 'pointerout');
    for (let passed = 0; passed < 400; passed += 20) {
      vi.advanceTimersByTime(20);
      expect(said()).toBeNull();
    }
    expect(lit()).toBe(false);
    destroy();
  });

  it('give way to the editor once the wheel is pressed', () => {
    const { wheel, plus, send, said, destroy } = mount();
    send(wheel, 'pointerover');
    vi.advanceTimersByTime(300);
    expect(plus.alpha).toBe(1);
    const event = new FederatedPointerEvent(new EventBoundary(wheel));
    event.nativeEvent = new MouseEvent('pointerdown', { cancelable: true });
    wheel.emit('pointerdown', event);
    expect([said(), plus.alpha]).toEqual([null, 0]);
    expect(document.querySelector('.atlas-token-value-editor')).not.toBeNull();
    destroy();
  });
});

describe('a bar and its buttons under the pointer', () => {
  it('are one place too: on its + the row is lit at once and named, through presses, until another gauge takes over', () => {
    const { wheel, bar, send, said, litOf, destroy } = mount();
    const plus = bar.parent!.children[bar.parent!.children.indexOf(bar) + 2]!;
    expect(plus.alpha).toBe(1);
    send(plus, 'pointerover');
    expect(litOf(bar)).toBe(true);
    vi.advanceTimersByTime(200);
    expect(said()).toBe('HP');
    send(plus, 'pointerdown');
    expect([said(), litOf(bar)]).toEqual(['HP', true]);
    send(plus, 'pointerout');
    send(wheel, 'pointerover');
    expect([litOf(bar), litOf(wheel), plus.alpha]).toEqual([false, true, 1]);
    destroy();
  });
});
