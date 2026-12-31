// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TFile } from 'obsidian';
import { StatblockList } from '../../src/app/packages/components/asset-manager/statblock-import/StatblockList';
import { StatblockImportContent } from '../../src/app/packages/components/asset-manager/statblock-import/StatblockImportContent';
import { VaultImageThumbnails } from '../../src/app/packages/components/asset-manager/vault-images/vaultImageThumbnails';
import type { StatblockImportCandidate } from '../../src/app/services/statblockImportCandidates';
import * as artStills from '../../src/app/services/artStills';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubLayout } from '../mocks/jsdomLayout';

stubLayout({ width: 800, height: 600 });
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

function createScrollHost(): HTMLDivElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return host;
}

describe('statblock list portraits', () => {
  it('loads portraits through VaultImageThumbnails with an AbortSignal, aborts on unmount, and shows fallback on failure', async () => {
    const { app } = createInMemoryApp({ files: { 'Art/goblin.png': 'png', 'Art/broken.png': 'bad' } });
    const resourceSpy = vi.spyOn(app.vault, 'getResourcePath');
    const pending = new Map<string, { signal: AbortSignal | undefined; resolve: (url: string | null) => void }>();
    const load = vi.fn((file: TFile, signal?: AbortSignal) => new Promise<string | null>((resolve) => {
      pending.set(file.path, { signal, resolve });
    }));
    const thumbnails = { load, peek: () => undefined, hold: () => () => undefined, reprioritize: vi.fn(), dispose: vi.fn() } as unknown as VaultImageThumbnails;
    const rows: StatblockImportCandidate[] = [
      { path: 'Bestiary/Goblin.md', name: 'Goblin', status: 'ready', detail: 'Ready', imagePath: 'Art/goblin.png' },
      { path: 'Bestiary/Broken.md', name: 'Broken', status: 'ready', detail: 'Ready', imagePath: 'Art/broken.png' },
    ];
    const scrollElement = createScrollHost();
    const view = render(
      <StatblockList
        app={app}
        rows={rows}
        selected={new Set()}
        queued={new Set()}
        disabled={false}
        scrollElement={scrollElement}
        thumbnails={thumbnails}
        onToggle={vi.fn()}
      />,
    );

    expect(load).toHaveBeenCalledTimes(2);
    expect(resourceSpy).not.toHaveBeenCalled();
    expect(pending.get('Art/goblin.png')?.signal?.aborted).toBe(false);
    expect(view.container.querySelectorAll('.atlas-statblock-import__pending-portrait')).toHaveLength(2);

    await act(async () => {
      pending.get('Art/goblin.png')!.resolve('blob:goblin-thumb');
      pending.get('Art/broken.png')!.resolve(null);
    });
    const imgs = view.container.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.getAttribute('src')).toBe('blob:goblin-thumb');

    // Unmounting while a request is still in flight aborts its signal.
    const inflightRows: StatblockImportCandidate[] = [
      { path: 'Bestiary/Troll.md', name: 'Troll', status: 'ready', detail: 'Ready', imagePath: 'Art/goblin.png' },
    ];
    const inflight = render(
      <StatblockList
        app={app}
        rows={inflightRows}
        selected={new Set()}
        queued={new Set()}
        disabled={false}
        scrollElement={scrollElement}
        thumbnails={thumbnails}
        onToggle={vi.fn()}
      />,
    );
    const signal = pending.get('Art/goblin.png')?.signal;
    expect(signal?.aborted).toBe(false);
    inflight.unmount();
    expect(signal?.aborted).toBe(true);
    scrollElement.remove();
  });

  it('keeps videos on artStills instead of sending them to VaultImageThumbnails', async () => {
    const { app } = createInMemoryApp({ files: { 'Art/wisp.webm': 'video-bytes' } });
    vi.spyOn(artStills, 'artSrc').mockReturnValue(null);
    const whenSpy = vi.spyOn(artStills, 'whenArtSrc').mockResolvedValue('blob:wisp-still');
    const load = vi.fn(async () => 'blob:unexpected');
    const thumbnails = { load, peek: () => undefined, hold: () => () => undefined, reprioritize: vi.fn(), dispose: vi.fn() } as unknown as VaultImageThumbnails;
    const scrollElement = createScrollHost();
    const view = render(
      <StatblockList
        app={app}
        rows={[{ path: 'Bestiary/Wisp.md', name: 'Wisp', status: 'ready', detail: 'Ready', imagePath: 'Art/wisp.webm' }]}
        selected={new Set()}
        queued={new Set()}
        disabled={false}
        scrollElement={scrollElement}
        thumbnails={thumbnails}
        onToggle={vi.fn()}
      />,
    );

    await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:wisp-still'));
    expect(whenSpy).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
    scrollElement.remove();
  });

  it('reloads a portrait when the image file mtime changes on disk', async () => {
    const { app } = createInMemoryApp({ files: { 'Art/dragon.png': 'v1' } });
    const load = vi.fn(async (file: TFile) => `blob:${file.path}@${file.stat.mtime}`);
    const thumbnails = { load, peek: () => undefined, hold: () => () => undefined, reprioritize: vi.fn(), dispose: vi.fn() } as unknown as VaultImageThumbnails;
    const scrollElement = createScrollHost();
    const row: StatblockImportCandidate = { path: 'Bestiary/Dragon.md', name: 'Dragon', status: 'ready', detail: 'Ready', imagePath: 'Art/dragon.png' };
    const view = render(
      <StatblockList app={app} rows={[row]} selected={new Set()} queued={new Set()} disabled={false} scrollElement={scrollElement} thumbnails={thumbnails} onToggle={vi.fn()} />,
    );
    await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:Art/dragon.png@1'));

    await app.vault.adapter.writeBinary('Art/dragon.png', new Uint8Array([1, 2, 3]).buffer);
    view.rerender(
      <StatblockList app={app} rows={[{ ...row }]} selected={new Set()} queued={new Set()} disabled={false} scrollElement={scrollElement} thumbnails={thumbnails} onToggle={vi.fn()} />,
    );
    await waitFor(() => expect(view.container.querySelector('img')?.getAttribute('src')).toBe('blob:Art/dragon.png@2'));
    expect(load).toHaveBeenCalledTimes(2);
    scrollElement.remove();
  });

  it('disposes its VaultImageThumbnails instance when StatblockImportContent unmounts', async () => {
    const { app } = createInMemoryApp({
      files: {
        'Bestiary/Goblin.md': '---\nstatblock: true\natlas-template: builtin:generic-creature\nname: Goblin\nimage: Art/goblin.png\n---\n',
        'Art/goblin.png': 'png',
      },
    });
    app.metadataCache.getFileCache = vi.fn((file: TFile) => (
      file.path === 'Bestiary/Goblin.md'
        ? { frontmatter: { statblock: true, 'atlas-template': 'builtin:generic-creature', name: 'Goblin', image: 'Art/goblin.png' } }
        : null
    ));
    vi.spyOn(VaultImageThumbnails.prototype, 'load').mockResolvedValue('blob:goblin');
    const disposeSpy = vi.spyOn(VaultImageThumbnails.prototype, 'dispose');
    const view = render(
      <StatblockImportContent app={app} queuedPaths={[]} onAdd={vi.fn()} onClose={vi.fn()} controller={new AbortController()} />,
    );
    await screen.findByRole('button', { name: 'Add 1 to import' });
    expect(disposeSpy).not.toHaveBeenCalled();
    view.unmount();
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it('asks for no portrait of rows it is flung past, and for those it stops at', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
    const files: Record<string, string> = {};
    const rows: StatblockImportCandidate[] = Array.from({ length: 200 }, (_, i) => {
      const img = `Art/pic-${i}.png`;
      files[img] = 'png';
      return { path: `Bestiary/${i}.md`, name: `Creature ${i}`, status: 'ready', detail: 'Ready', imagePath: img };
    });
    const { app } = createInMemoryApp({ files });
    const load = vi.fn(() => new Promise<string | null>(() => undefined));
    const thumbnails = { load, peek: () => undefined, hold: () => () => undefined, reprioritize: vi.fn(), dispose: vi.fn() } as unknown as VaultImageThumbnails;
    const scrollElement = createScrollHost();
    try {
      render(<StatblockList app={app} rows={rows} selected={new Set()} queued={new Set()} disabled={false} scrollElement={scrollElement} thumbnails={thumbnails} onToggle={vi.fn()} />);
      expect(load).toHaveBeenCalled();
      const asked = (): string[] => (load.mock.calls as unknown as [TFile][]).map(([file]) => file.path);
      // Fake timers drive both `performance.now()` and `requestAnimationFrame` in `useScrollMotion` so CPU load cannot slip a frame between fling steps.
      for (let top = 1000; top <= 8000; top += 1000) {
        act(() => {
          scrollElement.scrollTop = top;
          fireEvent.scroll(scrollElement);
          vi.advanceTimersByTime(12);
        });
      }
      // Once scrolling stops, advancing past the stillness window clears `fastScrolling` on the next frame.
      act(() => {
        vi.advanceTimersByTime(120);
      });
      expect(asked()).toContain('Art/pic-110.png');
      // Rows between the start and the stop, under the pointer for a moment each
      expect(asked().filter((path) => ['Art/pic-60.png', 'Art/pic-70.png', 'Art/pic-80.png'].includes(path))).toEqual([]);
    } finally {
      scrollElement.remove();
    }
  });
});
