// @vitest-environment jsdom
import { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { App, Scope } from 'obsidian';
import type { Atlas } from '../../src/atlas/atlas';
import { assetManagerOf, viewsOf } from '../../src/atlas/atlasViews';
import { t } from '../../src/i18n';
import { PanelLayers } from '../../src/panels/PanelLayers';
import { Notice } from '../mocks/obsidian';
import { atlasWith } from '../scanJob/scanFixtures';
import type { AtlasStandIn } from '../support/atlasApi';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { atlasView, button, layersOver, page, pressEscape, settle, workspaceOf } from './panelHarness';

/**
 * Panel layers over `stand` whose `overlayHost` answers once `answer` is called, as Atlas answers after it has brought
 * its view forward, `beforeAnswer` running just before the answer arrives; `unload` takes Atlas away meanwhile.
 */
function layersWaiting(app: App, stand: AtlasStandIn, beforeAnswer: () => void = () => undefined): { layers: PanelLayers; answer: () => Promise<void>; unload: () => void } {
  let go = (): void => undefined;
  const asked = new Promise<void>((resolve) => { go = resolve; });
  const views = viewsOf({
    views: {
      overlayHost: () => asked.then(async () => {
        const host = await stand.api.views.overlayHost();
        beforeAnswer();
        return host;
      }),
    },
  });
  let atlas: Atlas | null = atlasWith({ views, assetManager: assetManagerOf(stand.api as never) });
  const layers = unloadAfterTest(new PanelLayers(app, () => atlas));
  return { layers, answer: () => act(async () => { go(); await settle(); }), unload: () => { atlas = null; } };
}

/** The keys registered on Obsidian's root scope: a layer registers Escape there while it stands. */
const rootKeys = (app: App): unknown[] => (app.scope as Scope & { keys: unknown[] }).keys;

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

describe('a book\'s panel over the Atlas view', () => {
  it('mounts into a host in the layer Atlas lays over its view, with its close button, after Atlas\'s asset manager closed', async () => {
    const { app } = workspaceOf();
    const { stand, host } = await atlasView();
    const shown = page();
    await act(() => layersOver(app, stand).open(shown.panel));
    expect(host.contains(shown.host())).toBe(true);
    expect(shown.host()?.textContent).toBe('A page');
    expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Book');
    expect(button(host, 'Close (W)').closest('.asi-panel')).not.toBeNull();
    expect(document.activeElement).toBe(shown.host());
    expect([shown.log, stand.closes.count]).toEqual([['mount'], 1]);
  });

  it('shows nothing where Atlas has no views', async () => {
    const { app } = workspaceOf();
    const shown = page();
    await expect(layersOver(app, null).open(shown.panel)).resolves.toBeNull();
    expect(shown.log).toEqual([]);
  });

  it('closes on its close button and on Escape, calls onClose at once and tears the page down after its exit', async () => {
    for (const close of ['button', 'escape'] as const) {
      const { app } = workspaceOf();
      const { stand, host } = await atlasView();
      const shown = page();
      await act(() => layersOver(app, stand).open(shown.panel));
      if (close === 'button') act(() => button(host, 'Close (W)').click());
      else pressEscape(app, shown.host()!.querySelector('.page-content')!);
      expect(shown.log).toEqual(['mount', 'close']);
      await settle();
      expect(shown.log).toEqual(['mount', 'close', 'teardown']);
      expect(host.querySelector('.asi-panel-layer')).toBeNull();
      expect((app.scope as Scope & { keys: unknown[] }).keys).toEqual([]);
      document.body.replaceChildren();
    }
  });

  it('stays open on an Escape a layer over it or a control in it took', async () => {
    const { app } = workspaceOf();
    const { stand } = await atlasView();
    const shown = page();
    await act(() => layersOver(app, stand).open(shown.panel));
    const content = shown.host()!.querySelector('.page-content')!;
    pressEscape(app, content, { taken: true });
    pressEscape(app, content, { prevented: true });
    await settle();
    expect(shown.log).toEqual(['mount']);
    pressEscape(app, content);
    expect(shown.log).toEqual(['mount', 'close']);
  });

  it('shows several pages at once, in one layer of the view, which goes with the last', async () => {
    const { app } = workspaceOf();
    const { stand, host } = await atlasView();
    const layers = layersOver(app, stand);
    const first = page({ key: 'book:1' });
    const second = page({ key: 'book:2' });
    await act(() => layers.open(first.panel));
    await act(() => layers.open(second.panel));
    expect(host.querySelectorAll('.asi-panel-layer')).toHaveLength(1);
    expect(host.querySelectorAll('.asi-panel')).toHaveLength(2);
    expect(layers.keys()).toEqual(['book:1', 'book:2']);
    act(() => first.handle()!.close());
    await settle();
    expect(host.querySelector('.asi-panel-layer')).not.toBeNull();
    act(() => second.handle()!.close());
    await settle();
    expect(host.querySelector('.asi-panel-layer')).toBeNull();
  });

  it('contains a page that throws while mounting: a notice, and it closes cleanly', async () => {
    const { app } = workspaceOf();
    const { stand, host } = await atlasView();
    const onClose = vi.fn();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Notice.shown = [];
    const handle = await act(() => layersOver(app, stand).open({ key: 'broken', label: () => 'Broken', cover: () => null, mount: () => { throw new Error('broken page'); }, onClose }));
    await settle();
    expect(Notice.shown).toEqual([t('panel.failed')]);
    expect(onClose).toHaveBeenCalledOnce();
    expect(host.querySelector('.asi-panel')).toBeNull();
    expect(() => handle?.close()).not.toThrow();
    error.mockRestore();
  });

  it('is a modal layer only while its tab is the active one', async () => {
    const { app, activate } = workspaceOf();
    const { stand, leafEl, host } = await atlasView();
    const other = document.body.createDiv({ cls: 'workspace-leaf' });
    other.createDiv({ cls: 'workspace-leaf-content' });
    await act(() => layersOver(app, stand).open(page().panel));
    const modal = (): string | null => host.querySelector('[role="dialog"]')?.getAttribute('aria-modal') ?? null;
    expect(modal()).toBe('true');
    act(() => activate(other));
    expect(modal()).toBe('false');
    act(() => activate(leafEl));
    expect(modal()).toBe('true');
  });

  it('goes at once with its view', async () => {
    const { app } = workspaceOf();
    const { stand } = await atlasView();
    const shown = page();
    const layers = layersOver(app, stand);
    await act(() => layers.open(shown.panel));
    act(() => stand.closeView());
    expect([shown.log, layers.keys()]).toEqual([['mount', 'close', 'teardown'], []]);
  });

  it('opens no panel for a key closed while it waited for Atlas\'s view', async () => {
    const { app } = workspaceOf();
    const { stand } = await atlasView();
    const shown = page();
    const layers = layersOver(app, stand);
    const opening = layers.open(shown.panel);
    layers.close(shown.panel.key);
    await expect(act(() => opening)).resolves.toBeNull();
    expect([shown.log, layers.keys()]).toEqual([[], []]);
  });

  it('opens no panel for a key whose panel the user closed by its own button while another open of it waited', async () => {
    const { app } = workspaceOf('floating');
    const { stand, host } = await atlasView();
    const shown = page();
    const layers = layersOver(app, stand);
    await act(() => layers.open(shown.panel));
    const again = layers.open(shown.panel);
    act(() => host.querySelector<HTMLButtonElement>('.asi-panel__close')?.click());
    await expect(act(() => again)).resolves.toBeNull();
    await settle();
    expect([layers.keys(), shown.log]).toEqual([[], ['mount', 'close', 'teardown']]);
  });

  it('opens no panel for a key closed while two opens of it waited for Atlas\'s view', async () => {
    const { app } = workspaceOf();
    const { stand, host } = await atlasView();
    const { layers, answer } = layersWaiting(app, stand);
    const shown = page();
    const opening = [layers.open(shown.panel), layers.open(shown.panel)];
    layers.close(shown.panel.key);
    await answer();
    await expect(Promise.all(opening)).resolves.toEqual([null, null]);
    expect([shown.log, layers.keys(), host.querySelector('.asi-panel-layer')]).toEqual([[], [], null]);
  });

  it('opens nothing, and leaves nothing behind, when the importer let go while a panel waited for Atlas\'s view', async () => {
    const { app } = workspaceOf();
    const { stand, host } = await atlasView();
    const { layers, answer } = layersWaiting(app, stand);
    const shown = page();
    const opening = layers.open(shown.panel);
    layers.release();
    await answer();
    await expect(opening).resolves.toBeNull();
    expect([shown.log, layers.keys(), host.querySelector('.asi-panel-layer'), rootKeys(app)]).toEqual([[], [], null, []]);
    await expect(act(() => layers.open(page().panel))).resolves.toBeNull();
  });

  it('opens nothing over a view that closed, or an Atlas that went, while the panel waited for it', async () => {
    for (const going of ['view', 'atlas'] as const) {
      const { app } = workspaceOf();
      const { stand } = await atlasView();
      // Atlas answers with the host of the view it brought forward, which closes or goes with Atlas before the answer arrives.
      const { layers, answer, unload } = layersWaiting(app, stand, () => {
        if (going === 'view') stand.closeView();
        else unload();
      });
      const shown = page();
      const opening = layers.open(shown.panel);
      const host = stand.overlay()!;
      await answer();
      await expect(opening).resolves.toBeNull();
      expect([shown.log, layers.keys(), host.querySelector('.asi-panel-layer'), rootKeys(app)]).toEqual([[], [], null, []]);
      document.body.replaceChildren();
    }
  });

  it('moves the panel of a key open over another of Atlas\'s views to the one Atlas brings forward, its page mounted anew there', async () => {
    const { app } = workspaceOf();
    const { stand, host: first } = await atlasView();
    const layers = layersOver(app, stand);
    const before = page();
    await act(() => layers.open(before.panel));
    stand.views.open();
    const after = page();
    await act(() => layers.open(after.panel));
    await settle();
    const second = stand.overlay()!;
    expect([before.log, after.log, layers.keys()]).toEqual([['mount', 'close', 'teardown'], ['mount'], ['book:1']]);
    expect([first.querySelector('.asi-panel-layer'), second.contains(after.host())]).toEqual([null, true]);
  });

  it('closes Atlas\'s asset manager whenever a panel shows: opened, shown from the stash, opened again; never as it goes into the stash', async () => {
    const { app } = workspaceOf('floating');
    const { stand } = await atlasView();
    const layers = layersOver(app, stand);
    const shown = page();
    const closes: number[] = [];
    await act(() => layers.open(shown.panel));
    closes.push(stand.closes.count);
    act(() => shown.handle()!.stash());
    closes.push(stand.closes.count);
    act(() => shown.handle()!.show());
    closes.push(stand.closes.count);
    act(() => shown.handle()!.stash());
    closes.push(stand.closes.count);
    await act(() => layers.open(page().panel));
    closes.push(stand.closes.count);
    expect(closes).toEqual([1, 1, 2, 2, 3]);
  });

  it('shows the open panel of a key again, from the stash too, under the name its page keeps', async () => {
    const { app } = workspaceOf('floating');
    const { stand, host } = await atlasView();
    const layers = layersOver(app, stand);
    const shown = page();
    await act(() => layers.open(shown.panel));
    act(() => shown.handle()!.stash());
    const again = page({ label: () => 'Bestiary, p. 12' });
    const handle = await act(() => layers.open(again.panel));
    expect(handle).toBe(shown.handle());
    expect([again.log, handle?.place, stand.closes.count]).toEqual([[], 'floating', 2]);
    expect(host.querySelectorAll('.asi-panel')).toHaveLength(1);
    expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Book');
  });

  it('invokes stashCard onDismiss when async host acquisition fails or closes, unless already cancelled', async () => {
    const { app } = workspaceOf();
    const { stand } = await atlasView();
    const { layers, answer } = layersWaiting(app, stand, () => stand.closeView());
    const dismissed = vi.fn();
    layers.stashCard({ label: 'Bestiary', cover: null, onShow: () => undefined, onClose: () => undefined, onDismiss: dismissed });
    await answer();
    expect(dismissed).toHaveBeenCalledTimes(1);

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const rejectHosts: ((error: Error) => void)[] = [];
      const views = viewsOf({ views: { overlayHost: () => new Promise((_, reject) => { rejectHosts.push(reject); }) } });
      const rejecting = unloadAfterTest(new PanelLayers(app, () => atlasWith({ views })));
      const dismissedOnReject = vi.fn();
      const dismissedAfterCancel = vi.fn();
      rejecting.stashCard({ label: 'A', cover: null, onShow: () => undefined, onClose: () => undefined, onDismiss: dismissedOnReject });
      const cancel = rejecting.stashCard({ label: 'B', cover: null, onShow: () => undefined, onClose: () => undefined, onDismiss: dismissedAfterCancel });
      cancel();
      for (const rejectHost of rejectHosts) rejectHost(new Error('host unavailable'));
      await settle();
      expect(dismissedOnReject).toHaveBeenCalledTimes(1);
      expect(dismissedAfterCancel).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
