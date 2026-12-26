// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { HANDOUT_FOLDER } from '../../../src/app/api/apiPlayerView';
import { readShownFile } from '../../../src/app/online/gm/image/atlasImageHost';
import { ImageTakeover } from '../../../src/app/online/gm/image/imageTakeover';
import { handoutShown, takeBackHandout } from '../../../src/app/packages/components/player-window-bar/playerHandout';
import { ImageDisplayService } from '../../../src/app/services/ImageDisplayService';
import { PlayerWindowService } from '../../../src/app/services/PlayerWindowService';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/** The start of a PNG of `width` × `height`: as much of one as the display reads before it shows it. */
function png(width: number, height: number): ArrayBuffer {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes.buffer;
}

/** The player window as the display uses it: a document to lay the image over, and its key listeners. */
function playerWindow(): Window {
  return Object.assign(new EventTarget(), { document: document.implementation.createHTMLDocument('player') }) as unknown as Window;
}

function setup() {
  const vault = createInMemoryApp();
  const display = new ImageDisplayService(vault.app);
  const shown = vi.spyOn(display, 'displayImageOnPlayerView');
  const api = createAtlasApi(vault.app, () => vault.app, '1.0.0');
  const handouts = (): string[] => [...vault.files.keys()].filter((path) => path.startsWith(`${HANDOUT_FOLDER}/`));
  return { ...vault, api, shown, handouts };
}

/** Whether the player window is open, as the display asks it. */
let windowOpen = true;

beforeEach(() => {
  const window = playerWindow();
  windowOpen = true;
  vi.spyOn(PlayerWindowService, 'getInstance').mockReturnValue({ isWindowOpen: () => windowOpen, getWindow: () => (windowOpen ? window : null) } as unknown as PlayerWindowService);
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:handout' });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });
});
afterEach(() => {
  takeBackHandout();
  vi.restoreAllMocks();
});

describe('playerView.showImage', () => {
  it('writes the picture to a file of Atlas\'s and shows that file as a handout, which the bar takes back', async () => {
    const { api, app, shown, handouts } = setup();
    await expect(api.playerView.showImage(png(40, 30), 'Map of the Hollow')).resolves.toBe(true);
    expect(handouts()).toHaveLength(1);
    const [path] = handouts();
    expect(path).toMatch(/\/Map of the Hollow [0-9a-f]{16}\.png$/);
    expect(new Uint8Array(await app.vault.adapter.readBinary(path!))).toEqual(new Uint8Array(png(40, 30)));
    expect(shown).toHaveBeenCalledTimes(1);
    expect(shown.mock.calls[0]![0].path).toBe(path);
    expect(handoutShown()).toBe(true);
    takeBackHandout();
    expect(handoutShown()).toBe(false);
  });

  it('shows the bytes as they were at the call, whatever the plugin does with its buffer after', async () => {
    const { api, app, handouts } = setup();
    const buffer = png(40, 30);
    const showing = api.playerView.showImage(buffer, 'Letter');
    new Uint8Array(buffer).fill(0);
    await expect(showing).resolves.toBe(true);
    expect(new Uint8Array(await app.vault.adapter.readBinary(handouts()[0]!))).toEqual(new Uint8Array(png(40, 30)));
  });

  it('replaces the file of the picture shown before', async () => {
    const { api, app, handouts } = setup();
    await api.playerView.showImage(png(40, 30), 'First');
    await api.playerView.showImage(png(50, 20), 'Second');
    expect(handouts()).toHaveLength(1);
    expect(handouts()[0]).toMatch(/\/Second [0-9a-f]{16}\.png$/);
    expect(new Uint8Array(await app.vault.adapter.readBinary(handouts()[0]!))).toEqual(new Uint8Array(png(50, 20)));
  });

  it('names its file as the GM named the handout, but for what a disk refuses', async () => {
    const { api, handouts } = setup();
    await api.playerView.showImage(png(40, 30), 'D&D - SRD 5.2.1, page 200');
    expect(handouts()[0]).toMatch(/\/D&D - SRD 5\.2\.1, page 200 [0-9a-f]{16}\.png$/);
    await api.playerView.showImage(png(41, 30), 'Map: "North" <old>/new?\u0007 ');
    expect(handouts()[0]).toMatch(/\/Map- -North- -old--new-- [0-9a-f]{16}\.png$/);
  });

  it('resolves false where nobody is shown it, keeping no file of its own and the handout before as it was', async () => {
    const { api, app, shown, handouts } = setup();
    windowOpen = false;
    await expect(api.playerView.showImage(png(50, 20), 'Alone')).resolves.toBe(false);
    expect(handouts()).toEqual([]);
    windowOpen = true;
    await api.playerView.showImage(png(40, 30), 'First');
    const [first] = handouts();
    // The GM takes it back with the bar, then closes the player window.
    takeBackHandout();
    windowOpen = false;
    await expect(api.playerView.showImage(png(50, 20), 'Second')).resolves.toBe(false);
    expect(shown).toHaveBeenCalledTimes(3);
    expect(handouts()).toEqual([first]);
    expect(new Uint8Array(await app.vault.adapter.readBinary(first!))).toEqual(new Uint8Array(png(40, 30)));
  });

  it('refuses bytes that are no PNG or WebP, and writes and shows nothing', async () => {
    const { api, shown, handouts } = setup();
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]).buffer;
    for (const bytes of [new TextEncoder().encode('not a picture').buffer, jpeg, new ArrayBuffer(0)]) {
      await expect(api.playerView.showImage(bytes as ArrayBuffer, 'Note')).rejects.toThrow('no PNG or WebP');
    }
    await expect(api.playerView.showImage('picture' as never, 'Note')).rejects.toThrow('no ArrayBuffer');
    expect(handouts()).toEqual([]);
    expect(shown).not.toHaveBeenCalled();
    expect(handoutShown()).toBe(false);
  });

  it('reaches the players of an online table with each picture\'s own bytes, and counts there as a handout too', async () => {
    const { api, app } = setup();
    const sent: Uint8Array[] = [];
    let shownOnline = false;
    const share = {
      show: async (read: () => Promise<{ bytes: Uint8Array } | null>) => { sent.push((await read())!.bytes); shownOnline = true; return 'shown' as const; },
      dismiss: () => { const was = shownOnline; shownOnline = false; return was; },
      get isShown() { return shownOnline; },
    };
    const takeover = new ImageTakeover(() => ImageDisplayService.getInstance(), {
      share: () => share, readFile: (file) => readShownFile(app, file), pathOf: (file) => file.path, localWindowOpen: () => false, notice: () => undefined,
    });
    takeover.sync();
    await api.playerView.showImage(png(40, 30), 'First');
    await api.playerView.showImage(png(50, 20), 'Second');
    expect(sent.map((bytes) => [...bytes])).toEqual([[...new Uint8Array(png(40, 30))], [...new Uint8Array(png(50, 20))]]);
    expect(handoutShown()).toBe(true);
    takeBackHandout();
    expect(shownOnline).toBe(false);
    takeover.dispose();
  });

  it('does nothing once Atlas unloaded', async () => {
    const { app, shown, handouts } = setup();
    const api = createAtlasApi(app, () => null, '1.0.0');
    await expect(api.playerView.showImage(png(40, 30), 'Late')).rejects.toThrow('unloaded');
    expect(handouts()).toEqual([]);
    expect(shown).not.toHaveBeenCalled();
  });
});
