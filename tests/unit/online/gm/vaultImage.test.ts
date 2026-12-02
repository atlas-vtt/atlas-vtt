// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { readVaultImage } from '../../../../src/app/online/gm/vaultImage';
import { createInMemoryApp } from '../../../mocks/inMemoryVault';
import { readFogPicture } from '../../../../src/app/online/gm/fogPictureFile';
import { FOG_PICTURE_SIDE } from '../../../../src/app/pixi/fog/FogArt';

const poster = vi.hoisted(() => vi.fn(async (_bytes: BlobPart, mime: string): Promise<Blob> => new Blob([`POSTER of ${mime}`], { type: 'image/png' })));
vi.mock('../../../../src/app/pixi/mosaicCanvas/video/videoPoster', () => ({ videoPosterBlob: poster }));

function vault(files: Record<string, string>) {
  const memory = createInMemoryApp({ files });
  memory.app.vault.getFileByPath = memory.app.vault.getAbstractFileByPath as never;
  (memory.app.vault as { readBinary: unknown }).readBinary = async (): Promise<ArrayBuffer> => new ArrayBuffer(4);
  return memory.app;
}

describe('a map image players are sent', () => {
  it('is the still of an animated map, never the video', async () => {
    const image = await readVaultImage(vault({ 'maps/river.webm': 'WEBM' }), 'maps/river.webm');

    expect(image?.mime).toBe('image/png');
    expect(new TextDecoder().decode(image?.bytes)).toBe('POSTER of video/webm');
  });

  it('is nothing for a file that is no image, and a still that cannot be taken', async () => {
    expect(await readVaultImage(vault({ 'notes/a.md': '#' }), 'notes/a.md')).toBeNull();
    poster.mockRejectedValueOnce(new Error('unplayable'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await readVaultImage(vault({ 'maps/river.mp4': 'MP4' }), 'maps/river.mp4')).toBeNull();
  });
});

const decoded = vi.hoisted(() => vi.fn(async (_bytes: ArrayBuffer, _mime: string, maxSide: number) => ({ width: Math.min(maxSide, 5000), height: Math.min(maxSide, 5000) / 2 })));
vi.mock('../../../../src/app/pixi/decodedImage', () => ({ decodeImage: decoded, imageMimeType: (extension: string) => `image/${extension}` }));

describe('a fog picture players are sent', () => {
  // The decoder above hands a canvas's size, never a bitmap to close
  vi.stubGlobal('ImageBitmap', class {});

  it('is the file itself, read again for the upload, and as large as the GM\'s view reads it on a desktop', async () => {
    const picture = await readFogPicture(vault({ 'looks/mist.webp': 'WEBP' }), 'looks/mist.webp');

    expect(picture).toEqual({ image: { bytes: new Uint8Array(4), mime: 'image/webp' }, width: 4096, height: 2048, file: 'looks/mist.webp' });
    expect(decoded).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), 'image/webp', FOG_PICTURE_SIDE);
  });

  it('is nothing for a missing file or one players cannot be sent', async () => {
    expect(await readFogPicture(vault({}), 'looks/gone.png')).toBeNull();
    expect(await readFogPicture(vault({ 'looks/mist.tiff': 'TIFF' }), 'looks/mist.tiff')).toBeNull();
  });
});
