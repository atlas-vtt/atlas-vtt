// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { StoreApi } from 'zustand/vanilla';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExtractionState } from '../../src/extract/extractionState';
import { t } from '../../src/i18n';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import { newReaderRecord } from '../../src/read/readerRecord';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { memoryReader } from '../read/readerFixtures';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

// The pages need a laid out view and the tools' views their work; what counts here is which tool the shell shows.
vi.mock('../../src/ui/read/SpreadView', () => ({ SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }) }));
vi.mock('../../src/ui/scan/ExtractView', () => ({ ExtractView: (): React.JSX.Element => React.createElement('div', { className: 'extract' }) }));
vi.mock('../../src/ui/tokens/TokenTool', () => ({ TokenTool: (): React.JSX.Element => React.createElement('div', { className: 'tokens' }) }));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

interface Opened {
  readonly host: HTMLElement;
  readonly keys: ScanKeys;
  readonly inbox: PlaceInbox;
  readonly state: StoreApi<ExtractionState>;
  readonly full: () => number;
}

/** A book open in a floating panel, in a build that extracts statblocks or one that makes tokens alone, read so far or not. */
async function opened({ extracts = true, drafted = true }: { extracts?: boolean; drafted?: boolean } = {}): Promise<Opened> {
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: () => Promise.resolve() });
  await settings.load();
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 12), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const { session, state } = sessionStandIn({
    extracts,
    reader: memoryReader(draft.pdf, newReaderRecord(draft.pdf)),
    document: { info: { outline: [], pageCount: 12 }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft: drafted ? draft : null } });
  const host = document.body.appendChild(document.createElement('div'));
  host.className = 'asi-importer asi-panel__host';
  host.setAttribute('data-atlas-panel', 'floating');
  const keys = new ScanKeys();
  const inbox = new PlaceInbox();
  let full = 0;
  const panel = panelOf(session, { settings, keys, showFull: () => void full++ });
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panel, children: React.createElement(BookShell, { inbox }) })));
  return { host, keys, inbox, state, full: () => full };
}

const tools = (host: HTMLElement): HTMLButtonElement[] => [...host.querySelectorAll<HTMLButtonElement>('.asi-reader-tools button')];
const tool = (host: HTMLElement, label: string): HTMLButtonElement | undefined => tools(host).find((each) => each.getAttribute('aria-label') === label);
const shown = (host: HTMLElement): string[] => ['.asi-reader', '.tokens', '.extract'].filter((selector) => host.querySelector(selector) !== null);
const escape = (keys: ScanKeys): boolean => {
  let taken = false;
  act(() => {
    taken = keys.escape(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  return taken;
};

describe('a book\'s tools', () => {
  it('opens reading, with the tools as buttons named by their tooltips, none pressed', async () => {
    const { host } = await opened();
    expect(shown(host)).toEqual(['.asi-reader']);
    expect(tools(host).map((each) => [each.getAttribute('aria-label'), each.getAttribute('aria-pressed'), each.textContent])).toEqual([[t('reader.tool.tokens'), 'false', ''], [t('reader.tool.statblocks'), 'false', '']]);
    expect(host.querySelector('[role="radiogroup"].asi-book-header__tabs, .asi-book-header [role="radiogroup"]')).toBeNull();
  });

  it('offers no extraction in a build that makes tokens alone', async () => {
    const { host } = await opened({ extracts: false, drafted: false });
    expect(tools(host).map((each) => [each.getAttribute('aria-label'), each.getAttribute('aria-disabled')])).toEqual([[t('reader.tool.tokens'), null]]);
  });

  it('has one tool on at a time, which its button or Escape turns off again, and shows extraction over the whole view each time it comes', async () => {
    const book = await opened();
    act(() => tool(book.host, t('reader.tool.tokens'))?.click());
    expect([shown(book.host), tool(book.host, t('reader.tool.tokens'))?.getAttribute('aria-pressed')]).toEqual([['.asi-reader', '.tokens'], 'true']);
    act(() => tool(book.host, t('reader.tool.statblocks'))?.click());
    expect([shown(book.host), book.full()]).toEqual([['.extract'], 1]);
    // Over the whole view the reader's bar is gone: the top row holds the tools.
    expect(book.host.querySelector('.asi-book-header .asi-reader-tools [aria-pressed="true"]')?.getAttribute('aria-label')).toBe(t('reader.tool.statblocks'));
    act(() => tool(book.host, t('reader.tool.statblocks'))?.click());
    expect(shown(book.host)).toEqual(['.asi-reader']);
    act(() => tool(book.host, t('reader.tool.statblocks'))?.click());
    expect([escape(book.keys), shown(book.host), book.full()]).toEqual([true, ['.asi-reader'], 2]);
    expect(escape(book.keys)).toBe(false);
  });

  it('waits for the book\'s statblocks to be read before it makes tokens where they are extracted, and says so', async () => {
    const book = await opened({ drafted: false });
    const tokens = tool(book.host, t('reader.tool.tokensUnread'));
    act(() => tokens?.click());
    expect([tokens?.getAttribute('aria-disabled'), shown(book.host)]).toEqual(['true', ['.asi-reader']]);
  });

  it('leaves the tool for a link followed into the book, on the pages or over them', async () => {
    const book = await opened();
    for (const label of [t('reader.tool.tokens'), t('reader.tool.statblocks')]) {
      act(() => tool(book.host, label)?.click());
      act(() => book.inbox.send({ page: 4, top: null, rect: null, color: null }));
      expect(shown(book.host)).toEqual(['.asi-reader']);
    }
  });

  it('turns extraction on as a reading of the book starts', async () => {
    const book = await opened({ drafted: false });
    act(() => book.state.setState({ phase: { kind: 'reading', page: 1, total: 12 } }));
    expect(shown(book.host)).toEqual(['.extract']);
  });

  it('opens reading again, whatever tool was on as the book closed', async () => {
    const book = await opened();
    act(() => tool(book.host, t('reader.tool.statblocks'))?.click());
    act(() => root?.unmount());
    root = null;
    expect(shown((await opened()).host)).toEqual(['.asi-reader']);
  });
});
