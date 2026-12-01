// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService } from '../../src/app/services/AssetService';
import { saveTokenPreviews } from '../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { convertForPreview, convertTokenArt } from '../../src/app/packages/components/asset-manager/token-creator/tokenImages';
import type { TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';
import { VideoMapRefusedError } from '../../src/app/import/videoMaps/videoMapConversion';
import { animatedImageBytes, type AnimatedImageFixture } from '../fixtures/animatedImageFixtures';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/** What the image workers write for a still: a WebP of their own, never the upload. */
const ENCODED = vi.hoisted(() => new Uint8Array([0x52, 0x49, 0x46, 0x46, 9, 9, 9, 9]));
vi.mock('../../src/app/imageProcessing/imageProcessing', async (importOriginal) => {
  const encoded = async (): Promise<object> => ({ image: new Blob([ENCODED]), thumbnail: new Blob([ENCODED]), preview: null, sourcePreview: null });
  return {
    ...await importOriginal<object>(),
    optimizeImage: vi.fn(encoded),
    renderFramedImage: vi.fn(encoded),
    renderThumbnail: vi.fn(async () => ENCODED.slice().buffer),
  };
});

const FILES: Record<AnimatedImageFixture, { name: string; type: string; extension: string }> = {
  gif: { name: 'Spinner.gif', type: 'image/gif', extension: 'gif' },
  webp: { name: 'Spinner.webp', type: 'image/webp', extension: 'webp' },
  apng: { name: 'Spinner.png', type: 'image/png', extension: 'png' },
  stillGif: { name: 'Still.gif', type: 'image/gif', extension: 'gif' },
  stillWebp: { name: 'Still.webp', type: 'image/webp', extension: 'webp' },
  stillPng: { name: 'Still.png', type: 'image/png', extension: 'png' },
};
const ANIMATED: readonly AnimatedImageFixture[] = ['gif', 'webp', 'apng'];
const STILL: readonly AnimatedImageFixture[] = ['stillGif', 'stillWebp', 'stillPng'];

function upload(name: AnimatedImageFixture): File {
  return new File([animatedImageBytes(name)], FILES[name].name, { type: FILES[name].type });
}

/** Saves `file` through the creator's Save as a new token with no background conversion done, and reads back what it stored. */
async function saveToken(file: File, showRing: boolean): Promise<{ path: string; bytes: Uint8Array }> {
  Reflect.set(AssetService, 'instance', null);
  const { app } = createInMemoryApp();
  app.workspace = { trigger: vi.fn() };
  const assetService = AssetService.getInstance(app);
  const preview: TokenPreview = { id: 'spinner', name: 'Spinner', tags: [], showRing, file, previewUrl: '', imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false };
  expect(await saveTokenPreviews({ app, assetService, mode: 'token', previews: [preview], collection: 'Default', tags: [], waitForOptimized: async () => undefined })).toBe(1);
  const [token] = await assetService.getTokenAssets();
  const path = token!.imagePath;
  return { path, bytes: new Uint8Array(await app.vault.readBinary(new TFile(path))) };
}

beforeEach(() => vi.clearAllMocks());

describe('the token creator', () => {
  it('stores an animated GIF, WebP and PNG byte for byte under their own format, framed or not', async () => {
    for (const name of ANIMATED) {
      for (const showRing of [true, false]) {
        const { path, bytes } = await saveToken(upload(name), showRing);
        expect(bytes, name).toEqual(new Uint8Array(animatedImageBytes(name)));
        expect(path, name).toMatch(new RegExp(`^atlas-vtt/assets/Spinner_.+\\.${FILES[name].extension}$`));
      }
    }
  });

  it('converts a still GIF, WebP and PNG as before, cropped when framed and fitted when not', async () => {
    for (const name of STILL) {
      for (const showRing of [true, false]) {
        const { bytes } = await saveToken(upload(name), showRing);
        expect(bytes, name).toEqual(ENCODED);
      }
    }
  });

  it('shows an animated image on its card as the file itself, which moves there, with a still thumbnail', async () => {
    const file = upload('gif');
    const shown = await convertForPreview(file, 'token', true);
    expect(shown.sourcePreview ?? shown.preview ?? shown.image).toBe(file);
    expect(new Uint8Array(await shown.thumbnail!.arrayBuffer())).toEqual(ENCODED);
  });

  it('keeps a statblock\'s animated picture as its token art, as a video', async () => {
    expect((await convertTokenArt(upload('webp'), true)).image).toBeInstanceOf(File);
    expect(new Uint8Array(await (await convertTokenArt(upload('stillWebp'), true)).image.arrayBuffer())).toEqual(ENCODED);
  });

  it('refuses an animated image over a token video\'s budget with the words a video gets', async () => {
    const large = new File([animatedImageBytes('gif'), new Uint8Array(33 * 1024 * 1024)], 'Huge.gif', { type: 'image/gif' });
    await expect(convertForPreview(large, 'token', true)).rejects.toThrow(VideoMapRefusedError);
    await expect(convertForPreview(large, 'token', true)).rejects.toThrow(/32 MB/);
  });
});
