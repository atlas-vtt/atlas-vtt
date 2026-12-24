import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/geometry/rect';
import { box } from '../support/bookOnlyPanel';
import { screenPixels } from '../support/screenPixels';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * A highlight shows that it can be pressed, under a real pointer: deeper and with the pointing hand while the pointer is
 * over it, deeper still pressed, and open once let go; none of it while a tool takes the pointer, nor while a drag
 * selects text across a highlight to make another.
 */

/** A highlight beside the text, and one over the page's line of text (72 to 189 points, 100 to 112). */
const BESIDE: readonly Rect[] = [[52, 131.5, 276, 147], [52, 146.5, 276, 162]];
const OVER_TEXT: readonly Rect[] = [[70, 99, 191, 113]];

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const light = ([red, green, blue]: readonly number[]): number => 0.3 * (red ?? 0) + 0.59 * (green ?? 0) + 0.11 * (blue ?? 0);

async function opened(): Promise<{ one: ToolBook; sheet: HTMLElement; to: (x: number, y: number) => { x: number; y: number } }> {
  const one = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 4, layout: 'single' });
  book = one;
  act(() => {
    one.job.reader.edit({ type: 'highlight', highlight: { id: 'beside', page: 4, rects: BESIDE, text: 'beside', color: 'blue', createdAt: 1 } });
    one.job.reader.edit({ type: 'highlight', highlight: { id: 'over', page: 4, rects: OVER_TEXT, text: 'Open the gate', color: 'yellow', createdAt: 2 } });
  });
  await settle(600);
  const sheet = one.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="4"]');
  if (!sheet) throw new Error('no page');
  const to = (x: number, y: number): { x: number; y: number } => {
    const [left, top, right, bottom] = box(sheet);
    return { x: left + (x / PAGE.width) * (right - left), y: top + (y / PAGE.height) * (bottom - top) };
  };
  return { one, sheet, to };
}

/** The highlight's state as the page marks it, and how light its shape is where no text lies. */
async function seen(one: ToolBook, spot: { x: number; y: number }): Promise<[string | null, string | null, number]> {
  await settle(300);
  const pixel = await screenPixels();
  const over = one.host.querySelector('.asi-reader-mark[data-over]')?.getAttribute('data-color') ?? null;
  const pressed = one.host.querySelector('.asi-reader-mark[data-pressed]')?.getAttribute('data-color') ?? null;
  return [over, pressed, Math.round(light(pixel(Math.floor(spot.x), Math.floor(spot.y))))];
}

describe('a highlight on the page', () => {
  it('deepens under the pointer with the pointing hand, deeper pressed, and opens once let go', async () => {
    const { one, sheet, to } = await opened();
    const spot = to(54, 150);
    const rest = await seen(one, spot);
    await userEvent.pointer({ coords: to(150, 150) });
    const over = await seen(one, spot);
    const hand = sheet.hasAttribute('data-over-highlight') && getComputedStyle(one.host.querySelector('.asi-reader-text') ?? sheet).cursor;
    await userEvent.pointer({ keys: '[MouseLeft>]' });
    const pressed = await seen(one, spot);
    await userEvent.pointer({ keys: '[/MouseLeft]' });
    await settle();
    const open = one.host.querySelector('.asi-reader-mark[data-open]')?.getAttribute('data-color') ?? null;
    await userEvent.pointer({ coords: { x: 5, y: 5 } });
    const away = await seen(one, spot);
    expect([rest.slice(0, 2), over.slice(0, 2), pressed.slice(0, 2), over[2] < rest[2] - 3, pressed[2] < over[2] - 3, hand, open, away.slice(0, 2)]).toEqual([
      [null, null], ['blue', null], ['blue', 'blue'], true, true, 'pointer', 'blue', [null, null],
    ]);
  });

  it('shows nothing of it while a tool takes the pointer', async () => {
    const { one, sheet, to } = await opened();
    // The pointer over the highlight as the tool comes on, by its key or its button pressed with the keyboard.
    await userEvent.pointer({ coords: to(150, 150) });
    await settle();
    act(() => one.host.querySelector<HTMLElement>(`.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`)?.click());
    await settle();
    const over = await seen(one, to(54, 150));
    await userEvent.pointer({ keys: '[MouseLeft>]' });
    const pressed = await seen(one, to(54, 150));
    await userEvent.pointer({ keys: '[/MouseLeft]' });
    expect([over.slice(0, 2), pressed.slice(0, 2), sheet.hasAttribute('data-over-highlight')]).toEqual([[null, null], [null, null], false]);
  });

  it('gives way to a drag that selects text across a highlight, which ends in a selection to highlight, not in the highlight opened', async () => {
    const { one, sheet, to } = await opened();
    // Hovered first, so the page's text is laid out under the pointer.
    await userEvent.pointer({ coords: to(76, 106) });
    await settle(900);
    await userEvent.pointer([{ coords: to(76, 106) }, { keys: '[MouseLeft>]' }, { coords: to(120, 106) }, { coords: to(185, 106) }]);
    const dragging = await seen(one, to(54, 150));
    await userEvent.pointer({ keys: '[/MouseLeft]' });
    await settle();
    const popover = one.host.querySelector('.asi-reader-popover')?.getAttribute('aria-label') ?? null;
    expect([dragging.slice(0, 2), popover]).toEqual([[null, null], t('reader.selection.label')]);
  });
});
