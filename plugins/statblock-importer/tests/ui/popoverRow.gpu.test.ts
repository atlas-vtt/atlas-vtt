import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The row at the head of a highlight's popover: the swatches at its start, as far from the top as from the side and the
 * note under them, the actions at its end, and both ends concentric with the popover's corners.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function part(selector: string): HTMLElement {
  const found = book?.host.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

describe('the row of a highlight\'s popover', () => {
  it('stands evenly inside the corners it is concentric with, the actions at its far end', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 4, layout: 'single' });
    const { job } = book;
    act(() => job.reader.edit({ type: 'highlight', highlight: { id: 'h', page: 4, rects: [[70, 99, 191, 113]], text: 'Open the gate', color: 'yellow', createdAt: 1, note: 'Bones in the moss' } }));
    await settle(600);
    await userEvent.click(part('.asi-reader-note-badge'));
    await settle(600);
    await page.screenshot({ path: '__screenshots__/popover-row.png' });
    const surface = part('.asi-reader-popover__surface');
    const border = surface.clientLeft;
    const [left, top, right] = box(surface);
    const [dotLeft, dotTop, dotRight, dotBottom] = box(part('.asi-reader-popover__color'));
    const [lastLeft, lastTop, lastRight] = box(part(`.asi-reader-popover__actions [aria-label="${t('reader.highlight.remove')}"]`));
    const [noteLeft, noteTop] = box(part('.asi-reader-note'));
    const edge = [dotLeft - left, dotTop - top];
    const near = (value: number, to: number): boolean => Math.abs(value - to) <= 0.75;
    const corner = parseFloat(getComputedStyle(surface).borderTopLeftRadius);
    expect({
      swatchEven: near(edge[0] ?? 0, edge[1] ?? -9) && near(noteTop - dotBottom, (edge[1] ?? 0) - border),
      noteUnderSwatch: near(noteLeft, dotLeft),
      swatchConcentric: near((edge[0] ?? 0) + (dotRight - dotLeft) / 2, corner),
      actionConcentric: near(right - lastRight + (lastRight - lastLeft) / 2, corner) && near(lastTop - top, right - lastRight),
    }).toEqual({ swatchEven: true, noteUnderSwatch: true, swatchConcentric: true, actionConcentric: true });
  });
});
