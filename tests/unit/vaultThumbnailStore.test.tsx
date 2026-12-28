// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TFile } from 'obsidian';
import { useScrollMotion } from '../../src/app/packages/components/asset-manager/hooks/useScrollMotion';
import { useVaultThumbnail } from '../../src/app/packages/components/asset-manager/vault-images/useVaultThumbnail';
import { VaultImageGrid } from '../../src/app/packages/components/asset-manager/vault-images/VaultImageGrid';
import { VaultImageThumbnails } from '../../src/app/packages/components/asset-manager/vault-images/vaultImageThumbnails';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubLayout } from '../mocks/jsdomLayout';

vi.mock('../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/app/imageProcessing/imageProcessing')>(),
  renderThumbnail: async () => new Uint8Array(1000).buffer,
}));
stubLayout({ width: 800, height: 600 });

const revoked: string[] = [];
let made = 0;
beforeEach(() => {
  revoked.length = 0;
  made = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++made}`);
  URL.revokeObjectURL = vi.fn((url: string) => { revoked.push(url); });
});
afterEach(cleanup);

/** A vault of these pictures, whose reads end when the test says so. */
function vault(names: readonly string[]) {
  const { app } = createInMemoryApp({ files: Object.fromEntries(names.map((name) => [name, 'art'])) });
  const reads: { path: string; end: () => void; fail: () => void }[] = [];
  app.vault.readBinary = vi.fn((file: TFile) => new Promise<ArrayBuffer>((resolve, reject) => {
    reads.push({ path: file.path, end: () => resolve(new ArrayBuffer(1)), fail: () => reject(new Error('locked')) });
  }));
  const file = (name: string): TFile => app.vault.getAbstractFileByPath(name) as TFile;
  return { app, reads, file };
}
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('thumbnails of vault images', () => {
  it('keeps the picture of a card that shows it, however many others are made after it', async () => {
    const { app, file } = vault(['a.png', 'b.png', 'c.png', 'd.png']);
    app.vault.readBinary = vi.fn(async () => new ArrayBuffer(1));
    const thumbnails = new VaultImageThumbnails(app, { maxEntries: 2, maxBytes: 1e6 });
    const letGo = thumbnails.hold(file('a.png'));
    const shown = await thumbnails.load(file('a.png'));
    for (const name of ['b.png', 'c.png', 'd.png']) await thumbnails.load(file(name));
    expect(revoked).not.toContain(shown);
    expect(thumbnails.peek(file('a.png'))).toBe(shown);
    letGo();
    await thumbnails.load(file('b.png'));
    await thumbnails.load(file('c.png'));
    expect(revoked).toContain(shown);
  });

  it('makes a picture asked for again once, though the request dropped before it ends later', async () => {
    const { app, reads, file } = vault(['a.png']);
    const thumbnails = new VaultImageThumbnails(app, { maxEntries: 9, maxBytes: 1e6 });
    const first = new AbortController();
    const dropped = thumbnails.load(file('a.png'), first.signal);
    await turn();
    first.abort();
    expect(await dropped).toBeNull();
    const again = thumbnails.load(file('a.png'));
    await turn();
    reads[0]!.end();
    await turn();
    const third = thumbnails.load(file('a.png'));
    await turn();
    expect(reads).toHaveLength(2);
    reads[1]!.end();
    expect(await third).toBe(await again);
    expect(revoked).toEqual([]);
  });

  it('shows a picture that could not be read once it can, in a list opened later', async () => {
    const { app, reads, file } = vault(['a.png']);
    const limits = { maxEntries: 9, maxBytes: 1e6 };
    const thumbnails = new VaultImageThumbnails(app, limits);
    const locked = thumbnails.load(file('a.png'));
    await turn();
    reads[0]!.fail();
    expect(await locked).toBeNull();
    const later = thumbnails.load(file('a.png'));
    await turn();
    reads[1]!.end();
    expect(await later).toMatch(/^blob:/);
  });

  it('goes on reading large pictures after one became smaller while it was read', async () => {
    const { app, reads, file } = vault(['large.png', 'next.png']);
    const size = (name: string, bytes: number): void => { file(name).stat.size = bytes; };
    size('large.png', 12 * 1024 * 1024);
    size('next.png', 9 * 1024 * 1024);
    const thumbnails = new VaultImageThumbnails(app, { maxEntries: 9, maxBytes: 1e6 });
    const large = thumbnails.load(file('large.png'));
    await turn();
    size('large.png', 1024);
    reads[0]!.end();
    await large;
    void thumbnails.load(file('next.png'));
    await turn();
    expect(reads.map(({ path }) => path)).toEqual(['large.png', 'next.png']);
  });
});

describe('a row that shows a thumbnail', () => {
  it('shows none that was given back once the window is zoomed, and the sharper one when it is made', async () => {
    const { app, file } = vault(['a.png', 'b.png', 'c.png']);
    app.vault.readBinary = vi.fn(async () => new ArrayBuffer(1));
    const thumbnails = new VaultImageThumbnails(app, { maxEntries: 1, maxBytes: 1e6 });
    const Row = ({ rank }: { rank: number }): React.JSX.Element => <img alt="" src={useVaultThumbnail(file('a.png'), thumbnails, { rank, paused: false }) ?? ''} />;
    const { container, rerender } = render(<Row rank={1} />);
    const src = (): string => container.querySelector('img')!.getAttribute('src') ?? '';
    await waitFor(() => expect(src()).toMatch(/^blob:/));
    const ratio = window.devicePixelRatio;
    try {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 2 });
      rerender(<Row rank={0} />);
      await waitFor(() => expect(src()).toBe('blob:2'));
      await act(async () => { await thumbnails.load(file('b.png')); await thumbnails.load(file('c.png')); });
      rerender(<Row rank={1} />);
      expect(revoked).not.toContain(src());
    } finally { Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: ratio }); }
  });
});

describe('a list flung fast', () => {
  /** Flings `element` for some frames. */
  async function fling(element: HTMLElement, from: number): Promise<void> {
    for (let step = 1; step <= 5; step++) {
      await act(async () => {
        element.scrollTop = from + step * 1000;
        fireEvent.scroll(element);
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
  }

  it('says that it stopped, also when the list it followed went away meanwhile', async () => {
    const seen: boolean[] = [];
    const Probe = ({ element }: { element: HTMLElement }): null => { seen.push(useScrollMotion(element).fastScrolling); return null; };
    const [first, second] = [document.body.appendChild(document.createElement('div')), document.body.appendChild(document.createElement('div'))];
    const { rerender } = render(<Probe element={first} />);
    await fling(first, 0);
    expect(seen).toContain(true);
    rerender(<Probe element={second} />);
    await waitFor(() => expect(seen.at(-1)).toBe(false));
  });

  it('keeps the focus of a card that stays in view', async () => {
    const names = Array.from({ length: 400 }, (_, i) => `pic-${String(i).padStart(3, '0')}.png`);
    const { app, file } = vault(names);
    const scroll = document.body.appendChild(document.createElement('div'));
    const view = render(
      <VaultImageGrid files={names.map(file)} thumbnails={new VaultImageThumbnails(app)} pick={{ kind: 'many', selected: new Set(), queued: new Set(), onToggle: vi.fn() }} disabled={false} scrollElement={scroll} />,
    );
    const box = view.container.querySelector<HTMLInputElement>('input')!;
    box.focus();
    for (let step = 1; step <= 4; step++) {
      await act(async () => {
        scroll.scrollTop = step * 61;
        fireEvent.scroll(scroll);
        await new Promise((resolve) => setTimeout(resolve, 4));
      });
    }
    expect(box.isConnected).toBe(true);
    expect(document.activeElement).toBe(box);
  });
});
