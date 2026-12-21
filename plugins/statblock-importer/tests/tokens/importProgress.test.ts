// @vitest-environment jsdom
import { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { atlasView, button, layersOver, page, workspaceOf } from '../panels/panelHarness';
import { mountPanel } from './tokensPanel';
import { draw, shelf } from './tokenWork';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('an import under way with the token tool', () => {
  it('stands over the whole book with its progress, and the book takes no press or key until it ends', async () => {
    const books = shelf();
    const book = await books.open('a');
    draw(book.work, 'Token 1');
    const panel = mountPanel({ job: book.job, vault: { app: books.app } });
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const page = (): Element | null => host.querySelector('.asi-token-layer');
    type Saving = { kind: 'saving'; done: number; total: number } | { kind: 'idle' };
    // The import's own steps, set as `ScanBook` sets them while it writes.
    const store = book.work.store as unknown as { setState(state: { saving: Saving }): void };
    const saving = (state: Saving): void => {
      act(() => {
        store.setState({ saving: state });
      });
    };
    const inert = (): boolean[] => ['.asi-book-header', '.asi-scan__body'].map((part) => host.querySelector(part)?.hasAttribute('inert') ?? false);
    expect([host.querySelector('.asi-import-progress'), inert(), panel.key(page(), 'ArrowRight')]).toEqual([null, [false, false], true]);

    saving({ kind: 'saving', done: 0, total: 0 });
    const window = (): Element | null => host.querySelector('.asi-book-shell > .asi-import-progress .asi-import-progress__window');
    expect([window()?.querySelector('h2')?.textContent, window()?.querySelector('p')?.textContent]).toEqual([t('tokens.importing.title'), t('book.importing.starting')]);
    saving({ kind: 'saving', done: 15, total: 23 });
    const bar = window()?.querySelector('[role="progressbar"]');
    expect([window()?.querySelector('p')?.textContent, bar?.getAttribute('aria-valuenow'), bar?.getAttribute('aria-valuemax')]).toEqual([t('book.importing.count', { done: 15, total: 23 }), '15', '23']);
    expect([inert(), panel.key(page(), 'ArrowRight'), panel.key(page(), ' ')]).toEqual([[true, true], false, false]);
    // What the progress replaced says nothing beside it.
    expect([host.querySelector('.asi-header__progress'), host.querySelector('.asi-book-status')?.textContent?.includes('15') ?? false]).toEqual([null, false]);

    saving({ kind: 'idle' });
    expect([host.querySelector('.asi-import-progress'), inert(), panel.key(page(), 'ArrowRight')]).toEqual([null, [false, false], true]);
    panel.unmount();
    await book.sessions.dispose();
  });

  it('holds the book\'s own panel where it is until the import ends, also when it fails', async () => {
    const { app } = workspaceOf('full');
    const { stand } = await atlasView();
    const shown = page();
    await act(() => layersOver(app, stand).open(shown.panel));
    const frame = shown.host()!.closest<HTMLElement>('.asi-panel')!;
    const pressable = (): string[] => ['Stash (M)', 'Exit full screen', 'Close (W)'].filter((name) => !button(frame, name).disabled);
    const books = shelf();
    const book = await books.open('a');
    draw(book.work, 'Token 1');
    const panel = mountPanel({ job: book.job, vault: { app: books.app } }, { hold: () => shown.handle()!.hold() });
    await panel.settle();
    type Saving = { kind: 'saving'; done: number; total: number } | { kind: 'failed'; message: string };
    const store = book.work.store as unknown as { setState(state: { saving: Saving }): void };
    const saving = (state: Saving): void => act(() => { store.setState({ saving: state }); });

    saving({ kind: 'saving', done: 3, total: 23 });
    expect(pressable()).toEqual([]);
    saving({ kind: 'failed', message: 'The disk is full.' });
    expect(pressable()).toEqual(['Stash (M)', 'Exit full screen', 'Close (W)']);
    saving({ kind: 'saving', done: 0, total: 0 });
    panel.unmount();
    expect(pressable()).toEqual(['Stash (M)', 'Exit full screen', 'Close (W)']);
    await book.sessions.dispose();
  });
});
