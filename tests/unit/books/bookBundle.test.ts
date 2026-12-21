// JSZip needs Node's ArrayBuffer realm; jsdom's differs.
import { afterEach, expect, it, vi } from 'vitest';
import type { TFile } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { BookProvider } from '../../../src/app/api/apiTypes';
import { bookProvider } from '../../../src/app/books/bookProvider';
import { AssetService } from '../../../src/app/services/AssetService';
import { exportCollectionBundle, prepareCollectionExport } from '../../../src/app/services/collectionBundle/collectionExport';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const TOKEN_IMAGE = 'atlas-vtt/assets/goblin.webp';
// A PDF and a cover kept inside the collection's folder: even there, a book's files never travel.
const PDF = 'atlas-vtt/collections/Bestiary/Field Guide.pdf';
const COVER = 'atlas-vtt/collections/Bestiary/covers/a1.png';

const reader: BookProvider = {
  id: 'reader', open: () => undefined, add: () => undefined, drop: () => undefined, status: () => null,
  subscribe: () => () => undefined, forget: async () => undefined, collectionChanged: () => undefined,
};

afterEach(() => bookProvider.clear());

it('exports a collection without its books, their PDFs or covers', async () => {
  AssetService.resetInstance();
  const vault = createInMemoryApp({ files: { [TOKEN_IMAGE]: 'IMG', [PDF]: 'PDF', [COVER]: 'PNG' } });
  (vault.app.vault as { readBinary: unknown }).readBinary = async (file: TFile): Promise<ArrayBuffer> =>
    new TextEncoder().encode(vault.files.get(file.path) ?? '').buffer as ArrayBuffer;
  vault.app.metadataCache.getFileCache = vi.fn(() => null);
  const assets = AssetService.getInstance(vault.app);
  // The collection's folder holds files, so the vault check takes it in as a collection.
  await assets.initialize();
  await assets.addTokenAsset({ name: 'Goblin', imagePath: TOKEN_IMAGE, collection: 'Bestiary', tags: [] });
  const api = createAtlasApi(vault.app, () => vault.app, '1.0.0');
  api.books.setProvider(reader);
  await api.books.upsert({ id: 'a1', name: 'Field Guide', collectionId: 'Bestiary', coverPath: COVER, pdfPath: PDF });
  expect((await api.books.list()).map((book) => book.collectionId)).toEqual(['Bestiary']);

  const preview = await prepareCollectionExport(vault.app, assets, 'Bestiary');
  const bundle = await exportCollectionBundle(vault.app, assets, preview, { kind: 'release', version: preview.suggestedVersion });
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(await bundle.blob.arrayBuffer());
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string')) as { assets: Array<{ id: string; type: string }>; files: Array<{ vaultPath: string }> };

  expect(manifest.assets.map((asset) => asset.type)).toEqual(['token']);
  expect(manifest.files.map((file) => file.vaultPath)).toContain(TOKEN_IMAGE);
  expect(manifest.files.map((file) => file.vaultPath)).not.toEqual(expect.arrayContaining([PDF]));
  expect(manifest.files.map((file) => file.vaultPath)).not.toEqual(expect.arrayContaining([COVER]));
  const packed = Object.keys(zip.files);
  expect(packed.filter((path) => /\.pdf$|covers\/|books\.json/.test(path))).toEqual([]);
  expect(JSON.stringify(manifest)).not.toContain('Field Guide');
});
