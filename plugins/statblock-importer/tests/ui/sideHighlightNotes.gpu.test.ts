import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * A highlight's note in the side panel's list in the real reader: it stands under its highlight's name, where the name's
 * text begins and inside the row's ground, in a few lines with More; the search finds a word only the note holds and sets
 * it apart in view; a press on the note turns to the highlight with the note open on the page.
 */

const NOTE = `${'The barrow is cold and the wind howls over the stones. '.repeat(5)}Only the ferryman knows the way across the mire.`;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

async function opened(): Promise<ToolBook> {
  const one = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 1, layout: 'single' });
  book = one;
  act(() => {
    one.job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 8, rects: [[72, 100, 189, 112]], text: 'Open the gate', color: 'yellow', createdAt: 1, note: NOTE } });
    one.job.reader.edit({ type: 'highlight', highlight: { id: 'h2', page: 2, rects: [[72, 100, 189, 112]], text: 'The wight wakes at dusk', color: 'blue', createdAt: 2 } });
  });
  await settle();
  const tab = [...one.host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === t('reader.side.highlights'));
  if (!tab) throw new Error('no highlights tab');
  await userEvent.click(tab);
  await settle();
  return one;
}

function part(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

const noted = (one: ToolBook): HTMLElement => {
  const row = [...one.host.querySelectorAll<HTMLElement>('.asi-reader-side__highlight')].find((each) => each.querySelector('.asi-reader-side__note'));
  if (!row) throw new Error('no noted row');
  return row;
};

describe('a highlight\'s note in the side list', () => {
  it('stands under its name where the name\'s text begins, inside its row, in a few lines with More', async () => {
    const one = await opened();
    const row = noted(one);
    const [rowLeft, rowTop, rowRight, rowBottom] = box(row);
    const [nameLeft, , , nameBottom] = box(part(row, '.asi-reader-side__text'));
    const shown = part(row, '.asi-reader-side__note-text');
    const [noteLeft, noteTop, noteRight, noteBottom] = box(shown);
    const lines = Math.round(shown.clientHeight / parseFloat(getComputedStyle(shown).lineHeight));
    const notes = one.host.querySelectorAll('.asi-reader-side__note').length;
    await page.screenshot({ path: '__screenshots__/side-highlight-note.png', element: part(one.host, '.asi-reader-side') });
    expect([
      notes, Math.abs(noteLeft - nameLeft) <= 1, noteTop >= nameBottom - 1, noteLeft > rowLeft, noteRight <= rowRight, noteBottom <= rowBottom, rowTop < noteTop,
      lines, shown.scrollHeight > shown.clientHeight, part(row, '.asi-reader-side__note-more').textContent,
    ]).toEqual([1, true, true, true, true, true, true, 3, true, t('reader.note.more')]);
  });

  it('is found by a word only it holds, which it sets apart in view', async () => {
    const one = await opened();
    await userEvent.click(part(one.host, '.asi-reader-side__search-field'));
    await userEvent.keyboard('ferryman');
    await settle();
    const names = [...one.host.querySelectorAll('.asi-reader-side__highlight .asi-reader-side__text')].map((each) => each.textContent);
    const shown = part(one.host, '.asi-reader-side__note-text');
    const match = part(shown, '.asi-side-match');
    const [, top, , bottom] = box(shown);
    const [, matchTop, , matchBottom] = box(match);
    await page.screenshot({ path: '__screenshots__/side-highlight-note-found.png', element: part(one.host, '.asi-reader-side') });
    expect([names, match.textContent, matchTop >= top - 0.5, matchBottom <= bottom + 0.5, getComputedStyle(match).fontWeight]).toEqual([['Open the gate'], 'ferryman', true, true, '600']);
  });

  it('turns to its highlight when pressed, its note open there', async () => {
    const one = await opened();
    const before = part(one.host, '.asi-reader-page[data-reader-page]').getAttribute('data-reader-page');
    await userEvent.click(part(noted(one), '.asi-reader-side__note-go'));
    await settle(600);
    const pageShown = part(one.host, '.asi-reader-page[data-reader-page]').getAttribute('data-reader-page');
    const note = one.host.querySelector<HTMLTextAreaElement>('.asi-reader-popover .asi-reader-note__field')?.value;
    expect([before, pageShown, note]).toEqual(['1', '8', NOTE]);
  });
});
