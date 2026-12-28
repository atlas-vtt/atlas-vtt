// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TFile } from 'obsidian';
import { notifyImageProcessingDisposed } from '../../src/app/imageProcessing/imageProcessingDispose';
import { VaultImageContent } from '../../src/app/packages/components/asset-manager/vault-images/VaultImageContent';
import { clearVaultImageThumbnails, VaultImageThumbnails } from '../../src/app/packages/components/asset-manager/vault-images/vaultImageThumbnails';
import { VaultImageThumbnailCache } from '../../src/app/packages/components/asset-manager/vault-images/vaultImageThumbnailCache';
import { vaultImages } from '../../src/app/packages/components/asset-manager/vault-images/vaultImageFiles';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubLayout } from '../mocks/jsdomLayout';

const thumbnail = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/imageProcessing/imageProcessing', () => ({ renderThumbnail: thumbnail }));
stubLayout({ width: 800, height: 600 });

let nextUrlId = 0;
afterEach(() => {
  cleanup();
  clearVaultImageThumbnails();
});
beforeEach(() => {
  nextUrlId = 0;
  thumbnail.mockReset();
  thumbnail.mockResolvedValue(new ArrayBuffer(4));
  URL.createObjectURL = vi.fn(() => `blob:thumbnail-${++nextUrlId}`);
  URL.revokeObjectURL = vi.fn();
});

const FILES = {
  'Art/Goblin.png': 'art',
  'Maps/Cave.jpg': 'map',
  'Notes/Goblin.md': '# Goblin',
  'atlas-vtt/assets/goblin.webp': 'token art',
  'atlas-vtt/assets/thumbnails/goblin.webp': 'thumbnail',
};

function setup(queuedPaths: string[] = []) {
  const { app } = createInMemoryApp({ files: FILES });
  const controller = new AbortController();
  const onAdd = vi.fn();
  render(<VaultImageContent app={app} mode="token" queuedPaths={queuedPaths} onAdd={onAdd} onClose={vi.fn()} controller={controller} />);
  return { app, controller, onAdd };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function fileWithStat(path: string, stat: Partial<TFile['stat']>): TFile {
  const file = new TFile(path);
  file.stat = { ...file.stat, ...stat };
  return file;
}

it('offers the vault\'s images outside Atlas\' own folder, by path', () => {
  const { app } = createInMemoryApp({ files: FILES });
  expect(vaultImages(app).map((file) => file.path)).toEqual(['Art/Goblin.png', 'Maps/Cave.jpg']);
});

it('adds the chosen images as uploads and writes nothing to the vault', async () => {
  const { app, onAdd } = setup();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cave' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 to import' }));
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith([{ file: expect.any(File), vaultPath: 'Maps/Cave.jpg' }]));
  const [[[image]]] = onAdd.mock.calls as [[[{ file: File }]]];
  expect(image.file).toMatchObject({ name: 'Cave.jpg', type: 'image/jpeg' });
  expect(app.vault.adapter.write).not.toHaveBeenCalled();
});

it('keeps images already added out of another addition and searches by path', async () => {
  const { onAdd } = setup(['Art/Goblin.png']);
  expect((screen.getByRole('checkbox', { name: 'Select Goblin' }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'maps' } });
  expect(screen.queryByRole('checkbox', { name: 'Select Goblin' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Select all shown' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 to import' }));
  await waitFor(() => expect(onAdd).toHaveBeenCalledWith([expect.objectContaining({ vaultPath: 'Maps/Cave.jpg' })]));
});

it('adds nothing read after the creator stopped the addition', async () => {
  const { app, controller, onAdd } = setup();
  let finish!: (buffer: ArrayBuffer) => void;
  app.vault.readBinary = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Cave' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 to import' }));
  await act(async () => { controller.abort(); finish(new ArrayBuffer(1)); });
  expect(onAdd).not.toHaveBeenCalled();
});

it('reuses thumbnails across reopenings, invalidates when modified, and frees them on unload', async () => {
  const { app } = createInMemoryApp({ files: FILES });
  const first = new VaultImageThumbnails(app);
  const file = new TFile('Maps/Cave.jpg');
  const url = await first.load(file);
  expect(url).toBe('blob:thumbnail-1');
  expect(thumbnail).toHaveBeenCalledTimes(1);
  expect(thumbnail.mock.lastCall?.[2]).toMatchObject({ background: true });

  // Closing the picker keeps completed thumbnails for the next open without revoking them.
  first.dispose();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();

  const reopened = new VaultImageThumbnails(app);
  expect(reopened.peek(file)).toBe(url);
  expect(await reopened.load(file)).toBe(url);
  expect(thumbnail).toHaveBeenCalledTimes(1);

  // Modifying the file on disk invalidates the cached thumbnail.
  const modified = fileWithStat('Maps/Cave.jpg', { mtime: file.stat.mtime + 1000 });
  expect(reopened.peek(modified)).toBeUndefined();
  expect(await reopened.load(modified)).toBe('blob:thumbnail-2');
  expect(thumbnail).toHaveBeenCalledTimes(2);

  // Plugin unload revokes every cached thumbnail URL.
  notifyImageProcessingDisposed();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail-1');
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:thumbnail-2');
  expect(reopened.peek(modified)).toBeUndefined();
});

it('drops a queued request when its only caller aborts, and keeps running when another still waits', async () => {
  const { app } = createInMemoryApp({ files: { 'a.jpg': 'a', 'b.jpg': 'b', 'c.jpg': 'c', 'd.jpg': 'd', 'e.jpg': 'e' } });
  const reads = new Map<string, ReturnType<typeof deferred<ArrayBuffer>>>();
  app.vault.readBinary = vi.fn((file: TFile) => {
    const d = deferred<ArrayBuffer>();
    reads.set(file.path, d);
    return d.promise;
  });

  const thumbnails = new VaultImageThumbnails(app);
  const a = fileWithStat('a.jpg', { size: 500 });
  const b = fileWithStat('b.jpg', { size: 400 });
  const c = fileWithStat('c.jpg', { size: 300 });
  const d = fileWithStat('d.jpg', { size: 200 });
  const e = fileWithStat('e.jpg', { size: 100 });

  // First three occupy the concurrent read slots; d and e wait in the queue.
  const pA = thumbnails.load(a);
  const pB = thumbnails.load(b);
  const pC = thumbnails.load(c);
  const abortD = new AbortController();
  const pD = thumbnails.load(d, abortD.signal);
  const abortE1 = new AbortController();
  const abortE2 = new AbortController();
  const pE1 = thumbnails.load(e, abortE1.signal);
  const pE2 = thumbnails.load(e, abortE2.signal);

  // Let the microtask pump start reading a, b and c, leaving d and e queued.
  await Promise.resolve();
  expect(reads.has('a.jpg')).toBe(true);
  expect(reads.has('b.jpg')).toBe(true);
  expect(reads.has('c.jpg')).toBe(true);
  expect(reads.has('d.jpg')).toBe(false);
  expect(reads.has('e.jpg')).toBe(false);

  // Aborting d's sole caller removes it from the queue before it is ever read.
  abortD.abort();
  expect(await pD).toBeNull();

  // Aborting one caller of e resolves only that caller; e still completes for the second caller.
  abortE1.abort();
  expect(await pE1).toBeNull();

  reads.get('a.jpg')!.resolve(new ArrayBuffer(1));
  reads.get('b.jpg')!.resolve(new ArrayBuffer(1));
  reads.get('c.jpg')!.resolve(new ArrayBuffer(1));
  await waitFor(() => expect(reads.has('e.jpg')).toBe(true));
  reads.get('e.jpg')!.resolve(new ArrayBuffer(1));

  expect(await pA).toBeTruthy();
  expect(await pB).toBeTruthy();
  expect(await pC).toBeTruthy();
  expect(await pE2).toBeTruthy();
  expect(reads.has('d.jpg')).toBe(false);
});

it('skips rendering when a request aborts while its file is being read', async () => {
  const { app } = createInMemoryApp({ files: { 'slow.png': 'png' } });
  const read = deferred<ArrayBuffer>();
  app.vault.readBinary = vi.fn(() => read.promise);

  const thumbnails = new VaultImageThumbnails(app);
  const abort = new AbortController();
  const pending = thumbnails.load(new TFile('slow.png'), abort.signal);
  await Promise.resolve();
  expect(app.vault.readBinary).toHaveBeenCalledTimes(1);

  abort.abort();
  expect(await pending).toBeNull();
  read.resolve(new ArrayBuffer(8));
  await Promise.resolve();
  await Promise.resolve();
  expect(thumbnail).not.toHaveBeenCalled();
});

it('loads in-view cards ahead of overscan cards queued earlier in the same commit', async () => {
  const { app } = createInMemoryApp({ files: { 'overscan.jpg': 'o', 'visible.jpg': 'v' } });
  const readOrder: string[] = [];
  app.vault.readBinary = vi.fn(async (file: TFile) => {
    readOrder.push(file.path);
    return new ArrayBuffer(1);
  });

  const thumbnails = new VaultImageThumbnails(app);
  const pOverscan = thumbnails.load(fileWithStat('overscan.jpg', { size: 10_000 }), undefined, { rank: 2 });
  const pVisible = thumbnails.load(fileWithStat('visible.jpg', { size: 100 }), undefined, { rank: 0 });
  await Promise.all([pOverscan, pVisible]);

  expect(readOrder).toEqual(['visible.jpg', 'overscan.jpg']);
});

it('tags SVG sources with image/svg+xml so the main-thread rasterizer handles them', async () => {
  const { app } = createInMemoryApp({ files: { 'Art/Crest.svg': '<svg/>' } });
  const thumbnails = new VaultImageThumbnails(app);
  await thumbnails.load(new TFile('Art/Crest.svg'));
  const source = thumbnail.mock.calls[0]?.[0] as Blob;
  expect(source).toBeInstanceOf(Blob);
  expect(source.type).toBe('image/svg+xml');
});

it('evicts least-recently-used thumbnails when bounded cache limits are exceeded', () => {
  const cache = new VaultImageThumbnailCache({ maxEntries: 2, maxBytes: 100 });
  cache.set('a', 'blob:a', 40);
  cache.set('b', 'blob:b', 40);
  // Touch 'a' so 'b' becomes least-recently-used.
  expect(cache.get('a')).toBe('blob:a');
  cache.set('c', 'blob:c', 40);

  expect(cache.get('b')).toBeUndefined();
  expect(cache.get('a')).toBe('blob:a');
  expect(cache.get('c')).toBe('blob:c');
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:b');

  // Adding a large entry exceeding maxBytes evicts until total bytes fit.
  cache.set('d', 'blob:d', 80);
  expect(cache.bytes).toBeLessThanOrEqual(100);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:a');
});

it('shows no thumbnail for an image the workers cannot read', async () => {
  thumbnail.mockRejectedValue(new Error('cannot decode'));
  const { app } = createInMemoryApp({ files: FILES });
  expect(await new VaultImageThumbnails(app).load(new TFile('Art/Goblin.png'))).toBeNull();
});

it('lays a large vault out in rows of cards and mounts only the rows in view', () => {
  const files = Object.fromEntries(Array.from({ length: 600 }, (_, index) => [`Art/${String(index).padStart(3, '0')}.png`, 'art']));
  const { app } = createInMemoryApp({ files });
  const { container } = render(<VaultImageContent app={app} mode="map" queuedPaths={[]} onAdd={vi.fn()} onClose={vi.fn()} controller={new AbortController()} />);
  const rows = container.querySelectorAll('.atlas-vault-images__row');
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0]!.querySelectorAll('.atlas-asset-card').length).toBeGreaterThan(1);
  expect(container.querySelectorAll('.atlas-asset-card').length).toBeLessThan(100);
});
