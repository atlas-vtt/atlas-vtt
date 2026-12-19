import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { contrast, screenNow, seenIn, textBox, type Box, type Screen } from '../support/contrast';
import { WORDS } from '../support/searchBook';
import { openSearchBook, readySearchPdf, settle, typeSearch, unacted, type SearchPdf } from '../support/searchStage';
import type { Rgb } from '../support/screenPixels';
import type { Theme, ToolBook } from '../support/toolBook';

/**
 * The search as it is seen, measured from the pixels on screen under Obsidian's default dark and light themes: every
 * text of it stands off its ground by 4.5 to 1 at least and every mark that carries meaning by 3 to 1 (WCAG 2 AA),
 * the row under the pointer and the current row are told apart from the rest and from each other in no accent, and
 * the marks on a page leave its print as dark as it is, on white paper and on tinted.
 */

const TEXT = 4.5;
const MARK = 3;

let book: ToolBook | null = null;
let tinted: SearchPdf | null = null;
let white: SearchPdf | null = null;
const measured: Record<string, number> = {};

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  tinted = await readySearchPdf();
  white = await readySearchPdf({ pages: 48, white: true });
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
  await commands.writeFile('plugins/statblock-importer/tests/ui/__screenshots__/find-contrast.json', JSON.stringify(measured, null, 1)).catch(() => undefined);
});

function one(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`nothing at ${selector}`);
  return element;
}

const boxOf = (element: Element): Box => {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { left, top, right, bottom };
};

/** The rows of the list by kind, as they stand now. */
function rows(host: HTMLElement): { readonly titles: HTMLElement[]; readonly lines: HTMLElement[] } {
  const hits = [...host.querySelectorAll<HTMLElement>('.asi-book-find__hit')];
  return { titles: hits.filter((row) => row.dataset.kind !== 'text'), lines: hits.filter((row) => row.dataset.kind === 'text') };
}

/** What follows the match in a line of the text: its own run of text. */
function afterMatch(line: HTMLElement): Box {
  const node = one(line, '.asi-book-find__rest').lastChild;
  if (!node) throw new Error('no text after the match');
  const range = document.createRange();
  range.selectNodeContents(node);
  return boxOf(range as unknown as Element);
}

describe.each(['dark', 'light'] as const satisfies readonly Theme[])('the search as it is seen, %s', (theme) => {
  const under: [string, number, number][] = [];
  const hold = (name: string, screen: Screen, box: Box, least: number): void => {
    const ratio = Math.round(seenIn(screen, box).ratio * 100) / 100;
    measured[`${theme} ${name}`] = ratio;
    if (ratio < least) under.push([name, ratio, least]);
  };

  it('sets every text off its ground by 4.5 to 1 and every mark by 3 to 1, in the field and in the list', () => unacted(async () => {
    if (!tinted) throw new Error('no book');
    const opened = await openSearchBook(tinted, { mode: 'floating', width: 1100, height: 700, theme, page: 3 });
    book = opened;
    const { host } = opened;
    await typeSearch(host, '');
    const field = one(host, '.asi-book-find__field');
    const input = one(field, 'input');
    const typed = (): Box => ({ ...boxOf(input), right: boxOf(input).left + 70 });
    hold('placeholder', await screenNow(), typed(), TEXT);

    await typeSearch(host, WORDS.title);
    let screen = await screenNow();
    hold('typed text', screen, typed(), TEXT);
    hold('count', screen, textBox(one(field, '.asi-book-find__count')), TEXT);
    hold('search icon', screen, boxOf(one(field, ':scope > svg')), MARK);
    for (const label of ['book.find.previous', 'book.find.next', 'book.find.close'] as const) hold(`button ${label}`, screen, boxOf(one(field, `[aria-label="${t(label)}"] svg`)), MARK);
    const section = one(host, '.asi-book-find__section');
    hold('section name', screen, textBox(one(section, 'span')), TEXT);
    hold('section count', screen, textBox(one(section, '.asi-book-find__tally')), TEXT);
    const group = one(host, '.asi-book-find__group');
    hold('page head', screen, textBox(one(group, 'span')), TEXT);
    hold('page count', screen, textBox(one(group, '.asi-book-find__tally')), TEXT);
    const { titles, lines } = rows(host);
    const [current, title] = titles;
    const [line, pointed] = lines;
    if (!current || !title || !line || !pointed) throw new Error('rows are missing');
    hold('title', screen, textBox(one(title, '.asi-book-find__label')), TEXT);
    hold('title page', screen, textBox(one(title, '.asi-book-find__page')), TEXT);
    hold('current title', screen, textBox(one(current, '.asi-book-find__label')), TEXT);
    hold('current title page', screen, textBox(one(current, '.asi-book-find__page')), TEXT);
    hold('line before match', screen, textBox(one(line, '.asi-book-find__lead > span')), TEXT);
    hold('line match', screen, textBox(one(line, 'mark')), TEXT);
    hold('line after match', screen, afterMatch(line), TEXT);

    await userEvent.hover(pointed);
    await settle(200);
    screen = await screenNow();
    hold('pointed line before match', screen, textBox(one(pointed, '.asi-book-find__lead > span')), TEXT);
    hold('pointed line after match', screen, afterMatch(pointed), TEXT);
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await userEvent.hover(field);
    await settle(200);
    screen = await screenNow();
    const walked = one(host, '.asi-book-find__hit[aria-selected="true"]');
    expect(walked.dataset.kind).toBe('text');
    hold('current line before match', screen, textBox(one(walked, '.asi-book-find__lead > span')), TEXT);
    hold('current line after match', screen, afterMatch(walked), TEXT);

    await typeSearch(host, WORDS.nowhere);
    hold('nothing found', await screenNow(), textBox(one(host, '.asi-book-find__note')), TEXT);
    expect(under).toEqual([]);
  }));

  it('tells the row under the pointer and the current row apart from the rest and from each other, in no accent', () => unacted(async () => {
    if (!tinted) throw new Error('no book');
    const opened = await openSearchBook(tinted, { mode: 'floating', width: 1100, height: 700, theme, page: 3 });
    book = opened;
    await typeSearch(opened.host, WORDS.title);
    const { titles, lines } = rows(opened.host);
    const [current] = titles;
    const [rest, pointed] = lines;
    if (!current || !rest || !pointed) throw new Error('rows are missing');
    // As tall as Atlas's rows of a menu or a select: its control height.
    const control = parseFloat(getComputedStyle(current).getPropertyValue('--input-height'));
    expect(control).toBeGreaterThanOrEqual(30);
    for (const row of [current, rest]) expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(control);
    await userEvent.hover(pointed);
    await settle(250);
    const screen = await screenNow();
    // A row's fill, read where it has no text: the strip at its end.
    const fill = (row: HTMLElement): Rgb => {
      const box = boxOf(row);
      return seenIn(screen, { ...box, left: box.right - 30, top: box.top + 4, bottom: box.bottom - 4 }).ground;
    };
    const [plain, hovered, chosen] = [fill(rest), fill(pointed), fill(current)];
    const apart = { 'pointer from rest': contrast(hovered, plain), 'current from rest': contrast(chosen, plain), 'current from pointer': contrast(chosen, hovered) };
    for (const [name, ratio] of Object.entries(apart)) measured[`${theme} fill ${name}`] = Math.round(ratio * 100) / 100;
    expect(Object.values(apart).every((ratio) => ratio >= 1.1), JSON.stringify(apart)).toBe(true);
    // Neutral: no channel of a fill stands off the others, as an accent's would.
    for (const colour of [hovered, chosen]) expect(Math.max(...colour) - Math.min(...colour)).toBeLessThanOrEqual(4);
    // The mark at the current row's start, which the row under the pointer has not.
    const start = (row: HTMLElement): Box => ({ left: boxOf(row).left, right: boxOf(row).left + 5, top: boxOf(row).top + 9, bottom: boxOf(row).bottom - 9 });
    const [marked, unmarked] = [seenIn(screen, start(current)).ratio, seenIn(screen, start(pointed)).ratio];
    measured[`${theme} current row's mark`] = Math.round(marked * 100) / 100;
    expect(marked).toBeGreaterThanOrEqual(MARK);
    expect(unmarked).toBeLessThan(1.05);
  }));

  it.each([['tinted paper', (): SearchPdf | null => tinted], ['white paper', (): SearchPdf | null => white]] as const)('marks every match on a page and rings the one gone to, the print under them as dark as beside them, on %s', (paper, pdf) => unacted(async () => {
    const source = pdf();
    if (!source) throw new Error('no book');
    const opened = await openSearchBook(source, { mode: 'full', theme, page: 3, layout: 'single' });
    book = opened;
    // Print large enough to reach its own ink on screen: small print is all edge, which the screen draws lighter.
    for (let times = 0; times < 4; times++) one(opened.host, `[aria-label="${t('book.zoomIn')}"]`).click();
    await settle(600);
    await typeSearch(opened.host, WORDS.title);
    // Past the titles to the first line of the text, on a page with four matches.
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    await settle(2500);
    const gone = one(opened.host, '.asi-reader-found[data-current]');
    const others = [...opened.host.querySelectorAll<HTMLElement>('.asi-reader-found:not([data-current])')];
    expect(opened.host.querySelectorAll('.asi-reader-found').length).toBe(4);
    const other = others.find((each) => each.getBoundingClientRect().top > 140 && each.getBoundingClientRect().bottom < window.innerHeight);
    if (!other) throw new Error('no other match in view');
    const screen = await screenNow();
    await page.screenshot({ path: `__screenshots__/find-marks-${theme}-${paper.replace(' ', '-')}.png` });
    const sheet = boxOf(gone.closest('.asi-reader-page') ?? gone);
    const mark = boxOf(gone);
    // The paper, read in the page's margin beside the marked line.
    const ground = screen(sheet.left + 12, (mark.top + mark.bottom) / 2);
    // The print of the same line beside the mark, as wide as the mark.
    const beside: Box = { ...mark, left: mark.right + 8, right: mark.right + 8 + (mark.right - mark.left) };
    const [inMark, besideMark] = [seenIn(screen, mark), seenIn(screen, beside)];
    const name = `${theme} ${paper}`;
    measured[`${name}: print on the current mark`] = Math.round(inMark.ratio * 100) / 100;
    measured[`${name}: print beside it`] = Math.round(besideMark.ratio * 100) / 100;
    expect(inMark.ratio).toBeGreaterThanOrEqual(TEXT);
    // As dark as beside it, but for what the edges of other letters give: the mark takes nothing of the print's ink.
    expect(contrast(inMark.ink, besideMark.ink)).toBeLessThan(1.3);
    // The ring: the colour of the line that runs just over the mark's box.
    const ring = contrast(seenIn(screen, { left: mark.left, right: mark.right, top: mark.top - 3, bottom: mark.top - 1 }).ground, ground);
    measured[`${name}: ring off the paper`] = Math.round(ring * 100) / 100;
    expect(ring).toBeGreaterThanOrEqual(MARK);
    const marked = seenIn(screen, boxOf(other));
    measured[`${name}: print on another match`] = Math.round(marked.ratio * 100) / 100;
    measured[`${name}: another match off the paper`] = Math.round(contrast(marked.ground, ground) * 100) / 100;
    expect(marked.ratio).toBeGreaterThanOrEqual(TEXT);
    expect(contrast(marked.ground, ground)).toBeGreaterThanOrEqual(1.15);
    // Told from each other by their fill too, not by the ring alone.
    expect(contrast(inMark.ground, marked.ground)).toBeGreaterThanOrEqual(1.15);
  }));
});
