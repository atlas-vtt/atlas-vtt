// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ATLAS_VIEW_TYPE } from '../../src/app/atlasViewType';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { setWorldMapGate } from '../../src/app/online/gm/book/worldMapGate';
import { showCampaignMapOnCurtain } from '../../src/app/plugin/curtainCampaignMap';
import { campaignMapPicture } from '../../src/app/services/campaignMapPicture';
import { showPlayerCurtain } from '../../src/app/services/playerCurtain';
import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { playerWindowStore, resetPlayerWindowStore } from '../../src/app/stores/playerWindowStore';

vi.mock('../../src/app/services/campaignMapPicture', () => ({ campaignMapPicture: vi.fn() }));

const drawn = vi.mocked(campaignMapPicture);
const shown = (): HTMLCanvasElement | undefined => [...document.querySelectorAll<HTMLCanvasElement>('.atlas-player-curtain canvas')].at(-1);
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const settled = (): Promise<void> => wait(20);

describe('the campaign map while the curtain is down', () => {
  let mapChanged: () => void = () => undefined;
  let stop: () => void = () => undefined;
  const steps: string[] = [];

  beforeEach(() => {
    vi.spyOn(PlayerWindowService, 'getInstance').mockReturnValue({ getWindow: () => window } as unknown as PlayerWindowService);
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });
    setWorldMapGate({ worldMap: async () => null, onChange: (listener) => { mapChanged = listener; return () => { mapChanged = () => undefined; }; } });
    steps.length = 0;
    drawn.mockReset().mockImplementation(async () => {
      steps.push('read');
      return document.createElement('canvas');
    });
    showPlayerCurtain(document, false);
    playerWindowStore.setState({ isOpen: true });
    const { app } = createInMemoryApp();
    const view = { getViewType: () => ATLAS_VIEW_TYPE, atlasStore: { flushStorage: async () => { await wait(1); steps.push('saved'); } } };
    vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([{ view } as never]);
    stop = showCampaignMapOnCurtain(app);
  });

  afterEach(() => {
    stop();
    setWorldMapGate(null);
    resetPlayerWindowStore();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('is read once the open scene is saved, so fog painted a moment ago is on it', async () => {
    playerWindowStore.setState({ curtain: true });
    await vi.waitFor(() => expect(drawn).toHaveBeenCalled());
    expect(steps).toEqual(['saved', 'read']);
  });

  it('stays as it is, without a fade, while the picture is the same', async () => {
    playerWindowStore.setState({ curtain: true });
    await vi.waitFor(() => expect(shown()).toBeDefined());
    const picture = shown()!;
    const added = vi.spyOn(Element.prototype, 'appendChild');
    drawn.mockImplementation(async (_app, _side, previous) => previous ?? null);
    mapChanged();
    await vi.waitFor(() => expect(drawn).toHaveBeenCalledTimes(2));
    await settled();
    expect(shown()).toBe(picture);
    expect(added).not.toHaveBeenCalled();
  });

  it('is drawn when the curtain falls, and not before', async () => {
    await settled();
    expect(drawn).not.toHaveBeenCalled();
    playerWindowStore.setState({ curtain: true });
    await settled();
    expect(shown()).toBeInstanceOf(HTMLCanvasElement);
  });

  it('is drawn anew when the campaign or its map changes, until the curtain is lifted', async () => {
    playerWindowStore.setState({ curtain: true });
    await settled();
    const first = shown();
    mapChanged();
    await settled();
    expect(shown()).not.toBe(first);

    playerWindowStore.setState({ curtain: false });
    mapChanged();
    await settled();
    expect(drawn).toHaveBeenCalledTimes(2);
  });

  it('never arrives on a curtain that was lifted meanwhile', async () => {
    let arrive: (canvas: HTMLCanvasElement) => void = () => undefined;
    drawn.mockImplementation(() => new Promise((resolve) => { arrive = resolve; }));
    playerWindowStore.setState({ curtain: true });
    await settled();
    playerWindowStore.setState({ curtain: false });
    arrive(document.createElement('canvas'));
    await settled();
    expect(shown()).toBeUndefined();
  });

  it('leaves the curtain black without a map, and where it cannot be drawn', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    drawn.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('broken'));
    playerWindowStore.setState({ curtain: true });
    await settled();
    expect(shown()).toBeUndefined();
    mapChanged();
    await settled();
    expect(shown()).toBeUndefined();
    expect(reported).toHaveBeenCalledTimes(1);
  });
});
