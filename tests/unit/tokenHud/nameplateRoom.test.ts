// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasTextMetrics, Text } from 'pixi.js';
import { computeTokenPixelSize, NAMEPLATE_TEXT } from '../../../src/app/pixi/token-renderer/tokenSizing';
import { TokenUIRenderer } from '../../../src/app/pixi/TokenUIRenderer';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import type { Character } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';
import { HP } from '../../mocks/resourceFixtures';

const CELL = 70;
/** What a letter of the name's style takes, in its own pixels. */
const LETTER = 13;
let restoreGraphics: () => void;
let ui: TokenUIRenderer;
let zoom: number;
beforeEach(() => {
  restoreGraphics = stubJsdomGraphics();
  vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation((text = '') => ({ width: LETTER * text.length }) as never);
  vi.spyOn(Text.prototype, 'getLocalBounds').mockImplementation(function (this: Text) { return { width: LETTER * this.text.length, height: 24 } as never; });
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  zoom = 2.4;
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `room-${Math.random()}`);
  store.setState({ persistenceEnabled: false, grid: { ...store.getState().grid, size: CELL } });
  ui = new TokenUIRenderer(store);
  ui.resourceDefsProvider = () => [HP];
  ui.zoomProvider = () => zoom;
});
afterEach(() => { ui.destroy(); restoreGraphics(); vi.useRealTimers(); vi.restoreAllMocks(); });

const show = (name: string, size = 1, bars = true): void => ui.update({ id: 'hero', kind: 'character', name, showNameplate: true, imagePath: '', x: 0, y: 0,
  ...(bars && { resources: { hp: { current: 7, max: 10 } } }) } as Character, computeTokenPixelSize(CELL, size));
const parts = (): Text => ui.getContainer().children[0]!.children.find((child): child is Text => child instanceof Text)!;
const LONG = 'Cairn - Illustrated Bestiary Gorilla';

describe('a token\'s nameplate', () => {
  it('stays within the token\'s own cells at every zoom, so that two side by side never meet', () => {
    for (const name of [LONG, 'Bog Salamander', 'Werebear A2 Unarmed 01', 'Mira']) {
      for (const [size, cells] of [[1, 1], [1.5, 2], [2, 3]] as const) {
        for (zoom of [0.7, 1, 2.4, 5]) {
          show(name, size);
          ui.refreshScale();
          const letters = parts().text.length * LETTER * parts().scale.x * ui.getUIScale();
          expect(letters + 2 * NAMEPLATE_TEXT.padding).toBeLessThan(cells * CELL);
        }
      }
    }
  });

  it('makes no panel wider than a selected token\'s, and cuts a title that would be unreadably small there', () => {
    const TITLE = 'Game Master\'s Guide to the Western Reaches V1-1, page 169';
    ui.setSelectionState(true);
    vi.advanceTimersByTime(1000);
    for (zoom of [0.6, 1, 2, 4]) {
      show('Mira');
      ui.refreshScale();
      const usual = ui.getPanel()!.box.width;
      show(TITLE);
      ui.refreshScale();
      expect(ui.getPanel()!.box.width).toBeCloseTo(usual);
      expect(parts().text).toMatch(/^Game Master's Guide.*…$/);
    }
  });

  it('is written with letters that keep their size, the one just typed always seen', () => {
    zoom = 2;
    const letters = (): number => parts().scale.x;
    show('Mira');
    ui.setSelectionState(true);
    vi.advanceTimersByTime(1000);
    const usual = letters();
    ui.startNameEdit();
    const input = document.querySelector<HTMLInputElement>('.atlas-offscreen-input')!;
    for (const letter of 'nda of the Western Reaches and Beyond') {
      input.value += letter;
      input.dispatchEvent(new Event('input'));
      expect(parts().text.endsWith(letter)).toBe(true);
      expect(letters()).toBeCloseTo(usual);
    }
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(parts().text).toMatch(/^Miranda/);
  });

  it('cuts a long name, but writes one that misses by a letter or two a little smaller', () => {
    show('Mira');
    const usual = parts().scale.x;
    show('Bog Salamander');
    expect(parts().text).toBe('Bog Salamander');
    expect(parts().scale.x).toBeLessThanOrEqual(usual);
    expect(parts().scale.x).toBeGreaterThan(usual * 0.87);
    show(LONG);
    expect(parts().text).toMatch(/^Cairn.*…$/);
    expect(parts().scale.x).toBeCloseTo(usual);
  });

  it.each([['with bars', true], ['without any', false]])('shows a long name whole under the pointer, over its neighbours\', and cut again after, on a token %s', (_, bars) => {
    show(LONG, 1, bars);
    const [cut, place] = [parts().text, ui.getContainer().zIndex];
    ui.setHoverState(true);
    vi.advanceTimersByTime(1000);
    expect(parts().text).toBe(LONG);
    expect(ui.getContainer().zIndex).toBeGreaterThan(place + 10_000);
    ui.setHoverState(false);
    vi.advanceTimersByTime(1000);
    expect(parts().text).toBe(cut);
    expect(ui.getContainer().zIndex).toBe(place);
  });

  const nameSeen = (): boolean => parts().renderable && parts().alpha > 0;
  const crowdedBy = (cause: string): void => {
    if (cause === 'a token right below') ui.setCrowded(true, 0);
    if (cause === 'a token on top') ui.setUnder(true);
    if (cause === 'a map zoomed out') { zoom = 0.5; ui.refreshScale(); }
  };
  describe.each([['with bars', true], ['without any', false]])('on a token %s', (_, bars) => {
    it.each(['a token right below', 'a token on top', 'a map zoomed out'])('hides at rest beside %s and shows under the pointer and while selected', (cause) => {
      show('Mira', 1, bars);
      crowdedBy(cause);
      expect(nameSeen()).toBe(false);
      ui.setHoverState(true);
      vi.advanceTimersByTime(1000);
      expect(nameSeen()).toBe(true);
      ui.setHoverState(false);
      vi.advanceTimersByTime(1000);
      expect(nameSeen()).toBe(false);
      ui.setSelectionState(true);
      vi.advanceTimersByTime(1000);
      expect(nameSeen()).toBe(true);
    });
  });
});
