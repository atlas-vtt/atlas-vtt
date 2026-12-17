// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { View, WorkspaceLeaf, type App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { releaseOverlayHosts } from '../../../src/app/api/viewOverlay';
import { ATLAS_VIEW_TYPE } from '../../../src/app/atlasViewType';
import { useMapHotkeys } from '../../../src/app/keyboard/useMapHotkeys';
import { pasteTarget } from '../../../src/app/clipboard/useMapClipboardHotkeys';
import type { AtlasView } from '../../../src/app/atlas-view';

/** An Atlas map in a tab, laid out as Obsidian lays out a leaf: the view's element inside the leaf's. */
function mapLeaf(viewId: string): { leaf: WorkspaceLeaf; view: View; leafEl: HTMLElement } {
  const leaf = new WorkspaceLeaf();
  const view = new View(leaf);
  view.getViewType = () => ATLAS_VIEW_TYPE;
  leaf.view = view;
  Object.assign(leaf, { loadIfDeferred: () => Promise.resolve() });
  const leafEl = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
  leafEl.appendChild(view.containerEl);
  view.containerEl.createDiv({ attr: { 'data-view-id': viewId } });
  return { leaf, view, leafEl };
}

function workspaceApp(leaves: WorkspaceLeaf[], active: WorkspaceLeaf | null): { app: App; revealed: WorkspaceLeaf[] } {
  const revealed: WorkspaceLeaf[] = [];
  const workspace = {
    getActiveViewOfType: () => active?.view ?? null,
    getLeavesOfType: (type: string) => leaves.filter((leaf) => leaf.view.getViewType() === type),
    revealLeaf: (leaf: WorkspaceLeaf) => { revealed.push(leaf); return Promise.resolve(); },
    setActiveLeaf: () => undefined,
    on: () => ({}),
    offref: () => undefined,
  };
  return { app: { workspace } as unknown as App, revealed };
}

function apiFor(app: App, openStartPage = (): Promise<WorkspaceLeaf | null> => Promise.resolve(null)): ReturnType<typeof createAtlasApi> {
  return createAtlasApi(app, () => app, '1.0.0', { openAssetManager: () => undefined, openStartPage });
}

afterEach(() => {
  cleanup();
  releaseOverlayHosts();
  document.body.empty();
});

describe('views.overlayHost', () => {
  it('brings Atlas\'s map to the front and gives the same element in its leaf, beside the view, for every call', async () => {
    const { leaf, view, leafEl } = mapLeaf('map-one');
    const { app, revealed } = workspaceApp([leaf], null);
    const api = apiFor(app);

    const first = await api.views.overlayHost();
    const second = await api.views.overlayHost();

    expect(revealed).toEqual([leaf, leaf]);
    expect(first?.el).toBe(second?.el);
    expect(first?.el.parentElement).toBe(leafEl);
    expect(view.containerEl.contains(first!.el)).toBe(false);
    expect(first?.el.classList.contains('atlas-vtt-plugin')).toBe(true);
  });

  it('lays nothing over a view when Atlas unloaded while its tab came to the front', async () => {
    const { leaf, leafEl } = mapLeaf('map-one');
    let loaded!: () => void;
    Object.assign(leaf, { loadIfDeferred: () => new Promise<void>((resolve) => { loaded = resolve; }) });
    const { app, revealed } = workspaceApp([leaf], null);
    const activated = vi.spyOn(app.workspace, 'setActiveLeaf');
    let running: App | null = app;
    const api = createAtlasApi(app, () => running, '1.0.0', { openAssetManager: () => undefined, openStartPage: () => Promise.resolve(null) });

    const host = api.views.overlayHost();
    running = null;
    releaseOverlayHosts();
    loaded();

    expect(await host).toBeNull();
    expect(leafEl.querySelector('.atlas-plugin-overlay')).toBeNull();
    expect(revealed).toEqual([]);
    expect(activated).not.toHaveBeenCalled();
  });

  it('reveals no start page Atlas opened as it unloaded', async () => {
    const { leaf } = mapLeaf('start');
    const { app, revealed } = workspaceApp([], null);
    const activated = vi.spyOn(app.workspace, 'setActiveLeaf');
    let running: App | null = app;
    const api = createAtlasApi(app, () => running, '1.0.0', {
      openAssetManager: () => undefined,
      openStartPage: () => { running = null; return Promise.resolve(leaf); },
    });
    expect(await api.views.overlayHost()).toBeNull();
    expect(revealed).toEqual([]);
    expect(activated).not.toHaveBeenCalled();
  });

  it('opens a start page where Atlas has no tab, and answers null where none opens', async () => {
    const { app } = workspaceApp([], null);
    const opened = vi.fn(() => Promise.resolve(null));
    expect(await apiFor(app, opened).views.overlayHost()).toBeNull();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('calls onGone once when the view closes, takes the element with it, and gives a new one for the next view', async () => {
    const { leaf, view } = mapLeaf('map-one');
    const { app } = workspaceApp([leaf], leaf);
    const api = apiFor(app);
    const host = await api.views.overlayHost();
    const gone = vi.fn();
    const kept = vi.fn();
    host!.onGone(gone);
    host!.onGone(kept)();

    view.unload();
    view.unload();

    expect(gone).toHaveBeenCalledTimes(1);
    expect(kept).not.toHaveBeenCalled();
    expect(host!.el.isConnected).toBe(false);
    const later = vi.fn();
    host!.onGone(later);
    const next = mapLeaf('map-two');
    const { app: nextApp } = workspaceApp([next.leaf], next.leaf);
    expect((await apiFor(nextApp).views.overlayHost())?.el).not.toBe(host!.el);
    expect(later).not.toHaveBeenCalled();
  });

  it('keeps the map\'s keys, paste among them, from running for a key pressed inside it, and for any while it is modal', async () => {
    const { leaf, view } = mapLeaf('map-one');
    const { app } = workspaceApp([leaf], leaf);
    const host = await apiFor(app).views.overlayHost();
    const paste = vi.fn();
    function MapKeys(): null {
      useMapHotkeys({ paste }, 'map-one');
      return null;
    }
    render(<MapKeys />);
    const pressPaste = (on: HTMLElement): void => {
      on.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true, cancelable: true }));
    };

    pressPaste(host!.el.createEl('button'));
    expect(paste).not.toHaveBeenCalled();
    pressPaste(view.containerEl);
    expect(paste).toHaveBeenCalledTimes(1);
    host!.setModal(true);
    pressPaste(document.body);
    expect(paste).toHaveBeenCalledTimes(1);
    host!.setModal(false);
    pressPaste(document.body);
    expect(paste).toHaveBeenCalledTimes(2);
  });

  it('pastes nothing onto the map while the pointer is over it, and at the view\'s centre while the pointer is elsewhere', async () => {
    const { leaf, view } = mapLeaf('map-one');
    const { app } = workspaceApp([leaf], leaf);
    const host = await apiFor(app).views.overlayHost();
    const canvas = view.containerEl.createEl('canvas');
    const viewport = { screenWidth: 200, screenHeight: 100, toWorld: (x: number, y: number) => ({ x, y }) };
    const mapView = { serviceManager: { getRendererService: () => ({ getViewport: () => viewport, getApp: () => ({ canvas }) }) } } as unknown as AtlasView;
    const panel = host!.el.createDiv();
    let under: Element = panel;
    document.elementFromPoint = () => under;

    expect(pasteTarget(mapView, { x: 5, y: 5 })).toBeNull();
    under = document.body;
    expect(pasteTarget(mapView, { x: 5, y: 5 })).toEqual({ x: 100, y: 50 });
  });

  it('makes the view under it inert while modal, until it is not, the view closes or Atlas unloads', async () => {
    const { leaf, view } = mapLeaf('map-one');
    const { app } = workspaceApp([leaf], leaf);
    const host = (await apiFor(app).views.overlayHost())!;

    host.setModal(true);
    expect(view.containerEl.hasAttribute('inert')).toBe(true);
    expect(host.el.hasAttribute('inert')).toBe(false);
    host.setModal(false);
    expect(view.containerEl.hasAttribute('inert')).toBe(false);
    host.setModal(true);
    releaseOverlayHosts();
    expect(view.containerEl.hasAttribute('inert')).toBe(false);
    host.setModal(true);
    expect(view.containerEl.hasAttribute('inert')).toBe(false);

    const next = mapLeaf('map-two');
    const nextHost = (await apiFor(workspaceApp([next.leaf], next.leaf).app).views.overlayHost())!;
    nextHost.setModal(true);
    next.view.unload();
    expect(next.view.containerEl.hasAttribute('inert')).toBe(false);
  });

  it('carries no corner room without online play\'s button, and the busy mark while its menu is open', async () => {
    const { leaf, view } = mapLeaf('map-one');
    const host = (await apiFor(workspaceApp([leaf], leaf).app).views.overlayHost())!;
    expect(host.el.style.getPropertyValue('--atlas-overlay-corner-room')).toBe('0px');
    expect(host.el.hasAttribute('data-atlas-corner-busy')).toBe(false);

    const button = view.containerEl.createDiv({ cls: 'atlas-online-place' }).createEl('button', { cls: 'atlas-online-dock__button', attr: { 'aria-expanded': 'false' } });
    button.setAttribute('aria-expanded', 'true');
    await waitFor(() => expect(host.el.hasAttribute('data-atlas-corner-busy')).toBe(true));
    button.setAttribute('aria-expanded', 'false');
    await waitFor(() => expect(host.el.hasAttribute('data-atlas-corner-busy')).toBe(false));
  });
});
