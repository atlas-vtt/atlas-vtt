// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import { SettingsService } from '../../src/app/services/SettingsService';
import { registerTokenRingStyleSync, CHOSEN_RINGS_CLASS } from '../../src/app/plugin/tokenRingStyleSync';
import { onTokenRingStyleChange, setTokenRingStyle, tokenRingStyle } from '../../src/app/pixi/token-renderer/tokenRingStyle';

vi.mock('../../src/app/assets/token-ring-wood.avif', () => ({ default: `data:image/avif;base64,${btoa('wood')}` }));
vi.mock('../../src/app/assets/token-ring-oak.avif', () => ({ default: `data:image/avif;base64,${btoa('its oak')}` }));

afterEach(() => setTokenRingStyle('iron'));

/** Atlas in a main window and whatever windows open after it. */
function atlas(): { settings: SettingsService; popOut: () => Document; unload: () => void } {
  const cleanups: (() => void)[] = [];
  let opened: ((_: unknown, win: { document: Document }) => void) | undefined;
  const app = {
    vault: { adapter: { exists: async () => true, write: async () => {} } },
    loadLocalStorage: () => null,
    saveLocalStorage: () => {},
    workspace: {
      containerEl: { doc: document },
      iterateAllLeaves: () => {},
      on: (name: string, callback: typeof opened) => { if (name === 'window-open') opened = callback; return {}; },
      offref: () => {},
    },
  } as unknown as App;
  const settings = new SettingsService(app);
  registerTokenRingStyleSync({ app, register: (cleanup: () => void) => cleanups.push(cleanup) } as unknown as Plugin, settings);
  return {
    settings,
    popOut: () => {
      const popout = document.implementation.createHTMLDocument();
      opened?.(null, { document: popout });
      return popout;
    },
    unload: () => { for (const cleanup of cleanups) cleanup(); },
  };
}

it('turns the rings wooden on the maps and in every window, also one opened later, and back', () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(({ size }: Blob) => `blob:${size}`), revokeObjectURL: vi.fn() }));
  const { settings, popOut, unload } = atlas();
  const redrawn = vi.fn();
  const stop = onTokenRingStyleChange(redrawn);
  expect(document.body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(false);

  settings.set('tokenRing', 'wood');
  expect(tokenRingStyle()).toBe('wood');
  expect(redrawn).toHaveBeenCalledTimes(1);
  const popout = popOut();
  for (const { body } of [document, popout]) {
    expect(body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(true);
    expect(body.style.getPropertyValue('--atlas-chosen-ring-image')).toBe('url("blob:4")');
  }
  // One picture for all windows
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

  settings.set('tokenRing', 'iron');
  expect(tokenRingStyle()).toBe('iron');
  expect(popout.body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(false);

  settings.set('tokenRing', 'oak');
  expect(tokenRingStyle()).toBe('oak');
  for (const { body } of [document, popout]) expect(body.style.getPropertyValue('--atlas-chosen-ring-image')).toBe('url("blob:7")');

  settings.set('tokenRing', 'wood');
  expect(popout.body.style.getPropertyValue('--atlas-chosen-ring-image')).toBe('url("blob:4")');
  expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
  unload();
  expect(document.body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(false);
  expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:4'], ['blob:7']]);
  stop();
});
