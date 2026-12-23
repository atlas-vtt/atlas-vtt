// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { SettingsService } from '../../src/app/services/SettingsService';
import { AssetService } from '../../src/app/services/AssetService';
import { registerTokenLooks, CHOSEN_RINGS_CLASS } from '../../src/app/plugin/tokenLooksSync';
import { lookSource, onDefaultRingChange } from '../../src/app/tokenLooks/lookSource';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/assets/token-ring-wood.avif', () => ({ default: `data:image/avif;base64,${btoa('wood')}` }));
vi.mock('../../src/app/assets/token-ring-oak.avif', () => ({ default: `data:image/avif;base64,${btoa('its oak')}` }));

const unloads: Array<() => void> = [];
afterEach(() => {
  for (const unload of unloads.splice(0)) unload();
  AssetService.resetInstance();
});

const RING_FILE = JSON.stringify({ format: 1, id: 'ring_fire', name: 'Fire', picture: 'ring_fire.webp', opening: { x: 0, y: 0, radius: 0.6 }, span: 1.4, colouring: 'recolour' });

/** Atlas in a main window and whatever windows open after it, over a vault holding one ring of its own. */
function atlas(): { settings: SettingsService; popOut: () => Document } {
  const cleanups: (() => void)[] = [];
  let opened: ((_: unknown, win: { document: Document }) => void) | undefined;
  const { app } = createInMemoryApp({ files: { 'atlas-vtt/rings/ring_fire.json': RING_FILE, 'atlas-vtt/rings/ring_fire.webp': 'fire' } });
  Object.defineProperty(app.workspace, 'containerEl', { value: { doc: document } });
  app.workspace.on = ((name: string, callback: typeof opened) => { if (name === 'window-open') opened = callback; return {}; }) as typeof app.workspace.on;
  const settings = new SettingsService(app);
  registerTokenLooks({ app, register: (cleanup: () => void) => cleanups.push(cleanup) } as unknown as Plugin, settings);
  unloads.push(() => { for (const cleanup of cleanups) cleanup(); });
  return {
    settings,
    popOut: () => {
      const popout = document.implementation.createHTMLDocument();
      opened?.(null, { document: popout });
      return popout;
    },
  };
}

it('turns the default ring wooden on the maps and in every window, also one opened later, and back', () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(({ size }: Blob) => `blob:${size}`), revokeObjectURL: vi.fn() }));
  const { settings, popOut } = atlas();
  const redrawn = vi.fn();
  const stop = onDefaultRingChange(redrawn);
  expect(document.body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(false);

  settings.set('tokenRing', 'atlas:wood');
  expect(lookSource.defaultRing()?.id).toBe('atlas:wood');
  expect(lookSource.shownLook({ imagePath: 'a.webp' }).ring?.id).toBe('atlas:wood');
  expect(redrawn).toHaveBeenCalledTimes(1);
  const popout = popOut();
  for (const { body } of [document, popout]) {
    expect(body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(true);
    expect(body.style.getPropertyValue('--atlas-chosen-ring-image')).toBe('url("blob:4")');
  }
  // One picture for all windows
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

  settings.set('tokenRing', 'atlas:iron');
  expect(lookSource.defaultRing()?.id).toBe('atlas:iron');
  expect(popout.body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(false);

  settings.set('tokenRing', 'atlas:oak');
  for (const { body } of [document, popout]) expect(body.style.getPropertyValue('--atlas-chosen-ring-image')).toBe('url("blob:7")');

  settings.set('tokenRing', 'atlas:wood');
  expect(popout.body.style.getPropertyValue('--atlas-chosen-ring-image')).toBe('url("blob:4")');
  expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
  unloads.splice(0).forEach((unload) => unload());
  expect(document.body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(false);
  expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:4'], ['blob:7']]);
  expect(lookSource.defaultRing()?.id).toBe('atlas:iron');
  stop();
});

it('wears the vault\'s own ring as the default once it is read, and none where the GM chose none', async () => {
  const { settings } = atlas();
  settings.set('tokenRing', 'ring_fire');
  await vi.waitFor(() => expect(lookSource.defaultRing()?.id).toBe('ring_fire'));
  expect(lookSource.pictureUrl(lookSource.defaultRing()!.picture)).toBe('app://vault/atlas-vtt/rings/ring_fire.webp');
  expect(document.body.style.getPropertyValue('--atlas-chosen-ring-image')).toBe('url("app://vault/atlas-vtt/rings/ring_fire.webp")');

  settings.set('tokenRing', null);
  expect(lookSource.defaultRing()).toBeNull();
  expect(lookSource.shownLook({ imagePath: 'a.webp' }).ring).toBeNull();
  expect(document.body.classList.contains(CHOSEN_RINGS_CLASS)).toBe(false);
});
