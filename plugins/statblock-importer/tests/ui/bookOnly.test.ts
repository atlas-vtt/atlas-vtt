// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlaceInbox } from '../../src/read/placeInbox';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { PageTexts } from '../../src/read/pageTexts';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { BookReader } from '../../src/read/BookReader';
import type { ReaderRecord } from '../../src/read/readerTypes';
import { t } from '../../src/i18n';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from '../read/readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

// The pages need a laid out view; what counts here is the shell's mark and the reader's bar.
vi.mock('../../src/ui/read/SpreadView', () => ({ SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }) }));
vi.mock('../../src/ui/scan/ExtractView', () => ({ ExtractView: (): React.JSX.Element => React.createElement('div', { className: 'extract' }) }));
vi.mock('../../src/ui/tokens/TokenTool', () => ({ TokenTool: (): React.JSX.Element => React.createElement('div', { className: 'tokens' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const ON = 'Zen mode';
const OFF = 'Leave Zen mode';

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

/** The importer's settings, kept in memory as its data file would keep them; `saved` is what was written. */
async function settingsWith(data: unknown = {}): Promise<{ settings: ImporterSettings; saved: unknown[] }> {
  const saved: unknown[] = [];
  const settings = new ImporterSettings({ loadData: () => Promise.resolve(data), saveData: async (each) => void saved.push(each) });
  await settings.load();
  return { settings, saved };
}

/** A book opened in a panel of `mode`, in a build that extracts statblocks or one that makes tokens only, its reader record `record` (a new one by default). */
function opened(settings: ImporterSettings, { mode = 'floating', extracts = true, record }: { mode?: 'floating' | 'full'; extracts?: boolean; record?: Partial<ReaderRecord> } = {}): { host: HTMLElement; reader: BookReader } {
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 12), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const reader = memoryReader(draft.pdf, { ...newReaderRecord(draft.pdf), ...record });
  const session = sessionStandIn({
    extracts,
    reader,
    document: { info: { outline: [], pageCount: 12 }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  const host = document.createElement('div');
  host.className = 'asi-importer asi-panel__host';
  host.setAttribute('data-atlas-panel', mode);
  document.body.append(host);
  act(() => root?.unmount());
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(session, { settings }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) })));
  return { host, reader };
}

const shell = (host: HTMLElement): HTMLElement | null => host.querySelector('.asi-book-shell');
/** The bar's button named `label`, where it is offered: one kept only for its room is none. */
const button = (host: HTMLElement, label: string): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${label}"]:not([data-hidden])`);
const tool = (host: HTMLElement, label: string): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${label}"]`);

describe('book only, a floating book\'s way to show only its pages', () => {
  it('is offered by the Read tab\'s bar beside the view buttons, and a press shows only the book and keeps the choice in the book', async () => {
    const { settings } = await settingsWith();
    const { host, reader } = opened(settings);
    expect(shell(host)?.hasAttribute('data-book-only')).toBe(false);
    const on = button(host, ON);
    expect(on?.closest('.asi-book-bar__zoom')).not.toBeNull();
    act(() => on?.click());
    expect([shell(host)?.hasAttribute('data-book-only'), button(host, OFF) !== null, reader.store.getState().zen]).toEqual([true, true, true]);
    act(() => button(host, OFF)?.click());
    expect([shell(host)?.hasAttribute('data-book-only'), button(host, ON) !== null, reader.store.getState().zen]).toEqual([false, true, undefined]);
  });

  it('is the book\'s own: another book opens plain, and the book opened again from its record opens as it was left', async () => {
    const { settings } = await settingsWith();
    const first = opened(settings);
    act(() => button(first.host, ON)?.click());
    const kept = first.reader.store.getState();
    expect(shell(opened(settings).host)?.hasAttribute('data-book-only')).toBe(false);
    expect(shell(opened(settings, { record: kept }).host)?.hasAttribute('data-book-only')).toBe(true);
  });

  it('leaves a full panel as it is: its bars keep their rows, and its bar offers no book only', async () => {
    const { settings } = await settingsWith();
    const { host } = opened(settings, { mode: 'full', record: { zen: true } });
    expect([shell(host)?.hasAttribute('data-book-only'), host.querySelector('.asi-reader-bar') !== null, button(host, ON), button(host, OFF)]).toEqual([false, true, null, null]);
  });

  it('gives way to a tool: the panel has its frame and bars while one is on and still offers Zen mode, and is in Zen mode again as the tool goes', async () => {
    const { settings } = await settingsWith();
    // A tool on the reader's pages keeps the reader's bar and its Zen switch; one with a view of its own has neither.
    for (const [extracts, label, view, offered] of [[false, t('reader.tool.tokens'), '.tokens', true], [true, t('reader.tool.statblocks'), '.extract', false]] as const) {
      const { host, reader } = opened(settings, { extracts, record: { zen: true } });
      expect(shell(host)?.hasAttribute('data-book-only')).toBe(true);
      act(() => tool(host, label)?.click());
      expect([shell(host)?.hasAttribute('data-book-only'), host.querySelector(view) !== null, button(host, OFF), button(host, ON) !== null]).toEqual([false, true, null, offered]);
      act(() => tool(host, label)?.click());
      expect([shell(host)?.hasAttribute('data-book-only'), host.querySelector(view), button(host, OFF) !== null]).toEqual([true, null, true]);
      expect(reader.store.getState().zen).toBe(true);
    }
  });

  it('leaves the tool that is on and enters Zen mode by its switch, from a book that was not in Zen mode', async () => {
    const { settings } = await settingsWith();
    const { host, reader } = opened(settings, { extracts: false });
    act(() => tool(host, t('reader.tool.tokens'))?.click());
    expect([host.querySelector('.tokens') !== null, button(host, ON) !== null]).toEqual([true, true]);
    act(() => button(host, ON)?.click());
    expect([shell(host)?.hasAttribute('data-book-only'), host.querySelector('.tokens'), reader.store.getState().zen, button(host, OFF) !== null]).toEqual([true, null, true, true]);
  });
});
