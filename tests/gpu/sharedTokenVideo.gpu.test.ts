import { expect, it } from 'vitest';
import { AssetRefs, type Registration } from '../../src/app/online/gm/assets/assetRefs';
import { FileHashes } from '../../src/app/online/gm/assets/fileHashes';
import { TokenArtRefs } from '../../src/app/online/gm/tokenArt';
import { readVaultImage } from '../../src/app/online/gm/vaultImage';
import { tokenVideoWebm, TOKEN_VIDEO_SIZE } from '../fixtures/tokenVideoFixture';
import { createInMemoryApp } from '../mocks/inMemoryVault';

it('shares a transparent WebM token with a separately decodable first frame', async () => {
  const path = 'tokens/wisp.webm';
  const video = new Uint8Array(tokenVideoWebm());
  const { app } = createInMemoryApp();
  await app.vault.createBinary(path, video.buffer);
  const stat = (): { mtime: number; size: number } => ({ mtime: 1, size: video.length });
  const uploads = new Map<string, Registration>();
  const stored = new AssetRefs({
    stat, hashes: new FileHashes(stat), readFile: async () => video,
    register: async (asset) => {
      uploads.set(asset.key, asset);
      return asset.key;
    },
    idOf: async (key) => key, release: () => undefined, tilesRefused: () => false,
  });
  const refs = new TokenArtRefs((file) => readVaultImage(app, file), () => undefined, stored);
  refs.video(path);
  await expect.poll(() => refs.video(path)?.mime).toBe('video/webm');
  refs.art(path);
  await expect.poll(() => refs.art(path)?.mime).toBe('image/png');
  const poster = refs.art(path);
  expect(poster?.id).not.toBe(refs.video(path)?.id);
  const source = uploads.get(poster?.id ?? '')?.source;
  if (poster === null || !source || !('bytes' in source)) throw new Error('Missing poster bytes');
  const bitmap = await createImageBitmap(new Blob([source.bytes], { type: poster.mime }));
  const side = TOKEN_VIDEO_SIZE;
  const context = new OffscreenCanvas(side, side).getContext('2d');
  if (!context) throw new Error('No canvas');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  expect(context.getImageData(1, 1, 1, 1).data[3]).toBe(0);
  expect(context.getImageData(side / 2, side / 2, 1, 1).data[0]).toBeGreaterThan(180);
});
