// @vitest-environment jsdom
import type { TFile } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { groupsOf, type OnlineSnapshot, type SceneFacts } from '../../../../src/app/online/gm/dock/panelModel.ts';
import { renderPlayerList, type ListActions } from '../../../../src/app/online/gm/dock/playerList.ts';
import { gmImageSrc } from '../../../../src/app/online/gm/gmImageSrc.ts';
import { gmSpeakerList } from '../../../../src/app/online/gm/log/gmSpeakers.ts';
import { whenArtSrc } from '../../../../src/app/services/artStills';
import { isTheArt } from '../../../../src/app/statblocks/editor/token-socket/tokenSocketActions';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';

/** jsdom plays no video: a first frame is the video's bytes as a picture. */
vi.mock('../../../../src/app/pixi/mosaicCanvas/video/videoPoster', () => ({
  videoPosterBlob: async (bytes: ArrayBuffer): Promise<Blob> => new Blob([bytes], { type: 'image/png' }),
}));
vi.mock('../../../../src/app/online/gm/dock/dockMenu.ts', () => ({ openMenuBelow: () => undefined }));

const WISP = 'art/wisp.webm';
const GOBLIN = 'art/goblin.png';

function vault(): { app: ReturnType<typeof createInMemoryApp>['app']; file: (path: string) => TFile } {
  const { app } = createInMemoryApp({ files: { [WISP]: 'wisp', [GOBLIN]: 'goblin' } });
  return { app, file: (path) => app.vault.getFileByPath(path)! };
}

/** The `src` of the dock's portrait of the one player token, `imagePath`, drawn with `imageSrc`. */
function dockSrc(imageSrc: (path: string) => string, imagePath: string): string | null {
  const scene: SceneFacts = { isShared: true, selected: [], tokens: { t: { id: 't', imagePath } } as unknown as SceneFacts['tokens'] };
  const shot = { status: 'online', link: null, campaignId: null, sharedLeaf: null, sharedName: null, sharedTokens: {}, players: [], playerTokens: [{ tokenId: 't', label: 'T', ownerId: null }], seats: null, gate: null, rests: [], hands: [], cardOrder: [] } as unknown as OnlineSnapshot;
  const actions = { selectToken: vi.fn(), assign: vi.fn(), release: vi.fn(), unmark: vi.fn(), kick: vi.fn(), drawingsOf: () => 0, clearDrawings: vi.fn(), playerCode: () => null, newPlayerCode: vi.fn(), askRename: vi.fn(), askRemoveFromCampaign: vi.fn(), playerPrompt: () => false, selected: () => [], imageSrc } as unknown as ListActions;
  const list = renderPlayerList(document.body.createDiv(), groupsOf(shot, scene), shot.players, actions);
  return list.querySelector('.atlas-online-token img')?.getAttribute('src') ?? null;
}

/** The portrait `src` of the token `imagePath` in the GM's speaker list, drawn with `imageSrc`. */
function speakerSrc(imageSrc: (path: string) => string, imagePath: string): string | null {
  const scene = { objects: { tokens: { t: { id: 't', name: 'T', imagePath } } }, selectedIds: [] };
  return gmSpeakerList(imageSrc)(scene as never).find((option) => option.key === 't')?.portrait?.src ?? null;
}

describe('token art in the GM\'s online panels', () => {
  let urls: number;
  beforeEach(() => {
    urls = 0;
    vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: (): string => `blob:still-${++urls}`, revokeObjectURL: (): void => undefined }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows a video token in the dock and the log\'s speakers by its first frame, never as the video file', async () => {
    const { app, file } = vault();
    const imageSrc = gmImageSrc(app);
    expect([dockSrc(imageSrc, WISP), speakerSrc(imageSrc, WISP)]).toEqual(['', '']);

    const still = await whenArtSrc(app, file(WISP));

    expect(still).toMatch(/^blob:still-/);
    expect([dockSrc(imageSrc, WISP), speakerSrc(imageSrc, WISP)]).toEqual([still, still]);
  });

  it('shows an image token as its file', () => {
    const { app } = vault();
    const imageSrc = gmImageSrc(app);
    const address = app.vault.adapter.getResourcePath(GOBLIN);
    expect([dockSrc(imageSrc, GOBLIN), speakerSrc(imageSrc, GOBLIN)]).toEqual([address, address]);
  });
});

describe('the token socket\'s art of a video token', () => {
  beforeEach(() => vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: (): string => 'blob:still', revokeObjectURL: (): void => undefined })));
  afterEach(() => vi.unstubAllGlobals());

  it('knows the note\'s art is the token\'s own when both are the video, shown by its first frame', async () => {
    const { app, file } = vault();
    // What the panel is handed for a note whose art is the video (`statblockImageSrc`).
    const art = (await whenArtSrc(app, file(WISP)))!;
    expect(isTheArt(app, { imagePath: WISP } as never, art)).toBe(true);
    expect(isTheArt(app, { imagePath: GOBLIN } as never, art)).toBe(false);
  });
});
