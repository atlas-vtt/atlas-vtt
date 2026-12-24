// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import 'pixi.js/events';
import { Container, EventBoundary, FederatedPointerEvent, Graphics, Point, Text } from 'pixi.js';
import { ResourceBarHitArea } from '../../src/app/pixi/ResourceBarHitArea';
import type { Viewport } from 'pixi-viewport';
import { TokenUIRenderer } from '../../src/app/pixi/TokenUIRenderer';
import { TokenControlsUI } from '../../src/app/pixi/TokenControlsUI';
import { ResourceBarLabel, RESOURCE_NUMBER_GAP } from '../../src/app/pixi/ResourceBarLabel';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { barDimensions } from '../../src/app/styles/designTokens';
import { GAUGE_LOOK } from '../../src/app/pixi/token-renderer/resources/gaugeLook';
import { HP, STRESS, wireControls } from '../mocks/resourceFixtures';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

const DEFINITIONS = [HP, STRESS];

const hero: Character = { id: 'hero', kind: 'character', name: '', imagePath: 'hero.png', x: 0, y: 0,
  resources: { hp: { current: 1, max: 50 }, stress: { current: 1, max: 50 } } };

function setup() {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, 'resource-bars');
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: 70 },
    tokenSettings: { ...store.getState().tokenSettings, hiddenResources: [] },
    objects: { ...store.getState().objects, tokens: { hero } } });
  return store;
}

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

/** The UI drawn below the token, laid out from the token's bottom edge. */
const belowToken = (ui: TokenUIRenderer): Container => ui.getContainer().children[0] as Container;
/** One container per drawn bar: its rim, its groove, its fill, the marks of its points and its label. */
const barViews = (ui: TokenUIRenderer): Container[] => (belowToken(ui).children.find((c) => c.zIndex === 10) as Container).children as Container[];
const tokenUI = (): TokenUIRenderer => {
  const ui = new TokenUIRenderer(setup());
  ui.resourceDefsProvider = () => DEFINITIONS;
  return ui;
};

describe('resources hidden on a map', () => {
  it('leaves no slots for controls once every bar is hidden', () => {
    stubJsdomGraphics();
    const store = setup();
    const ui = new TokenUIRenderer(store);
    ui.resourceDefsProvider = () => DEFINITIONS;
    try {
      ui.update(hero, 70);
      expect(ui.getResourceSlots()).toHaveLength(2);
      store.setState({ tokenSettings: { ...store.getState().tokenSettings, hiddenResources: ['hp', 'stress'] } });
      ui.update(hero, 70);
      expect(ui.getResourceSlots()).toEqual([]);
    } finally { ui.destroy(); }
  });

  it('hides each resource on its own, as the two old switches did', () => {
    stubJsdomGraphics();
    const store = setup();
    const ui = new TokenUIRenderer(store);
    ui.resourceDefsProvider = () => DEFINITIONS;
    try {
      store.setState({ tokenSettings: { ...store.getState().tokenSettings, hiddenResources: ['hp'] } });
      ui.update(hero, 70);
      // The bar that stays moves up to the first place, as before
      expect(ui.getResourceSlots().map((slot) => [slot.key, slot.top])).toEqual([['stress', 2]]);
    } finally { ui.destroy(); }
  });
});

describe('resource fill geometry', () => {
  it('refreshes a bar when only its maximum changes', () => {
    stubJsdomGraphics();
    const ui = tokenUI();
    try {
      ui.update(hero, 70);
      ui.update({ ...hero, resources: { ...hero.resources, stress: { current: 1, max: 100 } } }, 70);
      const labels = barViews(ui).flatMap((bar) => bar.children.find((part) => part instanceof ResourceBarLabel)!.children).filter((c): c is Text => c instanceof Text && c.label === 'resource-max').map(c => c.text);
      expect(labels).toContain('100');
    } finally { ui.destroy(); }
  });

  it.each([0, 1])('fills resource %i no further than its share, however little that is', (index) => {
    stubJsdomGraphics();
    const ui = tokenUI();
    try {
      ui.update(hero, 70);
      const fill = barViews(ui)[index]!.children[2] as Graphics;
      const { left, width, height } = ui.getResourceSlots()[index]!;
      const { rim } = GAUGE_LOOK;
      const share = (width - 2 * rim) / 50;
      expect(fill.containsPoint(new Point(left + rim + share / 2, height / 2))).toBe(true);
      expect(fill.containsPoint(new Point(left + rim + share + 0.1, height / 2))).toBe(false);
    } finally { ui.destroy(); }
  });

  it('divides a bar into its points only where they are few enough to count', () => {
    stubJsdomGraphics();
    const ui = tokenUI();
    /** The gaps between points, each drawn from both edges of the bar, and the dots in the spent ones. */
    const marks = (): number[] => barViews(ui).map((bar) => (bar.children[3] as Graphics).context.instructions.length);
    try {
      ui.update({ ...hero, resources: { hp: { current: 3, max: 50 }, stress: { current: 1, max: 6 } } }, 70);
      expect(marks()).toEqual([0, 2 * 5 + 5]);
      ui.update({ ...hero, resources: { hp: { current: 1, max: 1 }, stress: { current: 1, max: 9 } } }, 70);
      expect(marks()).toEqual([0, 0]);
    } finally { ui.destroy(); }
  });
});

describe('the numbers of a bar', () => {
  it('stand in the middle of the bar itself while its token is selected, and not at all at rest', () => {
    const restore = stubJsdomGraphics();
    const ui = tokenUI();
    const label = (): Container => barViews(ui)[0]!.children[4] as Container;
    try {
      ui.update(hero, 70);
      expect(label().alpha).toBe(0);
      vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
      ui.setSelectionState(true);
      expect(label().alpha).toBe(1);
      const [bar] = ui.getResourceSlots();
      expect(barViews(ui)[0]!.position.y + label().position.y).toBeCloseTo(bar!.top + bar!.height / 2);
    } finally {
      ui.destroy();
      restore();
    }
  });
});

describe('resource label layout', () => {
  it('anchors both numbers against the central slash', () => {
    const label = new ResourceBarLabel();
    try {
      const [current, separator, max] = label.children as Text[];
      // Text metrics need a canvas, so check the anchoring that keeps each number flush to the slash.
      expect([current.anchor.x, current.position.x]).toEqual([1, -RESOURCE_NUMBER_GAP]);
      expect([separator.anchor.x, separator.position.x]).toEqual([0.5, 0]);
      expect([max.anchor.x, max.position.x]).toEqual([0, RESOURCE_NUMBER_GAP]);
      expect(RESOURCE_NUMBER_GAP).toBeLessThan(barDimensions.token.width / 8);
    } finally { label.destroy({ children: true }); }
  });
});

describe('resource value popover editing', () => {
  function mount() {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const canvas = document.body.createEl('canvas');
    canvas.tabIndex = 0;
    const viewport = Object.assign(new Container(), { options: { events: { domElement: canvas } } }) as Viewport;
    const store = setup();
    const controls = new TokenControlsUI(viewport, store);
    wireControls(controls, store, DEFINITIONS);
    controls.show('hero', 0, 0, 70, 1);
    // Bars' controls hang from the anchor on the token's bottom edge, the container's first child
    const bars = (controls.getContainer().children[0] as Container).children.filter((c): c is ResourceBarHitArea => c instanceof ResourceBarHitArea);
    const click = (index: number, x = 0): void => {
      const target = bars[index]!;
      const event = new FederatedPointerEvent(new EventBoundary(viewport));
      event.nativeEvent = new MouseEvent('pointerdown', { cancelable: true });
      event.global.copyFrom(target.toGlobal({ x, y: 7 + index * 12 }));
      target.emit('pointerdown', event);
      // Model the browser's default canvas focus after pointerdown listeners finish.
      if (!event.nativeEvent.defaultPrevented) canvas.focus();
    };
    const inputs = (): HTMLInputElement[] => Array.from(document.querySelectorAll<HTMLInputElement>('.atlas-token-value-editor__input'));
    const key = (target: Element, key: string, init: KeyboardEventInit = {}): void => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    };
    const token = (): Character => store.getState().objects.tokens.hero as Character;
    return { store, controls, viewport, canvas, bars, click, inputs, key, token };
  }

  it('shows the whole bar as a pointer target and highlights it on hover', async () => {
    const { bars, controls, viewport } = mount();
    try {
      const [hpBar] = bars;
      expect(hpBar!.cursor).toBe('pointer');
      expect(hpBar!.containsPoint(new Point(-30, 7))).toBe(true);
      expect(hpBar!.containsPoint(new Point(30, 7))).toBe(true);
      expect(hpBar!.containsPoint(new Point(0, 1))).toBe(false);
      // The target is there but not seen until the pointer lights it.
      const lines = (): number => hpBar!.context.instructions.filter(({ action }) => action === 'stroke').length;
      expect((hpBar!.context.instructions[0]!.data as { style: { alpha: number } }).style.alpha).toBe(0);
      expect(lines()).toBe(0);
      hpBar!.emit('pointerover');
      expect(lines()).toBe(1);
      hpBar!.emit('pointerout');
      // It stays lit for the way to its buttons
      await vi.waitFor(() => expect(lines()).toBe(0));
    } finally { controls.destroy(); viewport.destroy(); }
  });

  it.each([0, 1])('opens a two-field popover below resource bar %i and focuses the current value', (index) => {
    const { click, inputs, controls, viewport, bars } = mount();
    try {
      click(index, 20);
      const popover = document.querySelector<HTMLElement>('.atlas-token-value-editor')!;
      expect(popover.getAttribute('aria-label')).toBe(`Edit ${index === 0 ? 'HP' : 'Stress'}`);
      const [current, max] = inputs();
      expect(current!.value).toBe('1');
      expect(max!.value).toBe('50');
      expect(document.activeElement).toBe(current);
      const barBottom = bars[index]!.toGlobal({ x: 0, y: 12 + index * 12 }).y;
      expect(parseFloat(popover.style.top)).toBeGreaterThan(barBottom);
      expect(parseFloat(popover.style.left)).toBeGreaterThanOrEqual(8);
    } finally { controls.destroy(); viewport.destroy(); }
  });

  it('applies both values on Enter and records a maximum override', () => {
    const { click, inputs, key, token, controls, viewport } = mount();
    try {
      click(0);
      const [current, max] = inputs();
      current!.value = '7';
      max!.value = '60';
      key(max!, 'Enter');
      expect(token().resources?.hp).toEqual({ current: 7, max: 60 });
      expect(token().overriddenMax).toEqual(['hp']);
      expect(document.querySelector('.atlas-token-value-editor')).toBeNull();

      click(1);
      inputs()[0]!.value = '+3';
      key(inputs()[0]!, 'Enter');
      expect(token().resources?.stress).toEqual({ current: 4, max: 50 });
      expect(token().overriddenMax).toEqual(['hp']);
    } finally { controls.destroy(); viewport.destroy(); }
  });

  it('steps the focused value with the arrow keys', () => {
    const { click, inputs, key, controls, viewport } = mount();
    try {
      click(0);
      const [current] = inputs();
      key(current!, 'ArrowUp');
      key(current!, 'ArrowUp', { shiftKey: true });
      expect(current!.value).toBe('12');
      key(current!, 'ArrowDown');
      expect(current!.value).toBe('11');
    } finally { controls.destroy(); viewport.destroy(); }
  });

  it('keeps the popover open with the bad field marked when a value is invalid', () => {
    const { click, inputs, key, token, controls, viewport } = mount();
    try {
      click(0);
      const [current, max] = inputs();
      max!.value = '0';
      key(current!, 'Enter');
      expect(document.querySelector('.atlas-token-value-editor')).not.toBeNull();
      expect(max!.hasAttribute('aria-invalid')).toBe(true);
      const said = (): string | undefined => document.querySelector('.atlas-token-value-editor__hint')?.textContent ?? undefined;
      expect(said()).toBe('A number like 30 or −7');
      expect(document.activeElement).toBe(max);
      expect(token().resources?.hp).toEqual({ current: 1, max: 50 });
      // Typing on takes the refusal back
      max!.value = '60';
      max!.dispatchEvent(new Event('input', { bubbles: true }));
      expect(max!.hasAttribute('aria-invalid')).toBe(false);
      expect(said()).toBe('Set 30 · Change −7 or +5');
    } finally { controls.destroy(); viewport.destroy(); }
  });

  it('discards on Escape and commits edited values when clicking outside', () => {
    const { click, inputs, key, token, controls, viewport, canvas } = mount();
    try {
      click(0);
      inputs()[0]!.value = '9';
      key(inputs()[0]!, 'Escape');
      expect(document.querySelector('.atlas-token-value-editor')).toBeNull();
      expect(token().resources?.hp?.current).toBe(1);

      click(0);
      inputs()[0]!.value = '9';
      canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      expect(document.querySelector('.atlas-token-value-editor')).toBeNull();
      expect(token().resources?.hp?.current).toBe(9);
    } finally { controls.destroy(); viewport.destroy(); }
  });

  it('follows the bar while the viewport moves and closes when the token is deselected', () => {
    const { click, controls, viewport } = mount();
    try {
      controls.getContainer().position.x = 100;
      click(0);
      const popover = document.querySelector<HTMLElement>('.atlas-token-value-editor')!;
      const before = parseFloat(popover.style.left);
      expect(before).toBe(100);
      controls.getContainer().position.x += 40;
      viewport.emit('moved');
      expect(parseFloat(popover.style.left)).toBeCloseTo(before + 40, 3);
      controls.hide();
      expect(document.querySelector('.atlas-token-value-editor')).toBeNull();
      expect(viewport.listenerCount('moved')).toBe(0);
    } finally { controls.destroy(); viewport.destroy(); }
  });
});

describe('what lies at a point of the screen', () => {
  it('names the resource of the bar under it, and none beside the bars', () => {
    stubJsdomGraphics();
    const ui = tokenUI();
    try {
      ui.update(hero, 70);
      ui.getContainer().position.set(300, 200);
      const slots = ui.getResourceSlots();
      for (const slot of slots) {
        const point = belowToken(ui).toGlobal(new Point(slot.left + slot.width / 2, slot.top + slot.height / 2));
        expect(ui.resourceAt(point)).toBe(slot.key);
      }
      const last = slots.at(-1)!;
      expect(ui.resourceAt(belowToken(ui).toGlobal(new Point(last.left - 40, last.top)))).toBeNull();
    } finally { ui.destroy(); }
  });

  it('lights the resource it is told to, on the bar itself, and takes the light away', () => {
    stubJsdomGraphics();
    const ui = tokenUI();
    try {
      ui.update(hero, 70);
      ui.markResource('stress', false);
      const mark = belowToken(ui).children.find((child) => child instanceof ResourceBarHitArea)!;
      expect(mark.visible).toBe(true);
      expect(mark.eventMode).toBe('none');

      ui.markResource('hp', true);
      const moved = belowToken(ui).children.filter((child) => child instanceof ResourceBarHitArea);
      expect(moved).toHaveLength(1);
      expect(moved[0]!.visible).toBe(true);

      ui.markResource(null, false);
      expect(moved[0]!.visible).toBe(false);
    } finally { ui.destroy(); }
  });
});
