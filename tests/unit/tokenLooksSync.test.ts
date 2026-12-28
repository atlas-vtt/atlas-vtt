// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { SettingsService } from '../../src/app/services/SettingsService';
import { AssetService } from '../../src/app/services/AssetService';
import { registerTokenLooks } from '../../src/app/plugin/tokenLooksSync';
import { lookSource, onDefaultRingChange } from '../../src/app/tokenLooks/lookSource';
import { portraitLookOf } from '../../src/app/tokenLooks/portraitLook';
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

/** The address a portrait loads the ring of a token without a choice from. */
const portraitRing = (): string | null => {
  const { shown, pictureUrl } = portraitLookOf({ imagePath: 'a.webp' });
  return shown.ring && pictureUrl(shown.ring.picture);
};

it('turns the default ring wooden on the maps and in portraits, each picture a blob made once, and back', () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(({ size }: Blob) => `blob:${size}`), revokeObjectURL: vi.fn() }));
  const { settings } = atlas();
  const redrawn = vi.fn();
  const stop = onDefaultRingChange(redrawn);

  settings.set('tokenRing', 'atlas:wood');
  expect(lookSource.defaultRing()?.id).toBe('atlas:wood');
  expect(lookSource.shownLook({ imagePath: 'a.webp' }).ring?.id).toBe('atlas:wood');
  expect(redrawn).toHaveBeenCalledTimes(1);
  expect(portraitRing()).toBe('blob:4');
  expect(portraitRing()).toBe('blob:4');
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

  settings.set('tokenRing', 'atlas:oak');
  expect(portraitRing()).toBe('blob:7');
  settings.set('tokenRing', 'atlas:wood');
  expect(portraitRing()).toBe('blob:4');
  expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
  unloads.splice(0).forEach((unload) => unload());
  expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:4'], ['blob:7']]);
  expect(lookSource.defaultRing()?.id).toBe('atlas:iron');
  stop();
});

it('wears the vault\'s own ring as the default once it is read, and none where the GM chose none', async () => {
  const { settings } = atlas();
  settings.set('tokenRing', 'ring_fire');
  await vi.waitFor(() => expect(lookSource.defaultRing()?.id).toBe('ring_fire'));
  expect(lookSource.pictureUrl(lookSource.defaultRing()!.picture)).toBe('app://vault/atlas-vtt/rings/ring_fire.webp');
  expect(portraitRing()).toBe('app://vault/atlas-vtt/rings/ring_fire.webp');

  settings.set('tokenRing', null);
  expect(lookSource.defaultRing()).toBeNull();
  expect(lookSource.shownLook({ imagePath: 'a.webp' }).ring).toBeNull();
});
