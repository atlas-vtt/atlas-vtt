// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { CanvasTextMetrics, Text } from 'pixi.js';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { getDataFilePath } from '../../src/app/utils/dataFileMigration';
import { TokenUIRenderer } from '../../src/app/pixi/TokenUIRenderer';
import { TokenStatblockLinkService } from '../../src/app/services/TokenStatblockLinkService';
import { isNameplateVisible, nameShownToPlayers } from '../../src/app/pixi/token-renderer/nameplateVisibility';
import { buildStatblockLinkUpdates, statblockUnlinkUpdates } from '../../src/app/pixi/token-renderer/statblockFrontmatter';
import { HP_RESOURCE } from '../../src/app/resources/resourceDefinitions';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

afterEach(() => vi.restoreAllMocks());

const hero = { kind: 'character', x: 0, y: 0, imagePath: 'hero.png', name: 'Hero', resources: { hp: { current: 8, max: 10 } } } as const;

function createMapStore(path: string) {
  const { app, files } = createInMemoryApp();
  app.vault.getFileByPath = app.vault.getAbstractFileByPath;
  app.vault.getFolderByPath = app.vault.getAbstractFileByPath;
  const store = createViewAtlasStore(app, 'nameplate-test');
  store.setState({ mapPath: path, mapLoaded: true });
  return { app, files, store };
}

describe('per-token nameplate preference', () => {
  it('shows a nameplate when the map shows every nameplate or the token opts in', () => {
    expect(isNameplateVisible({ showNameplate: true }, false)).toBe(true);
    expect(isNameplateVisible({}, true)).toBe(true);
    expect(isNameplateVisible({ showNameplate: false }, true)).toBe(true);
    expect(isNameplateVisible({}, false)).toBe(false);
  });

  it('is not changed by linking or unlinking a statblock', () => {
    const { store } = createMapStore('maps/link.atlasmap');
    const shown = store.getState().addTokens([{ ...hero, showNameplate: true } as never])[0]!;
    const hidden = store.getState().addTokens([{ ...hero, showNameplate: false } as never])[0]!;

    store.getState().updateToken(shown, statblockUnlinkUpdates(hero, undefined, null));
    store.getState().updateToken(hidden, buildStatblockLinkUpdates({ fields: { name: 'Goblin', hp: 7 } }, 'Hero', [HP_RESOURCE], undefined));

    expect(store.getState().objects.tokens[shown]?.showNameplate).toBe(true);
    expect(store.getState().objects.tokens[hidden]?.showNameplate).toBe(false);
  });

  it('survives unlinking in maps that are not open', async () => {
    const mapPath = 'maps/closed.atlasmap';
    const token = { ...hero, id: 'hero', statblockPath: 'statblocks/Hero.md', showNameplate: true };
    const { app, files } = createInMemoryApp({
      files: { [mapPath]: JSON.stringify({ state: { objects: { tokens: { hero: token } } }, version: 1 }) },
    });
    const service = Object.assign(Object.create(TokenStatblockLinkService.prototype), { app });

    await service.updateAllSpawnedTokens('hero.png', null);

    const saved = JSON.parse(files.get(mapPath)!).state.objects.tokens.hero;
    expect(saved.statblockPath).toBeUndefined();
    expect(saved.showNameplate).toBe(true);
  });

  it('is saved to and restored from the map file while the map hides nameplates', async () => {
    const path = 'maps/nameplates.atlasmap';
    const { app, files, store } = createMapStore(path);
    const id = store.getState().addTokens([hero as never])[0]!;
    store.getState().setTokenSettings({ ...store.getState().tokenSettings, showNameplates: false });
    store.getState().updateToken(id, { showNameplate: true });

    await store.flushStorage();
    await waitFor(() => expect(files.has(getDataFilePath(path))).toBe(true));
    const saved = JSON.parse(files.get(getDataFilePath(path))!).state;
    expect(saved.tokenSettings.showNameplates).toBe(false);
    expect(saved.objects.tokens[id].showNameplate).toBe(true);

    const reopened = createViewAtlasStore(app, 'nameplate-reopened');
    reopened.getState().setPersistenceEnabled(false);
    reopened.getState().setMapPath(path);
    await reopened.persist.rehydrate();
    expect(reopened.getState().objects.tokens[id]?.showNameplate).toBe(true);
    expect(reopened.getState().tokenSettings.showNameplates).toBe(false);
  });

  it('renders and renames an opted-in token while the map hides nameplates', () => {
    stubJsdomGraphics();
    vi.spyOn(Text.prototype, 'getLocalBounds').mockReturnValue({ width: 80, height: 20 } as never);
    const { store } = createMapStore('maps/render.atlasmap');
    store.getState().setTokenSettings({ ...store.getState().tokenSettings, showNameplates: false });
    const ui = new TokenUIRenderer(store);
    try {
      ui.update({ ...hero, id: 'hero', showNameplate: true }, 70);
      expect((ui as unknown as { nameText: Text }).nameText.text).toBe('Hero');
      ui.startNameEdit();
      const input = document.activeElement as HTMLInputElement;
      expect(input.classList.contains('atlas-offscreen-input')).toBe(true);
    } finally {
      ui.destroy();
    }
  });
});

it('cuts a long name to its cell, and writes it whole for a player who points at the token, without a panel', () => {
  stubJsdomGraphics();
  vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation((text = '') => ({ width: 12 * text.length }) as never);
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as MediaQueryList);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { store } = createMapStore('maps/long.atlasmap');
  const ui = new TokenUIRenderer(store);
  ui.zoomProvider = () => 2;
  const written = (): string => (ui as unknown as { nameText: Text }).nameText.text;
  const token = { ...hero, id: 'hero', name: 'Bartholomew of the Silver Marches', showNameplate: true };
  try {
    ui.update(token, 62, { showTokenNameplates: true });
    expect(written()).toMatch(/^Bartholomew.*…$/u);
    ui.setHoverState(true);
    vi.advanceTimersByTime(500);
    expect(written()).toBe(token.name);
    expect(ui.getAnchors().open).toBe(0);
    ui.setHoverState(false);
    expect(written()).toMatch(/…$/u);
  } finally {
    ui.destroy();
    vi.useRealTimers();
  }
});

describe('writing a name on the map', () => {
  /** An opted-in hero on the map, its name being written, and the keys pressed in it. */
  function writing(): { name: () => string | undefined; type: (text: string) => void; press: (key: string) => void; open: () => number; destroy: () => void } {
    stubJsdomGraphics();
    const { store } = createMapStore('maps/rename.atlasmap');
    const id = store.getState().addTokens([{ ...hero, showNameplate: true } as never])[0]!;
    const token = store.getState().objects.tokens[id]!;
    const ui = new TokenUIRenderer(store);
    ui.update(token as never, 70);
    ui.startNameEdit();
    const input = document.querySelector<HTMLInputElement>('.atlas-offscreen-input')!;
    return {
      name: () => store.getState().objects.tokens[id]?.name,
      type: (text) => { input.value = text; input.dispatchEvent(new Event('input')); },
      press: (key) => { input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); },
      open: () => document.querySelectorAll('.atlas-offscreen-input').length,
      destroy: () => ui.destroy(),
    };
  }

  it('saves on Enter and takes its input away', () => {
    const { name, type, press, open, destroy } = writing();
    type(' Mira ');
    press('Enter');
    expect(name()).toBe('Mira');
    expect(open()).toBe(0);
    destroy();
  });

  it('leaves the name on Escape, and when its token goes', () => {
    const escaped = writing();
    escaped.type('Mira');
    escaped.press('Escape');
    expect(escaped.name()).toBe('Hero');
    escaped.destroy();
    const gone = writing();
    gone.type('Mira');
    gone.destroy();
    expect(gone.name()).toBe('Hero');
    expect(gone.open()).toBe(0);
  });
});

describe('the name players read for a token', () => {
  it('is none without names, the name where the GM\'s map shows the nameplate, else a placeholder', () => {
    expect(nameShownToPlayers('Grum', {}, true, false)).toBeNull();
    expect(nameShownToPlayers('Grum', {}, true, true)).toBe('Grum');
    expect(nameShownToPlayers('Grum', { showNameplate: true }, false, true)).toBe('Grum');
    expect(nameShownToPlayers('Grum', {}, false, true)).toBe('Unknown Creature');
  });
});
