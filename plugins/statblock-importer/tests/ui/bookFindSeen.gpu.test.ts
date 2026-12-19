import { afterEach, beforeAll, describe, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { FOUND_FADE_MS, FOUND_HOLD_MS } from '../../src/ui/read/find/useFoundMarks';
import { inPageWorkers } from '../support/inPageWorkers';
import type { ScreenStage } from '../support/screenStage';
import { heldIndex, WORDS } from '../support/searchBook';
import { openScreenBook, openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { Theme, ToolBook, ToolBookPlace } from '../support/toolBook';

/**
 * The book's search in every place the reader lives and in every state it takes, in a dark and a light theme
 * (screenshots, for the eye: nothing here is asserted).
 */

let book: ToolBook | null = null;
let screen: ScreenStage | null = null;
let pdf: SearchPdf | null = null;
let scanned: SearchPdf | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  pdf = await readySearchPdf();
  scanned = await readySearchPdf({ pages: 24, scanned: true });
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
  await screen?.dispose();
  screen = null;
});

const THEMES = ['dark', 'light'] as const satisfies readonly Theme[];
const shot = (name: string): Promise<unknown> => page.screenshot({ path: `__screenshots__/find-${name}.png` });

async function open(place: ToolBookPlace): Promise<ToolBook> {
  if (!pdf) throw new Error('no book');
  book = await openSearchBook(pdf, { page: 3, ...place });
  return book;
}

const PLACES: readonly (readonly [string, ToolBookPlace])[] = [
  ['wide', { mode: 'floating', width: 1100, height: 700 }],
  ['534', { mode: 'floating', width: 534, height: 640, layout: 'single' }],
  ['480', { mode: 'floating', width: 480, height: 640, layout: 'single' }],
  ['full', { mode: 'full' }],
];

describe.each(THEMES)('the search in every place the reader lives (screenshots), %s', (theme) => {
  for (const [name, place] of PLACES) {
    it(`a title's word typed, walked and gone to, ${name}`, () => unacted(async () => {
      const opened = await open({ ...place, theme });
      await typeSearch(opened.host, WORDS.title);
      await shot(`${name}-${theme}-1-typed`);
      await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
      // The pointer comes to a row from the field: that row is the active one now.
      await userEvent.hover(opened.host.querySelector('.asi-book-find__field') ?? opened.host);
      await userEvent.hover(opened.host.querySelectorAll('.asi-book-find__hit')[6] ?? opened.host);
      await settle(200);
      await shot(`${name}-${theme}-2-walked`);
      await userEvent.keyboard('{Enter}');
      await settle(900);
      await shot(`${name}-${theme}-3-went`);
      await userEvent.keyboard('{Enter}{Enter}{Enter}{Enter}');
      await settle(900);
      await shot(`${name}-${theme}-4-next`);
    }));
  }

  it('the matches of a result gone to, standing and half faded', () => unacted(async () => {
    const opened = await open({ mode: 'full', theme, layout: 'single' });
    for (let times = 0; times < 3; times++) opened.host.querySelector<HTMLElement>(`[aria-label="${t('book.zoomIn')}"]`)?.click();
    await typeSearch(opened.host, WORDS.title);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await settle(1300);
    await shot(`marks-${theme}-1-standing`);
    for (const fading of document.getAnimations().filter((each) => each instanceof CSSAnimation && each.animationName === 'asi-reader-found')) {
      fading.pause();
      fading.currentTime = FOUND_HOLD_MS + FOUND_FADE_MS * 0.55;
    }
    await settle(100);
    await shot(`marks-${theme}-2-fading`);
  }));

  it('the words of each kind in a wide panel', () => unacted(async () => {
    const opened = await open({ mode: 'floating', width: 1100, height: 700, theme });
    for (const [name, query] of [['common', WORDS.common], ['rare', WORDS.rare], ['nowhere', WORDS.nowhere], ['one-character', 'w'], ['page-number', '212'], ['two-words', 'brass star'], ['nothing-typed', '']] as const) {
      await typeSearch(opened.host, query);
      await shot(`words-${theme}-${name}`);
    }
  }));

  it('Zen mode, the side panel closed, and the token tool on', () => unacted(async () => {
    const zen = await open({ mode: 'floating', width: 1100, height: 700, theme, bookOnly: true });
    await typeSearch(zen.host, WORDS.title);
    await shot(`zen-${theme}-1-typed`);
    await userEvent.keyboard('{Enter}');
    await settle(900);
    await shot(`zen-${theme}-2-went`);
    await zen.unmount();
    const opened = await open({ mode: 'floating', width: 1100, height: 700, theme });
    opened.host.querySelector<HTMLElement>(`.asi-reader-bar [aria-label="${t('reader.side.hide')}"]`)?.click();
    await typeSearch(opened.host, WORDS.title);
    await shot(`side-closed-${theme}`);
    await userEvent.keyboard('{Escape}');
    opened.host.querySelector<HTMLElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)?.click();
    await settle();
    await typeSearch(opened.host, WORDS.title);
    await shot(`tokens-${theme}-1-typed`);
    await userEvent.keyboard('{Enter}{Enter}');
    await settle(900);
    await shot(`tokens-${theme}-2-went`);
  }));

  it('a build that extracts statblocks, where the field names them too', () => unacted(async () => {
    const opened = await open({ mode: 'floating', width: 1100, height: 700, theme, extracts: true });
    await typeSearch(opened.host, '');
    await shot(`extracts-${theme}-1-at-rest`);
    await typeSearch(opened.host, WORDS.title);
    await shot(`extracts-${theme}-2-typed`);
  }));

  it('a box of the DM screen', () => unacted(async () => {
    if (!pdf) throw new Error('no book');
    const shown = await openScreenBook(pdf, 560, 700, theme);
    screen = shown.stage;
    await typeSearch(shown.host, WORDS.title);
    await shot(`screen-${theme}-1-typed`);
    await userEvent.keyboard('{Enter}{Enter}');
    await settle(900);
    await shot(`screen-${theme}-2-went`);
  }));

  it('a scanned book, and a book whose text is still being read', () => unacted(async () => {
    if (!pdf || !scanned) throw new Error('no book');
    book = await openSearchBook(scanned, { mode: 'floating', width: 1100, height: 700, theme });
    await typeSearch(book.host, 'thornwake');
    await shot(`scanned-${theme}`);
    await typeSearch(book.host, 'page 12');
    await shot(`scanned-${theme}-page`);
    await book.unmount();
    const held = heldIndex(inPageWorkers(), 120);
    book = await openSearchBook(pdf, { mode: 'floating', width: 1100, height: 700, theme, page: 3 }, held.workers, false);
    await settle(1500);
    await typeSearch(book.host, WORDS.title);
    await shot(`reading-${theme}`);
    held.release();
  }));
});
