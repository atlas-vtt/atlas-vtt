// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Text, type Container } from 'pixi.js';
import { TokenUIRenderer } from '../../src/app/pixi/TokenUIRenderer';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { Character } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';
import { AMMO, HP, STR } from '../mocks/resourceFixtures';

const DEFINITIONS = [HP, STR, AMMO];
const hero: Character = { id: 'hero', kind: 'character', name: 'Gargoyle', showNameplate: true, imagePath: 'hero.png', x: 0, y: 0,
  resources: { hp: { current: 7, max: 10 }, str: { current: 14, max: 14 }, ammo: { current: 4, max: 6 } } };

let restoreGraphics: () => void;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => { restoreGraphics(); vi.useRealTimers(); document.body.replaceChildren(); });

/** A token UI on a 70 px grid at viewport `zoom`, where a selected token's UI grows. */
function tokenUI(zoom: number): TokenUIRenderer {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `wheel-column-${Math.random()}`);
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: 70 },
    objects: { ...store.getState().objects, tokens: { hero } } });
  const ui = new TokenUIRenderer(store);
  ui.resourceDefsProvider = () => DEFINITIONS;
  ui.zoomProvider = () => zoom;
  return ui;
}
const beside = (ui: TokenUIRenderer): Container => ui.getContainer().children[1] as Container;
/** Where the right wheels' column begins, in world units from the token's centre. */
const innerEdge = (ui: TokenUIRenderer): number => {
  const slot = ui.getResourceSlots().find((candidate) => candidate.kind === 'wheel')!;
  return beside(ui).position.x + slot.left * beside(ui).scale.x;
};

/** Where the panel ends on the right, in world units from the token's centre. */
const panelEdge = (ui: TokenUIRenderer): number => (ui.getPanel()!.box.width / 2) * beside(ui).scale.x;

describe('the wheel column beside a token', () => {
  it('glides back to the token in the players\' view, where it shows at rest, as the panel closes after deselection', () => {
    const zoom = 0.5;
    const ui = tokenUI(zoom);
    const atRest = tokenUI(zoom);
    try {
      for (const each of [ui, atRest]) {
        each.resourceDefsProvider = () => DEFINITIONS.map((definition) => ({ ...definition, visibleToPlayers: true }));
        each.setPlayersView(true);
        each.update(hero, 62);
      }
      ui.setSelectionState(true);
      vi.advanceTimersByTime(1000);
      expect(innerEdge(ui)).toBeGreaterThan(panelEdge(ui));

      // Nothing moves before the next frame, then the column glides in
      const selected = innerEdge(ui);
      ui.setSelectionState(false);
      expect(innerEdge(ui)).toBe(selected);
      let previous = selected;
      for (let frame = 0; frame < 40; frame++) {
        vi.advanceTimersByTime(16);
        // Within a twentieth of a pixel, which nobody sees
        expect(innerEdge(ui)).toBeLessThan(previous + 0.05);
        previous = innerEdge(ui);
      }
      // At rest, just past the resize button again
      expect(previous).toBeCloseTo(innerEdge(atRest));
    } finally { ui.destroy(); atRest.destroy(); }
  });

  it('is not there for one of several selected tokens, which keep their resting size', () => {
    const ui = tokenUI(0.5);
    try {
      ui.update(hero, 62);
      const resting = beside(ui).scale.x;
      ui.setSelectionState(true, false);
      vi.advanceTimersByTime(1000);
      expect(ui.getResourceSlots().map(({ kind }) => kind)).toEqual(['bar', 'bar']);
      expect(beside(ui).scale.x).toBe(resting);
      expect(ui.getPanel()).toBeNull();
    } finally { ui.destroy(); }
  });

  it('stands still while a longer name is typed: past its room the name moves on, and its plate grows no wider', () => {
    const ui = tokenUI(1);
    try {
      ui.update(hero, 62);
      ui.setSelectionState(true);
      vi.advanceTimersByTime(1000);
      const before = innerEdge(ui);
      const written = ui.getContainer().children[0]!.children.find((child): child is Text => child instanceof Text)!;
      const usual = written.scale.x;
      ui.startNameEdit();
      const input = document.querySelector<HTMLInputElement>('.atlas-offscreen-input')!;
      input.value = 'Ancient Red Dragon of the Northern Wastes and of the Frozen Sea, Terror of a Hundred Towns and Their Mothers';
      input.dispatchEvent(new Event('input'));
      expect(written.text.endsWith(input.value.at(-1)!)).toBe(true);
      expect(written.scale.x).toBeCloseTo(usual);
      expect(innerEdge(ui)).toBe(before);
    } finally { ui.destroy(); }
  });
});

describe('a token the pointer comes to rest on', () => {
  /** The name's middle and size and the first bar's upper edge, in world units from the token's centre. */
  const places = (ui: TokenUIRenderer): number[] => {
    const below = ui.getContainer().children[0]!;
    const name = below.children.find((child): child is Text => child instanceof Text)!;
    const bars = below.children.find((child) => child.zIndex === 10)!;
    const open = (below.scale.x - 1) / (2.25 - 1);
    // A resting bar is seen three quarters of a unit into its place, the panel's fills it
    const inset = 0.75 * (1 - open);
    return [below.y + name.y * below.scale.x, name.scale.x * below.scale.x, below.y + (bars.children[0]!.y + inset) * below.scale.x];
  };

  it('keeps its name and the place its bars begin at while the panel opens, and once it is clicked', () => {
    const ui = tokenUI(1);
    try {
      ui.update(hero, 62);
      const rest = places(ui);
      const stays = (): void => places(ui).forEach((place, i) => expect(place).toBeCloseTo(rest[i]!));
      ui.setHoverState(true);
      for (let frame = 0; frame < 60; frame++) {
        vi.advanceTimersByTime(16);
        stays();
      }
      expect(ui.getUIScale()).toBeCloseTo(2.25);
      ui.setSelectionState(true);
      vi.advanceTimersByTime(1000);
      stays();
    } finally { ui.destroy(); }
  });
});
