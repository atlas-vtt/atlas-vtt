import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { CutClient } from '../../src/cutOut/work/CutClient';
import type { Rect } from '../../src/geometry/rect';
import { t } from '../../src/i18n';
import type { DraftToken } from '../../src/scanJob/book/bookDraft';
import { liftPictures } from '../../src/ui/cut/liftPictures';
import { drawnFigures } from '../support/drawnFigure';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * A click on a creature of a page, in the real reader, from the ring under the pointer to the token in the list; and a
 * second click on it, which takes the next reading of the place for the same token.
 */

/** What the place clicked at may mean: a figure and what it stands on, the figure, and the figure's head. */
const READINGS: readonly Rect[] = [[120, 160, 300, 340], [150, 180, 270, 300], [180, 210, 240, 270]];
const AT = [210, 250] as const;
/** A second click sooner than this is a double click. */
const DOUBLE_MS = 550;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  // A pointer made by a test is no pointer the browser holds, so it cannot be captured.
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms: number): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

async function until(what: () => boolean, name: string): Promise<void> {
  for (let tries = 0; tries < 150; tries++) {
    if (what()) return;
    await settle(20);
  }
  throw new Error(`never ${name}`);
}

function element(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

/** The book with the token tool on, whose cutter takes `ms` to say what was clicked, and has these readings of any place. */
async function opened(ms: number, readings: readonly Rect[] = READINGS, extracts = false): Promise<ToolBook> {
  const cutter: Pick<CutClient, 'ask' | 'point'> = {
    ...drawnFigures(0),
    point: async ({ turn }) => {
      await new Promise((done) => setTimeout(done, ms));
      const square = readings[turn % readings.length];
      return square ? { kind: 'square', square } : { kind: 'nothing' };
    },
  };
  const next = await openToolBook({ mode: 'floating', width: 1100, height: 720, page: 3, cutter, imageDraws: {}, extracts });
  book = next;
  act(() => element(next.host, `.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`).click());
  await settle(250);
  return next;
}

/** Presses and lets go at a point of the first page in view, on whatever lies on top there. */
function click(shown: ToolBook, [x, y]: readonly [number, number] = AT): void {
  const box = element(shown.host, '.asi-reader-page').getBoundingClientRect();
  const at = { clientX: box.left + (x / PAGE.width) * box.width, clientY: box.top + (y / PAGE.height) * box.height };
  const target = document.elementFromPoint(at.clientX, at.clientY);
  for (const type of ['pointerdown', 'pointerup']) act(() => void target?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse', ...at })));
}

const tokens = (shown: ToolBook): readonly DraftToken[] => shown.job.tokens?.store.getState().draft?.tokens ?? [];
const line = (shown: ToolBook): string | null => element(shown.host, 'p.asi-book-status').textContent;
const landed = (shown: ToolBook): boolean => shown.host.querySelector('.asi-token-cell canvas[data-drawn]') !== null && shown.host.querySelector('.asi-cut-lift') === null;

async function taken(readings?: readonly Rect[]): Promise<ToolBook> {
  const shown = await opened(0, readings);
  click(shown);
  await until(() => landed(shown), 'in the list');
  await settle(DOUBLE_MS);
  return shown;
}

describe('a click on a creature', () => {
  it('shows at once that it was heard, darkens the pages around it while it takes a moment, and ends as a token in the list', async () => {
    const shown = await opened(700);
    click(shown);
    const ring = element(shown.host, '.asi-cut-taking').getBoundingClientRect();
    const sheet = element(shown.host, '.asi-reader-page').getBoundingClientRect();
    const place = [((ring.left - sheet.left) / sheet.width) * PAGE.width, ((ring.top - sheet.top) / sheet.height) * PAGE.height].map(Math.round);
    const dark = (): number[] => [...shown.host.querySelectorAll('.asi-cut-looking')].map((each) => Number(getComputedStyle(each).opacity));
    const before = dark();
    await settle(600);
    const during = dark();
    await until(() => shown.host.querySelector('.asi-cut-lift') !== null, 'lifted');
    await until(() => landed(shown), 'in the list');
    await settle(400);
    expect([place, before, during.every((each) => each > 0.9), during.length, dark(), shown.host.querySelector('.asi-cut-taking')]).toEqual([[...AT], [0, 0], true, 2, [0, 0], null]);
    expect(tokens(shown).map(({ crop }) => crop)).toEqual([{ page: 3, rect: READINGS[0], cut: { at: { x: expect.closeTo(AT[0], 0), y: expect.closeTo(AT[1], 0) } } }]);
  });

  it('is one click where it is a double click', async () => {
    const shown = await opened(0);
    click(shown);
    await settle(120);
    click(shown);
    await until(() => landed(shown), 'in the list');
    await settle(300);
    expect(tokens(shown).map(({ crop }) => crop.rect)).toEqual([READINGS[0]]);
  });
});

describe('a second click on the creature just taken', () => {
  it('takes the next reading of the place for the same token, its outline and square going there, and the first again after the last', async () => {
    const shown = await taken();
    const [first] = tokens(shown);
    const offered = line(shown);
    click(shown);
    await until(() => shown.host.querySelector('.asi-cut-morph') !== null, 'on its way');
    const flight = shown.host.querySelector('.asi-cut-lift');
    const [second] = tokens(shown);
    await until(() => shown.host.querySelector('.asi-cut-morph') === null, 'there');
    const seen = [[second?.id, second?.name, second?.crop.rect, second?.crop.cut?.at?.turn], line(shown), flight];
    for (const each of [2, 0]) {
      await settle(DOUBLE_MS);
      click(shown);
      await until(() => tokens(shown)[0]?.crop.rect === READINGS[each], `at reading ${each}`);
    }
    expect([offered, seen, tokens(shown).length]).toEqual([t('cut.again'), [[first?.id, first?.name, READINGS[1], 1], t('book.tokenHint'), null], 1]);
  });

  it('says that there is no other where every reading is the figure it has', async () => {
    const shown = await taken([READINGS[0]!]);
    click(shown);
    await until(() => line(shown) === t('cut.noOther'), 'told');
    expect(tokens(shown).map(({ crop }) => [crop.rect, crop.cut?.at?.turn])).toEqual([[READINGS[0], undefined]]);
  });

  it('changes nothing the user corrected, by a stroke or by moving the square', async () => {
    const shown = await taken();
    const [token] = tokens(shown);
    const work = shown.job.tokens;
    if (!token || !work) throw new Error('no token');
    act(() => work.book.edit({ type: 'cutTokens', ids: [token.id], cut: { ...token.crop.cut, marks: [{ keep: false, radius: 4, points: [215, 245] }] } }));
    const marked = tokens(shown)[0]?.crop;
    click(shown);
    await settle(DOUBLE_MS);
    const afterStroke = tokens(shown)[0]?.crop === marked;
    act(() => work.book.edit({ type: 'cutTokens', ids: [token.id], cut: token.crop.cut ?? null }));
    act(() => work.book.edit({ type: 'moveToken', id: token.id, rect: [124, 160, 304, 340] }));
    click(shown);
    await settle(DOUBLE_MS);
    expect([afterStroke, tokens(shown).map(({ crop }) => crop.rect)]).toEqual([true, [[124, 160, 304, 340]]]);
  });
});

describe('the light on a figure\'s edge', () => {
  it('lies along its outline, not on what is hardly seen of the ground around it', async () => {
    // A square figure 40 wide in a haze that is one part in ten there.
    const canvas = new OffscreenCanvas(200, 200);
    const pen = canvas.getContext('2d');
    if (!pen) throw new Error('no canvas');
    pen.fillStyle = 'rgb(120 40 40 / 0.1)';
    pen.fillRect(0, 0, 200, 200);
    pen.fillStyle = 'rgb(120 40 40)';
    pen.fillRect(80, 80, 40, 40);
    const box = { left: 0, top: 0, width: 200, height: 200 };
    const pictures = await liftPictures({ figure: { bitmap: canvas.transferToImageBitmap(), area: [0, 0, 200, 200], outline: () => 'M80 80L120 80L120 120L80 120Z' }, rect: [0, 0, 200, 200], page: { width: 200, height: 200 }, square: box, view: box, ratio: 1 }, () => Promise.resolve(), new AbortController().signal);
    if (!pictures) throw new Error('no pictures');
    const look = new OffscreenCanvas(pictures.light.width, pictures.light.height).getContext('2d');
    look?.drawImage(pictures.light, 0, 0);
    const room = (pictures.light.width - 200) / 2;
    const light = (x: number, y: number): number => look?.getImageData(room + x, room + y, 1, 1).data[3] ?? -1;
    expect([light(79, 100) > 200, light(121, 100) > 200, light(30, 100), light(100, 170)]).toEqual([true, true, 0, 0]);
  });
});
