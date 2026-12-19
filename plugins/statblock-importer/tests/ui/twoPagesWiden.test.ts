// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import { newReaderRecord } from '../../src/read/readerRecord';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { atlasView, layersOver, page, workspaceOf } from '../panels/panelHarness';
import { memoryReader } from '../read/readerFixtures';
import { bookPdf } from '../scanJob/scanFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

/**
 * "Two-page layout" in a floating panel too narrow for them: the panel widens to hold them where the view has the room,
 * and where it has not, the button is not pressable and says why. jsdom lays nothing out: the book's shell is given a
 * width; the layer over Atlas's view is 1600 px wide and a first panel 960 px.
 */

vi.mock('../../src/ui/read/SpreadView', () => ({ SpreadView: (): React.JSX.Element => React.createElement('div', { className: 'spread' }) }));

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A book in a floating panel of the real layer whose shell is `shell` px wide; its box and its layout button. */
async function narrowBook(shell: number): Promise<{ box: () => number; button: () => HTMLButtonElement | null; layout: () => string | undefined }> {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(shell);
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: () => Promise.resolve() });
  await settings.load();
  const draft = draftOf(bookPdf('f00d', 'Book.pdf', 12), [], { templateId: null, createMode: 'new', folder: 'Book' });
  const session = sessionStandIn({
    reader: memoryReader(draft.pdf, { ...newReaderRecord(draft.pdf), layout: 'single' }),
    document: { info: { outline: [], pageCount: 12 }, pageSize: () => ({ width: 600, height: 800 }) },
    texts: new PageTexts(() => Promise.resolve([])),
  }, { state: { draft } }).session;
  const { app } = workspaceOf('floating');
  const { stand } = await atlasView();
  const layers = layersOver(app, stand);
  const shown = page({
    key: 'book:1',
    mount: (host, handle) => {
      const root = createRoot(host);
      const value = panelOf(session, { settings, widen: (by) => handle.widen(by), canWiden: (by) => handle.canWiden(by) });
      root.render(React.createElement(PanelProvider, { value, children: React.createElement(BookShell, { inbox: new PlaceInbox() }) }));
      return () => root.unmount();
    },
  });
  await act(() => layers.open(shown.panel));
  const frame = (): HTMLElement => shown.host()!.closest<HTMLElement>('.asi-panel')!;
  const button = (): HTMLButtonElement | null => frame().querySelector<HTMLButtonElement>(`[aria-label="${t('book.layout.spread')}"], [aria-label="${t('book.layout.noRoom')}"]`);
  return { box: () => parseFloat(frame().style.width), button, layout: () => session.reader.store.getState().layout };
}

describe('two pages in a floating panel too narrow for them', () => {
  it('widen the panel to hold them where the view has the room', async () => {
    const book = await narrowBook(700);
    const before = book.box();
    act(() => book.button()?.click());
    expect([before, book.box(), book.layout()]).toEqual([960, 1160, 'spread']);
  });

  it('are not pressable where the view has no room, and the button says why', async () => {
    const book = await narrowBook(100);
    const button = book.button();
    act(() => button?.click());
    expect([button?.getAttribute('aria-label'), button?.getAttribute('aria-disabled'), book.box(), book.layout()]).toEqual([t('book.layout.noRoom'), 'true', 960, 'single']);
  });
});
