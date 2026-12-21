// @vitest-environment jsdom
import { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { atlasView, layersOver, page, settle, workspaceOf } from './panelHarness';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

describe('stashing pinned book-page previews in PanelStash', () => {
  it('adds a stashed page card into PanelStash without creating a PanelFrame, restores on click, and disposes empty layer', async () => {
    const { app } = workspaceOf('floating');
    const { stand, host } = await atlasView();
    const layers = layersOver(app, stand);
    const onShow = vi.fn();
    const onClose = vi.fn();

    const remove = layers.stashCard({ label: 'Goblin Ambush', cover: 'data:image/jpeg;base64,thumb', onShow, onClose });
    await settle();

    expect(host.querySelectorAll('.asi-panel')).toHaveLength(0);
    expect(layers.keys()).toEqual([]);
    const card = host.querySelector<HTMLElement>('.asi-stash__card');
    expect(card).not.toBeNull();
    expect(card?.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,thumb');
    expect(host.querySelector<HTMLButtonElement>('.asi-stash__heap')?.getAttribute('aria-label')).toBe('Goblin Ambush');

    // Clicking the single-card heap restores it, calls onShow, and disposes the now-empty PanelLayer.
    act(() => { host.querySelector<HTMLButtonElement>('.asi-stash__heap')?.click(); });
    expect(onShow).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(host.querySelector('.asi-panel-layer')).toBeNull();
    expect(() => remove()).not.toThrow();
  });

  it('sits alongside stashed books in the same stash, supports closing via ×, and removes silently via remover', async () => {
    const { app } = workspaceOf('floating');
    const { stand, host } = await atlasView();
    const layers = layersOver(app, stand);
    const book = page({ key: 'book:1', label: () => 'Monster Manual', cover: () => 'app://cover.png' });
    await act(() => layers.open(book.panel));
    act(() => book.handle()!.stash());

    const showA = vi.fn();
    const closeA = vi.fn();
    const showB = vi.fn();
    const closeB = vi.fn();
    act(() => { layers.stashCard({ label: 'Page 7', cover: null, onShow: showA, onClose: closeA }); });
    const removeB = act(() => layers.stashCard({ label: 'Page 12', cover: 'data:image/jpeg;base64,p12', onShow: showB, onClose: closeB }));
    void removeB;

    // Three cards in one stash: Page 12 (newest), Page 7, Monster Manual.
    const heap = host.querySelector<HTMLButtonElement>('.asi-stash__heap')!;
    expect(heap.getAttribute('aria-label')).toBe('3 stashed books');
    expect(host.querySelectorAll('.asi-panel')).toHaveLength(1);
    expect(layers.keys()).toEqual(['book:1']);

    // Open stash column and close Page 7 with its × button.
    act(() => heap.click());
    const cards = [...host.querySelectorAll<HTMLElement>('.asi-stash__card')];
    const page7Card = cards.find((el) => el.querySelector('.asi-stash__face')?.getAttribute('aria-label') === 'Page 7')!;
    act(() => { page7Card.querySelector<HTMLButtonElement>('.asi-stash__close')?.click(); });
    expect(closeA).toHaveBeenCalledTimes(1);
    expect(showA).not.toHaveBeenCalled();
    expect(host.querySelectorAll('.asi-stash__card')).toHaveLength(2);

    // Silent removal of Page 12 invokes neither callback and keeps Monster Manual in the stash.
    act(() => {
      const rem = layers.stashCard({ label: 'Page 20', cover: null, onShow: showB, onClose: closeB });
      rem();
    });
    expect(showB).not.toHaveBeenCalled();
    expect(closeB).not.toHaveBeenCalled();
    expect(host.querySelectorAll('.asi-stash__card')).toHaveLength(2);

    // Closing the regular book leaves Page 12 alive in the layer; clicking Page 12 then disposes the layer.
    act(() => book.handle()!.close());
    await settle();
    expect(host.querySelector('.asi-panel-layer')).not.toBeNull();
    expect(host.querySelectorAll('.asi-stash__card')).toHaveLength(1);
    act(() => { host.querySelector<HTMLButtonElement>('.asi-stash__heap')?.click(); });
    expect(showB).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.asi-panel-layer')).toBeNull();
  });

  it('removes silently and disposes the layer when its remover is called, even before overlayHost resolves', async () => {
    const { app } = workspaceOf('floating');
    const { stand, host } = await atlasView();
    const layers = layersOver(app, stand);
    const onShow = vi.fn();
    const onClose = vi.fn();

    // Cancel before overlayHost resolves.
    const cancelEarly = layers.stashCard({ label: 'Early', cover: null, onShow, onClose });
    cancelEarly();
    await settle();
    expect(host.querySelector('.asi-panel-layer')).toBeNull();
    expect(onShow).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Remove after mount disposes the layer silently.
    const removeLater = layers.stashCard({ label: 'Later', cover: null, onShow, onClose });
    await settle();
    expect(host.querySelector('.asi-stash__card')).not.toBeNull();
    act(() => removeLater());
    expect(host.querySelector('.asi-panel-layer')).toBeNull();
    expect(onShow).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
