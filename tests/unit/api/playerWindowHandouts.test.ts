// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { HANDOUT_FOLDER } from '../../../src/app/api/apiPlayerView';
import { readShownFile } from '../../../src/app/online/gm/image/atlasImageHost';
import { ImageTakeover } from '../../../src/app/online/gm/image/imageTakeover';
import { handoutShown, takeBackHandout } from '../../../src/app/packages/components/player-window-bar/playerHandout';
import { ImageDisplayService } from '../../../src/app/services/ImageDisplayService';
import { PlayerWindowService } from '../../../src/app/services/PlayerWindowService';
import { playerWindowStore } from '../../../src/app/stores/playerWindowStore';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { openPlayerWindowRig, type PlayerWindowRig } from '../../helpers/playerWindowRig';

/** The start of a PNG of `width` × `height`: as much of one as the display reads before it shows it. */
function png(width: number, height: number): ArrayBuffer {
  const bytes = new Uint8Array(64);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes.buffer;
}

/** The real player window service on its rig, set up as its window opening sets it, and the real image display. */
function openTable(): { rig: PlayerWindowRig; app: ReturnType<typeof createInMemoryApp>['app']; display: ImageDisplayService; api: ReturnType<typeof createAtlasApi>; handouts: () => string[] } {
  const rig = openPlayerWindowRig();
  playerWindowStore.setState({ isOpen: true });
  const vault = createInMemoryApp();
  const display = new ImageDisplayService(vault.app);
  const api = createAtlasApi(vault.app, () => vault.app, '1.0.0');
  const handouts = (): string[] => [...vault.files.keys()].filter((path) => path.startsWith(`${HANDOUT_FOLDER}/`));
  return { rig, app: vault.app, display, api, handouts };
}

/** The player window closes, by its own close button or Obsidian's: its view's `onClose` lets the service go. */
function closeWindow(rig: PlayerWindowRig): void {
  rig.closeWindow();
  rig.service.destroy(false);
}

beforeEach(() => {
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: () => 'blob:handout' });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: () => undefined });
});
afterEach(() => {
  PlayerWindowService.getInstance()?.destroy();
  ImageDisplayService.getInstance()?.destroy();
  vi.restoreAllMocks();
});

describe('a player window that closes with a handout shown', () => {
  it('takes the handout with it, so the next picture a plugin shows reaches nobody and leaves no file', async () => {
    const { rig, display, api, handouts } = openTable();
    await expect(api.playerView.showImage(png(40, 30), 'First')).resolves.toBe(true);
    await expect(api.playerView.showImage(png(50, 20), 'Second')).resolves.toBe(true);
    const [second] = handouts();

    closeWindow(rig);

    expect(display.isImageDisplayed()).toBe(false);
    expect(handoutShown()).toBe(false);
    await expect(api.playerView.showImage(png(60, 20), 'Third')).resolves.toBe(false);
    expect(handouts()).toEqual([second]);
  });

  it('leaves it shown at an online table, whose players see it on their own', async () => {
    const { rig, app, api } = openTable();
    let shownOnline = false;
    const share = {
      show: async () => { shownOnline = true; return 'shown' as const; },
      dismiss: () => { const was = shownOnline; shownOnline = false; return was; },
      get isShown() { return shownOnline; },
    };
    const takeover = new ImageTakeover(() => ImageDisplayService.getInstance(), {
      share: () => share, readFile: (file) => readShownFile(app, file), pathOf: (file) => file.path, localWindowOpen: () => true, notice: () => undefined,
    });
    takeover.sync();
    await expect(api.playerView.showImage(png(40, 30), 'Map')).resolves.toBe(true);

    closeWindow(rig);

    expect(shownOnline).toBe(true);
    expect(handoutShown()).toBe(true);
    takeBackHandout();
    expect(shownOnline).toBe(false);
    takeover.dispose();
  });
});

describe('playerView\'s handout members', () => {
  it('say whether a handout is shown and hear it come and go, by the API and by the bar, and with the window', async () => {
    const { rig, api } = openTable();
    const heard = vi.fn();
    const stop = api.playerView.onHandoutChange(heard);
    expect(api.playerView.handoutShown()).toBe(false);

    await api.playerView.showImage(png(40, 30), 'Map');
    expect(api.playerView.handoutShown()).toBe(true);
    expect(heard).toHaveBeenCalled();

    heard.mockClear();
    takeBackHandout();
    expect(heard).toHaveBeenCalled();
    expect(api.playerView.handoutShown()).toBe(false);

    await api.playerView.showImage(png(50, 20), 'Map again');
    heard.mockClear();
    api.playerView.takeBackHandout();
    expect(heard).toHaveBeenCalled();
    expect(api.playerView.handoutShown()).toBe(false);
    expect(handoutShown()).toBe(false);

    await api.playerView.showImage(png(60, 20), 'Last');
    heard.mockClear();
    closeWindow(rig);
    expect(heard).toHaveBeenCalled();
    expect(api.playerView.handoutShown()).toBe(false);

    stop();
    heard.mockClear();
    takeBackHandout();
    expect(heard).not.toHaveBeenCalled();
  });

  it('read nothing, hear nothing and take nothing back once Atlas unloaded', async () => {
    const { app, api } = openTable();
    await api.playerView.showImage(png(40, 30), 'Map');
    const gone = createAtlasApi(app, () => null, '1.0.0');
    const heard = vi.fn();

    expect(gone.playerView.handoutShown()).toBe(false);
    const stop = gone.playerView.onHandoutChange(heard);
    gone.playerView.takeBackHandout();
    expect(handoutShown()).toBe(true);
    takeBackHandout();
    expect(heard).not.toHaveBeenCalled();
    expect(stop()).toBeUndefined();
  });
});

