// @vitest-environment jsdom
import { X } from 'lucide-react';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Dialog } from '../../src/ui/common/Dialog';
import { PanelModalProvider } from '../../src/ui/common/panelModal';
import { atlasView, button, layersOver, page, workspaceOf } from './panelHarness';

/** What Atlas and a screen reader take for an open modal layer, wherever it stands in the document. */
const modalLayers = (): Element[] => [...document.querySelectorAll('[aria-modal="true"]')];

/** A page with a dialog of its own open, as the import sheet stands over a book's Extract. */
const pageWithDialog = (): ReturnType<typeof page> => page({
  mount: (host, panel) => {
    const root = createRoot(host);
    const dialog = React.createElement(Dialog, { open: true, title: 'Save', icon: X, onClose: null, children: 'Saving the statblocks' });
    root.render(React.createElement(PanelModalProvider, { panel, children: dialog }));
    return () => root.unmount();
  },
});

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

describe('what a book\'s panel tells Atlas and a screen reader of itself', () => {
  it('is a dialog while it shows and none in the stash, and a modal layer only while it shows full', async () => {
    const { app } = workspaceOf('full');
    const { stand, host } = await atlasView();
    const shown = page();
    await act(() => layersOver(app, stand).open(shown.panel));
    const frame = shown.host()!.closest('.asi-panel')!;
    expect([frame.getAttribute('role'), modalLayers()]).toEqual(['dialog', [frame]]);
    act(() => shown.handle()!.stash());
    expect([frame.getAttribute('role'), modalLayers(), host.querySelector('[role="dialog"]')]).toEqual([null, [], null]);
    act(() => shown.handle()!.show());
    expect([frame.getAttribute('role'), modalLayers()]).toEqual(['dialog', [frame]]);
    act(() => button(frame, 'Exit full screen').click());
    expect([frame.getAttribute('role'), modalLayers()]).toEqual(['dialog', []]);
  });

  it('holds a page\'s own dialog modal only while the panel is a modal layer: full over the active tab', async () => {
    const { app, activate } = workspaceOf('full');
    const { stand, leafEl } = await atlasView();
    const other = document.body.createDiv({ cls: 'workspace-leaf' });
    other.createDiv({ cls: 'workspace-leaf-content' });
    const shown = pageWithDialog();
    await act(() => layersOver(app, stand).open(shown.panel));
    const frame = shown.host()!.closest('.asi-panel')!;
    const dialog = shown.host()!.querySelector('.asi-dialog')!;
    expect([dialog.getAttribute('role'), modalLayers()]).toEqual(['dialog', [frame, dialog]]);
    act(() => shown.handle()!.stash());
    expect(modalLayers()).toEqual([]);
    act(() => shown.handle()!.show());
    expect(modalLayers()).toEqual([frame, dialog]);
    act(() => activate(other));
    expect(modalLayers()).toEqual([]);
    act(() => activate(leafEl));
    expect(modalLayers()).toEqual([frame, dialog]);
    act(() => shown.handle()!.setMode('floating'));
    expect([dialog.getAttribute('role'), modalLayers()]).toEqual(['dialog', []]);
  });

  it('is a modal layer, its page\'s dialog with it, only while it is the panel in front: a floating panel before it takes that away', async () => {
    const { app } = workspaceOf('full');
    const { stand } = await atlasView();
    const layers = layersOver(app, stand);
    const full = pageWithDialog();
    await act(() => layers.open(full.panel));
    const frame = full.host()!.closest('.asi-panel')!;
    const dialog = full.host()!.querySelector('.asi-dialog')!;
    const floating = page({ key: 'book:2', label: () => 'Other book' });
    await act(() => layers.open(floating.panel));
    act(() => floating.handle()!.setMode('floating'));
    expect(modalLayers()).toEqual([]);
    act(() => { frame.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    expect(modalLayers()).toEqual([frame, dialog]);
  });
});
