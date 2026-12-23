import { describe, expect, it, vi } from 'vitest';
import { TFile, type App } from 'obsidian';
import { assetNameFromFileName, imageExtension, storedArtExtension } from '../../src/app/services/assetImageFiles';
import { ArtBatch, overwriteStoredImage } from '../../src/app/services/storedArt';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const image = (...parts: number[][]): ArrayBuffer => new Uint8Array(parts.flat()).buffer;
const text = (value: string): number[] => [...value].map(c => c.charCodeAt(0));
const u16le = (n: number): number[] => [n & 0xff, n >> 8];
const u32be = (n: number): number[] => [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const u32le = (n: number): number[] => u32be(n).reverse();
/** Stores `bytes` as art for a new asset called `name`, and returns where. */
const writeAssetImage = async (app: App, name: string, bytes: ArrayBuffer): Promise<string> => (await new ArtBatch<never>(app, null).write({ name, bytes })).imagePath;

const png = image([0x89], text('PNG\r\n\x1a\n'), u32be(13), text('IHDR'), u32be(4000), u32be(3000));
const jpeg = image([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x0b, 0xb8, 0x0f, 0xa0, 3], new Array(12).fill(0));
const webp = image(text('RIFF'), u32le(100), text('WEBP'), text('VP8 '), u32le(10), [0, 0, 0, 0x9d, 0x01, 0x2a, ...u16le(2048), ...u16le(1024)]);

describe('stored image files', () => {
  it('name an image by the format of its bytes', () => {
    expect(imageExtension(png)).toBe('png');
    expect(imageExtension(jpeg)).toBe('jpg');
    expect(imageExtension(webp)).toBe('webp');
    expect(imageExtension(image(text('GIF89a'), [64, 1, 200, 0]))).toBe('gif');
  });

  it('name a video by its container, and an AVIF or HEIF picture as no video', () => {
    expect(storedArtExtension(image([0x1a, 0x45, 0xdf, 0xa3], u32be(0)))).toBe('webm');
    expect(storedArtExtension(image(u32be(24), text('ftypisom'), u32be(512)))).toBe('mp4');
    expect(storedArtExtension(image(u32be(24), text('ftypM4V '), u32be(1)))).toBe('mp4');
    expect(storedArtExtension(image(u32be(24), text('ftypavif'), u32be(0)))).not.toBe('mp4');
    expect(storedArtExtension(image(u32be(24), text('ftypheic'), u32be(0)))).not.toBe('mp4');
    expect(storedArtExtension(png)).toBe('png');
  });

  it('name a kept video whose bytes name no format by the file it came as, and known bytes by what they are', () => {
    // An MP4 written the QuickTime way starts with a `wide` and an `mdat` box, not with `ftyp`.
    const quickTime = image(u32be(8), text('wide'), u32be(4096), text('mdat'), u32be(0));
    expect(storedArtExtension(quickTime, 'Wisp.mp4')).toBe('mp4');
    expect(storedArtExtension(quickTime, 'Wisp.M4V')).toBe('mp4');
    expect(storedArtExtension(quickTime, 'Wisp.webm')).toBe('webm');
    expect(storedArtExtension(quickTime, 'wisp.png')).toBe('webp');
    expect(storedArtExtension(quickTime)).toBe('webp');
    expect(storedArtExtension(png, 'renamed.mp4')).toBe('png');
    expect(storedArtExtension(image([0x1a, 0x45, 0xdf, 0xa3], u32be(0)), 'renamed.mp4')).toBe('webm');
  });

  it('keep an imported map in its own format', async () => {
    const { app } = createInMemoryApp();
    expect(await writeAssetImage(app, 'Region map', png)).toMatch(/^atlas-vtt\/assets\/Region_map_\d+_[a-z0-9]+\.png$/);
    expect(await writeAssetImage(app, 'Battle map', jpeg)).toMatch(/\.jpg$/);
    expect(await writeAssetImage(app, 'Goblin', webp)).toMatch(/\.webp$/);
  });

  it('give back the name an image was stored under, without the suffix that made it unique', async () => {
    const { app } = createInMemoryApp();
    const stored = await writeAssetImage(app, 'Old Mill', png);
    expect(assetNameFromFileName(stored.split('/').pop()!)).toBe('Old Mill');
    expect(assetNameFromFileName('old_Old_Millmill_1790813323186_13r14n.webp')).toBe('old Old Millmill');
    expect(assetNameFromFileName('goblin-archer_2.png')).toBe('goblin archer 2');
    expect(assetNameFromFileName('Map 1790813323186.jpg')).toBe('Map 1790813323186');
  });

  it('rename a stored image to the format of the image written over it', async () => {
    const { app, files } = createInMemoryApp({ files: { 'atlas-vtt/assets/map.webp': 'old', 'atlas-vtt/assets/scan.jpeg': 'old' } });

    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/map.webp', png)).toBe('atlas-vtt/assets/map.png');
    expect(files.has('atlas-vtt/assets/map.webp')).toBe(false);
    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/scan.jpeg', jpeg)).toBe('atlas-vtt/assets/scan.jpeg');
    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/gone.webp', webp)).toBeNull();
    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/map.png', image(text('GIF89a'), [64, 1, 200, 0]))).toBe('atlas-vtt/assets/map.gif');
    const mp4 = image(u32be(24), text('ftypisom'), u32be(512));
    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/map.gif', mp4)).toBe('atlas-vtt/assets/map.mp4');
    files.set('atlas-vtt/assets/clip.M4V', 'old');
    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/clip.M4V', mp4)).toBe('atlas-vtt/assets/clip.M4V');
  });

  it('give a stored still the name of a kept video whose bytes name no format', async () => {
    const { app, files } = createInMemoryApp({ files: { 'atlas-vtt/assets/wisp.webp': 'old' } });
    const quickTime = image(u32be(8), text('wide'), u32be(4096), text('mdat'), u32be(0));

    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/wisp.webp', quickTime, 'Wisp.mp4')).toBe('atlas-vtt/assets/wisp.mp4');
    expect(files.has('atlas-vtt/assets/wisp.webp')).toBe(false);
  });

  it('put the old art back when the file cannot take the name of its new format', async () => {
    const { app, files } = createInMemoryApp();
    await app.vault.createBinary('atlas-vtt/assets/map.webp', webp);
    vi.mocked(app.fileManager.renameFile).mockRejectedValueOnce(new Error('EBUSY: resource busy or locked, rename'));

    await expect(overwriteStoredImage(app, 'atlas-vtt/assets/map.webp', png)).rejects.toThrow('EBUSY');

    expect(new Uint8Array(await app.vault.readBinary(app.vault.getAbstractFileByPath('atlas-vtt/assets/map.webp') as TFile))).toEqual(new Uint8Array(webp));
    expect(files.has('atlas-vtt/assets/map.png')).toBe(false);
  });

  it('take the art as stored when the rename fails after it moved the file, so a second save writes no second file', async () => {
    const { app, files } = createInMemoryApp();
    await app.vault.createBinary('atlas-vtt/assets/map.webp', webp);
    const rename = vi.mocked(app.fileManager.renameFile).getMockImplementation()!;
    vi.mocked(app.fileManager.renameFile).mockImplementationOnce(async (file, path) => {
      await rename(file, path);
      throw new Error('A note linking the file could not be updated');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/map.webp', png)).toBe('atlas-vtt/assets/map.png');

    expect(logged).toHaveBeenCalledOnce();
    expect(files.has('atlas-vtt/assets/map.webp')).toBe(false);
    expect(new Uint8Array(await app.vault.readBinary(app.vault.getAbstractFileByPath('atlas-vtt/assets/map.png') as TFile))).toEqual(new Uint8Array(png));
    logged.mockRestore();
  });

  it('report the rename that failed when the old art cannot be put back either', async () => {
    const { app } = createInMemoryApp();
    await app.vault.createBinary('atlas-vtt/assets/map.webp', webp);
    vi.mocked(app.fileManager.renameFile).mockRejectedValueOnce(new Error('EBUSY: resource busy or locked, rename'));
    const write = vi.mocked(app.vault.modifyBinary).getMockImplementation()!;
    vi.mocked(app.vault.modifyBinary).mockImplementationOnce(write).mockRejectedValueOnce(new Error('ENOSPC: no space left'));

    await expect(overwriteStoredImage(app, 'atlas-vtt/assets/map.webp', png)).rejects.toThrow('EBUSY');
  });

  it('do not read a large stored video to put it back: it would hold the old and the new art in memory at once', async () => {
    const { app } = createInMemoryApp();
    await app.vault.createBinary('atlas-vtt/assets/river.webm', image([0x1a, 0x45, 0xdf, 0xa3], u32be(0)));
    const handle = app.vault.getAbstractFileByPath('atlas-vtt/assets/river.webm') as TFile;
    handle.stat = { ...handle.stat, size: 200 * 1024 * 1024 };
    vi.mocked(app.vault.getAbstractFileByPath).mockReturnValueOnce(handle);
    vi.mocked(app.vault.readBinary).mockClear();

    expect(await overwriteStoredImage(app, 'atlas-vtt/assets/river.webm', image(u32be(24), text('ftypisom'), u32be(512)))).toBe('atlas-vtt/assets/river.mp4');

    expect(app.vault.readBinary).not.toHaveBeenCalled();
  });

  it('put the old art back under the old name when the handle took another path during the write', async () => {
    const { app, files } = createInMemoryApp();
    await app.vault.createBinary('atlas-vtt/assets/map.webp', webp);
    // As Obsidian: the handle a save holds takes the new path when the file is renamed under it.
    const handle = app.vault.getAbstractFileByPath('atlas-vtt/assets/map.webp') as TFile;
    vi.mocked(app.vault.getAbstractFileByPath).mockReturnValueOnce(handle);
    const write = vi.mocked(app.vault.modifyBinary).getMockImplementation()!;
    vi.mocked(app.vault.modifyBinary).mockImplementationOnce(async (file, data) => {
      await write(file, data);
      handle.path = 'atlas-vtt/assets/elsewhere.png';
    });
    vi.mocked(app.fileManager.renameFile).mockRejectedValueOnce(new Error('EBUSY: resource busy or locked, rename'));

    await expect(overwriteStoredImage(app, 'atlas-vtt/assets/map.webp', png)).rejects.toThrow('EBUSY');

    expect(new Uint8Array(await app.vault.readBinary(app.vault.getAbstractFileByPath('atlas-vtt/assets/map.webp') as TFile))).toEqual(new Uint8Array(webp));
    expect([...files.keys()]).toEqual(['atlas-vtt/assets/map.webp']);
  });
});
