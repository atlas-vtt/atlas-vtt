// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, type Bounds, type Graphics } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { TokenControlsUI } from '../../../src/app/pixi/TokenControlsUI';
import { TokenUIRenderer } from '../../../src/app/pixi/TokenUIRenderer';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP, STRESS } from '../../mocks/resourceFixtures';

const hero: Character = { id: 'hero', kind: 'character', name: 'Jagged Knife Hexer of the Moor', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0,
  resources: { hp: { current: 2, max: 4 }, stress: { current: 2, max: 4 } } };

let restoreGraphics: () => void;
let ui: TokenUIRenderer;
let controls: TokenControlsUI;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `name-field-${Math.random()}`);
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: 70 }, objects: { ...store.getState().objects, tokens: { hero } } });
  ui = new TokenUIRenderer(store);
  ui.resourceDefsProvider = () => [HP, STRESS];
  ui.zoomProvider = () => 3;
  controls = new TokenControlsUI(Object.assign(new Container(), { screenWidth: 1000 }) as unknown as Viewport, store);
  controls.resourceDefsProvider = () => [HP, STRESS];
  controls.slotsProvider = () => ui.getResourceSlots();
  controls.anchorsProvider = () => ui.getAnchors();
  controls.panelProvider = () => ui.getPanel();
  controls.onNamePress = () => ui.startNameEdit();
  ui.onScaleChange = (scale) => controls.setScaleFor('hero', scale);
  // Its neighbours leave the resting name little room
  ui.update(hero, 62);
  ui.setNameRoom(60, 60);
});
afterEach(() => { controls.destroy(); ui.destroy(); restoreGraphics(); vi.useRealTimers(); document.body.replaceChildren(); });

const highlight = (): Graphics => controls.getContainer().getChildByLabel('hudName', true) as Graphics;
const box = ({ x, y, width, height }: Bounds): number[] => [x, y, width, height].map((n) => Math.round(n * 100) / 100);
/** The highlight lies where the panel has the name's field. */
const fits = (): void => {
  const { x, y, width, height } = ui.getPanel()!.name!;
  expect(box(highlight().getLocalBounds())).toEqual([x, y, width, height].map((n) => Math.round(n * 100) / 100));
};
/** As the map does on a press: the controls come while the panel is still to open. */
const select = (): void => {
  controls.show('hero', 0, 0, 62, ui.getUIScale());
  ui.setSelectionState(true);
  vi.advanceTimersByTime(1000);
};

describe('the field of the name on a token\'s panel', () => {
  it('lies where the panel has it on a token whose name was cut at rest, at once and after it was left and pressed again', () => {
    select();
    fits();
    controls.hide();
    ui.setSelectionState(false);
    vi.advanceTimersByTime(1000);
    select();
    fits();
  });

  it('keeps its box as the name is written, and follows another name', () => {
    select();
    const before = box(highlight().getLocalBounds());
    ui.startNameEdit();
    expect(box(highlight().getLocalBounds())).toEqual(before);
    const written = ui.getContainer().children[0]!.children.filter((child) => child.visible && child.zIndex === 1).at(-1) as Graphics;
    expect(box(written.getLocalBounds())).toEqual(before);
    const input = document.querySelector<HTMLInputElement>('.atlas-offscreen-input')!;
    input.value = 'Al';
    input.dispatchEvent(new Event('input'));
    fits();
    expect(box(highlight().getLocalBounds())[2]).toBeLessThan(before[2]!);
  });

  it('is lit under the pointer, but not over the field being written in', () => {
    select();
    const field = highlight();
    field.emit('pointerover', {} as never);
    expect(field.alpha).toBe(1);
    ui.startNameEdit();
    expect(field.alpha).toBe(0);
    field.emit('pointerover', {} as never);
    expect(field.alpha).toBe(0);
  });
});
