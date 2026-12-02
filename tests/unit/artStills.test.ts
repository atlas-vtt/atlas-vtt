// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TFile } from 'obsidian';
import { artSrc, onArtStill, whenArtSrc } from '../../src/app/services/artStills';
import { portraitSrc } from '../../src/app/utils/portraitSrc';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** The first frames taken, by the bytes they were taken of: jsdom plays no video. */
const posters = vi.hoisted(() => [] as string[]);
vi.mock('../../src/app/pixi/mosaicCanvas/video/videoPoster', () => ({
  videoPosterBlob: async (bytes: ArrayBuffer): Promise<Blob> => {
    const text = new TextDecoder().decode(bytes);
    if (text === 'broken') throw new Error('The video cannot be played.');
    posters.push(text);
    return new Blob([text], { type: 'image/png' });
  },
}));

const WISP = 'tokens/wisp.webm';
const GOBLIN = 'tokens/goblin.png';

function vault(): { app: ReturnType<typeof createInMemoryApp>['app']; file: (path: string) => TFile } {
  const { app } = createInMemoryApp({ files: { [WISP]: 'wisp', [GOBLIN]: 'goblin', 'tokens/broken.mp4': 'broken' } });
  return { app, file: (path) => app.vault.getFileByPath(path)! };
}

describe('the first frames of token videos', () => {
  let urls: number;
  beforeEach(() => {
    posters.length = 0;
    urls = 0;
    vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, {
      createObjectURL: (): string => `blob:still-${++urls}`,
      revokeObjectURL: (): void => undefined,
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows an image as itself, at once', () => {
    const { app, file } = vault();
    expect(artSrc(app, file(GOBLIN))).toBe(app.vault.getResourcePath(file(GOBLIN)));
    expect(posters).toEqual([]);
  });

  it('shows a video as its first frame once taken, and tells when it was', async () => {
    const { app, file } = vault();
    const told = vi.fn();
    onArtStill(app, told);

    expect(artSrc(app, file(WISP))).toBeNull();
    const still = await whenArtSrc(app, file(WISP));

    expect(still).toMatch(/^blob:/);
    expect(artSrc(app, file(WISP))).toBe(still);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('takes the first frame of one file once, however many ask', async () => {
    const { app, file } = vault();
    const stills = await Promise.all([whenArtSrc(app, file(WISP)), whenArtSrc(app, file(WISP)), whenArtSrc(app, file(WISP))]);
    expect(new Set(stills).size).toBe(1);
    expect(posters).toEqual(['wisp']);
  });

  it('shows nothing for a video whose frame cannot be taken, rather than a broken image', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { app, file } = vault();
    expect(await whenArtSrc(app, file('tokens/broken.mp4'))).toBeNull();
    expect(artSrc(app, file('tokens/broken.mp4'))).toBeNull();
  });

  it('gives a portrait of a video its first frame and never the video\'s own address', async () => {
    const { app, file } = vault();
    expect(portraitSrc(app, WISP)).toBeNull();
    const still = await whenArtSrc(app, file(WISP));
    expect(portraitSrc(app, WISP)).toBe(still);
    expect(portraitSrc(app, GOBLIN)).toBe(app.vault.adapter.getResourcePath(GOBLIN));
  });
});
