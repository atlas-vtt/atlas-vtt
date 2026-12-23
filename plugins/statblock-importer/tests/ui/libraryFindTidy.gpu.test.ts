import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import '../support/obsidianDom';
import { t } from '../../src/i18n';
import { atlasBox, rows, settled } from '../support/libraryBox';
import { shaOf, shelfStage, type StageBook } from '../support/shelfStage';
import { settle, unacted } from '../support/searchStage';
import type { Theme } from '../support/toolBook';

/**
 * The search of the books' text with what PDFs really give: tables of contents with dot leaders, words the extraction
 * spread over pieces, headings and stat lines in capitals, stray backslashes. In Chromium, both themes: the list reads
 * as an index, each title once, a page once, the contents' lines gone where a title says the same.
 */

const filler = (count: number): string[][] => Array.from({ length: count }, () => ['Nothing of note on this page.']);
const pagesWith = (at: Record<number, string[]>, count: number): string[][] => filler(count).map((lines, index) => at[index] ?? lines);

const LIBRARY: readonly StageBook[] = [
  {
    title: 'Wardens of the Grove', indexed: true, pages: pagesWith({
      2: ['Contents', 'Classes . . . . . . . . . . . . . . 28 Druid . . . . . . . . . . . . . . 30', 'Druid ............ 30'],
      13: ['# DRUID', 'Troubadour or Wordsmith DRUID Subclasses: Warden of the Elements', 'A druid speaks with the beasts of the wood.'],
      29: ['# DRUID', 'The druid comprises Arcana and Sage, and the circle keeps them.'],
      40: ['Every druid keeps a grove of her own.'],
    }, 60),
  },
  {
    title: 'Bestiary of the Marches', indexed: true, pages: pagesWith({
      4: ['Challenge Rating ............ 382 Druid'],
      45: ['Languages Unde rstands Common and Druidic but can\'t speak CR 7 (XP 2,900;'],
      46: ['POWER . - BE L AK TH E O UT CAST, DRUID OF THE TWIL I GHT GROVE GULTHIAS', 'Perception 19 Languages Common, Druidic CR 16 (XP 15,000; PB +5) I\\ T'],
      50: ['The outcast of the twilight grove understands the old tongue.'],
    }, 60),
  },
  {
    title: 'Hope and Thorns', indexed: true, pages: pagesWith({
      ...Object.fromEntries([120, 125, 130, 135, 140, 145].map((at) => [at, [`A druid of the marsh walks page ${at}.`]])),
      117: ['# Druids', 'Options available to a tier one druid do not include flight, so take care.', 'A druid character can rely on their beastform.', 'Druids and their beasts navigate the skies together.'],
      132: ['# Druids', 'More on druids and their circles.'],
    }, 160),
  },
];

const cleanup: (() => void)[] = [];

beforeAll(async () => {
  await page.viewport(1280, 900);
});

afterEach(() => {
  for (const each of cleanup.splice(0).reverse()) each();
  document.body.replaceChildren();
});

async function searched(theme: Theme): Promise<ReturnType<typeof atlasBox>> {
  const { shelf } = await shelfStage(LIBRARY);
  const atlas = atlasBox(shelf, { theme, books: LIBRARY.map((_, at) => shaOf(at)) }, cleanup);
  await atlas.type('druid');
  await settled(atlas.host, LIBRARY.length);
  return atlas;
}

/** What a row of a book says, its kind first. */
const said = (row: HTMLElement): string => `${row.dataset.kind ?? ''}: ${row.textContent ?? ''}`;
const ofBook = (host: HTMLElement, title: string): HTMLElement[] => {
  const all = rows(host);
  const at = all.findIndex((row) => row.dataset.kind === 'book' && row.textContent?.includes(title));
  const next = all.findIndex((row, index) => index > at && row.dataset.kind === 'book');
  return all.slice(at + 1, next < 0 ? undefined : next);
};

describe.each(['dark', 'light'] as const satisfies readonly Theme[])('the search of the books\' text over the lines PDFs give, %s', (theme) => {
  it('reads as an index: each title once, a page once, leaders, spread words and capitals tidied', () => unacted(async () => {
    const atlas = await searched(theme);
    await page.screenshot({ path: `__screenshots__/library-find-tidy-${theme}.png` });
    const shown = rows(atlas.host).map(said);
    // No dot leaders, stray backslash or letter-spaced capitals are left.
    expect(shown.filter((row) => /(?:\.\s?){4,}|\\|TWIL I GHT|Unde rstands/u.test(row))).toEqual([]);

    // The core book: its title once, over the two pages it heads; its contents' lines gone, as the title says the same.
    expect(ofBook(atlas.host, 'Wardens of the Grove').map(said)).toEqual([
      `section: ${t('book.find.page', { page: '24' })}Druid${t('library.find.section')} · ${t('library.find.pages', { count: 2 })}`,
      // A line's snippet begins on the line before, the title's here.
      `page: ${t('book.find.page', { page: '24' })}Druid Troubadour or Wordsmith DRUID Subclasses: Warden of the Elements…${t('library.find.matches', { count: 2 })}`,
      `page: ${t('book.find.page', { page: '40' })}Druid The druid comprises Arcana and Sage, and the…`,
      `page: ${t('book.find.page', { page: '51' })}Every druid keeps a grove of her own.`,
    ]);

    // The bestiary has no title that holds the search: its contents' lines stand in one row, marked as such.
    const bestiary = ofBook(atlas.host, 'Bestiary of the Marches');
    expect(bestiary.map((row) => row.dataset.kind)).toEqual(['page', 'page', 'contents']);
    expect(bestiary.map((row) => row.querySelector('.asi-library-find__aside')?.textContent ?? '')).toEqual(['', t('library.find.matches', { count: 2 }), t('library.find.contents')]);
    expect(bestiary.map((row) => row.querySelector('.asi-book-find__line')?.textContent)).toEqual([
      'Languages Understands Common and Druidic but can\'t speak CR 7 (XP 2,900;',
      'Power . - Be L AK the Outcast, DRUID of the Twilight Grove Gulthias…',
      'Challenge Rating · 382 Druid',
    ]);
    // The match itself stands as it is on the page, marked.
    expect([...atlas.host.querySelectorAll('mark')].map((mark) => mark.textContent).filter((text) => text?.toLowerCase() !== 'druid')).toEqual([]);

    // A page whose three lines hold the search is one row, its count after its first line.
    const hope = ofBook(atlas.host, 'Hope and Thorns');
    expect(hope.map((row) => row.querySelector('.asi-library-find__aside')?.textContent ?? '')).toEqual([
      `${t('library.find.section')} · ${t('library.find.pages', { count: 2 })}`, t('library.find.matches', { count: 3 }), '', '', '',
    ]);
  }));
});

describe('the button that shows all of a book\'s results', () => {
  it('lists them in place, then fewer again, quiet text with a chevron that turns, lit without a ring', () => unacted(async () => {
    const atlas = await searched('dark');
    const more = (): HTMLElement | null => ofBook(atlas.host, 'Hope and Thorns').find((row) => row.dataset.kind === 'more') ?? null;
    const button = (): HTMLElement | null | undefined => more()?.querySelector<HTMLElement>('.asi-library-find__more');
    const before = ofBook(atlas.host, 'Hope and Thorns').length;
    expect(button()?.textContent).toBe(t('library.find.showAll', { count: 14 }));
    expect(getComputedStyle(button() ?? document.body).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(more()?.getBoundingClientRect().width).toBeLessThan(160);

    more()?.click();
    await settle(400);
    expect(button()?.textContent).toBe(t('library.find.showFewer'));
    expect(getComputedStyle(button()?.querySelector('svg') ?? document.body).transform).not.toBe('none');
    expect(ofBook(atlas.host, 'Hope and Thorns').length).toBeGreaterThan(before);
    // The current row is lit as a button is; the list that holds the keys draws no ring.
    expect(getComputedStyle(button() ?? document.body).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    const list = atlas.host.querySelector<HTMLElement>('.asi-library-find__list');
    list?.focus();
    expect([getComputedStyle(list ?? document.body).outlineStyle, getComputedStyle(list ?? document.body).boxShadow]).toEqual(['none', 'none']);
    await page.screenshot({ path: '__screenshots__/library-find-all.png' });

    more()?.click();
    await settle(400);
    expect(button()?.textContent).toBe(t('library.find.showAll', { count: 14 }));
    expect(ofBook(atlas.host, 'Hope and Thorns').length).toBe(before);
  }));
});
