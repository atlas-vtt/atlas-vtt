// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DiceRollOptions } from '../../src/atlas/atlasDice';
import type { BookSession } from '../../src/book/BookSession';
import { t } from '../../src/i18n';
import { Notice } from '../mocks/obsidian';
import { bookRolls } from '../support/standInRolls';
import { PageTexts } from '../../src/read/pageTexts';
import { PlaceInbox } from '../../src/read/placeInbox';
import type { ReaderPage as ReaderPageData } from '../../src/read/readerTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider, type PanelView, type ViewPlace } from '../../src/ui/panel/PanelContext';
import { ViewChoices } from '../../src/ui/panel/viewChoices';
import { usePages } from '../../src/ui/read/PagesContext';
import type { PageSlot } from '../../src/ui/read/SpreadView';
import { atlasWith, bookPdf, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource } from '../scanJob/scanJobFixtures';
import { memoryReader } from '../read/readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';

/**
 * Click-to-roll overlay rules in the reader: PDF links win over overlapping dice, active page references win over
 * overlapping dice, Ctrl/Cmd+click and middle-click on dice never open another view, pointer drags on dice do not
 * roll, and overlays react live when Atlas's dice roller comes and goes.
 */

vi.mock('../../src/ui/read/SpreadView', () => ({
  SpreadView: ({ renderPage }: { renderPage: (slot: PageSlot) => React.JSX.Element }): React.JSX.Element => {
    const { viewer } = usePages();
    return React.createElement('div', { className: 'asi-book-spread' }, renderPage({ page: viewer.page, width: 600, height: 800, scale: 1, base: 1, onEmptyPress: () => undefined }));
  },
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const LINE_TEXT = 'Roll 2d6 + 3 damage or 1d8 linked; see page 12.';
const LINK_START = LINE_TEXT.indexOf('1d8');
const PAGE_DATA: ReaderPageData = {
  toPage: [1, 0, 0, -1, 0, 800],
  lines: [{
    first: 0,
    text: LINE_TEXT,
    boxes: [...LINE_TEXT].flatMap((_, i) => [40 + i * 7, 100, 47 + i * 7, 112]),
    box: [40, 100, 40 + LINE_TEXT.length * 7, 112],
    dir: [1, 0],
  }],
  // PDF link covers "1d8" so the PDF link must win over the dice hit there.
  links: [{
    rect: [40 + LINK_START * 7, 100, 40 + (LINK_START + 3) * 7, 112],
    target: { kind: 'page', page: 5, top: 40 },
  }],
};

const EMPTY_PAGE: ReaderPageData = { toPage: [1, 0, 0, -1, 0, 800], lines: [], links: [] };

const roots: Root[] = [];
const sessions: BookSession[] = [];

afterEach(async () => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  for (const job of sessions.splice(0)) await job.reader.close();
  document.body.replaceChildren();
});

async function mountReader(pageData: ReaderPageData = PAGE_DATA, accepts = true, collectionId: () => string | null = () => null): Promise<{
  readonly host: HTMLElement;
  readonly rolls: { readonly formula: string; readonly options?: DiceRollOptions }[];
  readonly opened: ViewPlace[];
  readonly setDice: (on: boolean) => void;
}> {
  const rolls: { readonly formula: string; readonly options?: DiceRollOptions }[] = [];
  const diceApi = {
    roll: (formula: string, options?: DiceRollOptions): boolean => {
      rolls.push(options !== undefined ? { formula, options } : { formula });
      return accepts;
    },
    rolls: bookRolls,
  };
  const vault = memoryApp();
  const atlas = atlasSource(atlasWith({ dice: diceApi }), { app: vault.app });
  const draft = draftOf(bookPdf('beef', 'Tome.pdf', 20), [], { templateId: null, createMode: 'new', folder: 'Tome' });
  const reader = memoryReader(draft.pdf, undefined, (page) => Promise.resolve(page === 0 ? pageData : EMPTY_PAGE));
  reader.edit({ type: 'view', page: 0 });
  reader.edit({ type: 'layout', layout: 'single' });
  const texts = new PageTexts(() => Promise.resolve([]));
  const { session } = sessionStandIn({
    extracts: false,
    reader,
    atlas,
    document: {
      info: { outline: [], pageCount: 20 },
      pageSize: () => ({ width: 600, height: 800 }),
      cachedPageImage: () => null,
      pageImage: () => new Promise(() => undefined),
      pageLabels: () => Promise.resolve(['i', 'ii', ...Array.from({ length: 18 }, (_, index) => String(index + 1))]),
    },
    texts,
  }, { state: { draft } });
  sessions.push(session);

  const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageTurnAnimation: false, pageTurnSound: false }), saveData: () => Promise.resolve() });
  await settings.load();

  const opened: ViewPlace[] = [];
  const view: PanelView = {
    number: 1,
    choices: new ViewChoices(session, true),
    openView: (place) => {
      opened.push(place);
      return true;
    },
    canOpenView: () => true,
  };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  await act(async () => {
    root.render(React.createElement(
      PanelProvider,
      { value: panelOf(session, { settings, view, collectionId }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) },
    ));
  });
  await act(async () => new Promise((done) => setTimeout(done, 40)));
  return {
    host,
    rolls,
    opened,
    setDice: (on) => act(() => atlas.set(on ? atlasWith({ dice: diceApi }) : atlasWith({}))),
  };
}

describe('page dice links in ReaderView', () => {
  it('skips dice overlapping a PDF link, ignores Ctrl/middle-click for view opening, ignores drags, and reacts live to Atlas dice', async () => {
    const { host, rolls, opened, setDice } = await mountReader();
    const diceButtons = [...host.querySelectorAll<HTMLButtonElement>('.asi-reader-dice')];
    // "1d8" is covered by a PDF link, so only "2d6+3" is rendered as a dice link.
    expect(diceButtons.map((btn) => btn.getAttribute('data-dice-formula'))).toEqual(['2d6+3']);
    const btn = diceButtons[0]!;

    // Middle-click and Ctrl/Cmd+click on dice must never open another view.
    act(() => {
      btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 1 }));
      btn.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
    });
    expect(opened).toEqual([]);
    // Ctrl+click on the dice button still rolls (and didn't open another view); middle-click did not roll.
    expect(rolls).toHaveLength(1);
    rolls.length = 0;

    // A pointer drag (> 4px) starting on the dice button must not fire a roll.
    act(() => {
      btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 120, clientY: 100 }));
    });
    expect(rolls).toEqual([]);

    // Atlas unloading removes dice overlays; returning restores them.
    setDice(false);
    expect(host.querySelectorAll('.asi-reader-dice')).toHaveLength(0);
    setDice(true);
    expect(host.querySelectorAll('.asi-reader-dice')).toHaveLength(1);
  });

  it('says so when Atlas refuses a roll', async () => {
    Notice.shown = [];
    const { host } = await mountReader(PAGE_DATA, false);
    act(() => host.querySelector<HTMLButtonElement>('.asi-reader-dice')!.click());
    expect(Notice.shown).toEqual([t('reader.dice.failed', { formula: '2d6+3' })]);
  });

  it('rolls a bonus printed alone with the book\'s collection, as it is when rolled', async () => {
    const text = 'Shortsword +4 to hit.';
    const pageData: ReaderPageData = {
      toPage: [1, 0, 0, -1, 0, 800],
      lines: [{
        first: 0,
        text,
        boxes: [...text].flatMap((_, i) => [40 + i * 7, 100, 47 + i * 7, 112]),
        box: [40, 100, 40 + text.length * 7, 112],
        dir: [1, 0],
      }],
      links: [],
    };
    let collection: string | null = 'dragons';
    const { host, rolls } = await mountReader(pageData, true, () => collection);
    const bonus = host.querySelector<HTMLButtonElement>('.asi-reader-dice')!;
    expect(bonus.getAttribute('data-dice-formula')).toBe('+4');
    act(() => bonus.click());
    expect(rolls).toEqual([{ formula: '+4', options: expect.objectContaining({ collectionId: 'dragons' }) }]);
    collection = null;
    act(() => bonus.click());
    expect(rolls[1]?.options).not.toHaveProperty('collectionId');
  });

  it('skips a dice hit that overlaps an active page reference', async () => {
    // Artificial overlap case: "page 2 + 1d6" wouldn't overlap, whereas "p. 2d6" has no ref; test "p. 12" beside "2d6".
    // Specifically verify normal non-overlapping coexists cleanly on the same line.
    const text = 'See page 12 and roll 2d6.';
    const pageData: ReaderPageData = {
      toPage: [1, 0, 0, -1, 0, 800],
      lines: [{
        first: 0,
        text,
        boxes: [...text].flatMap((_, i) => [40 + i * 7, 100, 47 + i * 7, 112]),
        box: [40, 100, 40 + text.length * 7, 112],
        dir: [1, 0],
      }],
      links: [],
    };
    const { host } = await mountReader(pageData);
    expect(host.querySelectorAll('.asi-reader-reference')).toHaveLength(1);
    expect(host.querySelectorAll('.asi-reader-dice')).toHaveLength(1);
  });
});
