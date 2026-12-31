// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import type { CutAnswer, CutRequest } from '../../src/cutOut/work/cutProtocol';
import type { FrameFinder } from '../../src/cutOut/work/frameAt';
import type { DraftAction } from '../../src/scanJob/book/draftReducer';
import { TokenPictures } from '../../src/tokens/TokenPictures';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook, type OpenedBook } from '../tokens/tokenBookRig';
import { mountPanel, type MountedPanel } from '../tokens/tokensPanel';

/** The controls of a figure cut out, in the token list, on its page and over it while it is touched up. */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const named = (root: ParentNode, name: string): HTMLButtonElement | null => [...root.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.getAttribute('aria-label') === name || button.textContent === name) ?? null;

/** A book with the token tool on and one token drawn, whose figures `answer` cuts. */
async function drawn(answer: (request: CutRequest) => CutAnswer): Promise<{ readonly panel: MountedPanel; readonly crop: (token?: number) => unknown; readonly edit: (action: DraftAction) => void; readonly row: () => HTMLElement; /** The first token open in the panel, opened where the grid shows. */ readonly one: () => HTMLElement; readonly frames: (find: FrameFinder['frameAt']) => void; readonly rig: OpenedBook; readonly library: ReturnType<typeof tokenLibrary> }> {
  // jsdom scrolls nothing and escapes no selector.
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  const vault = memoryApp();
  const library = tokenLibrary();
  const rig = await openBook({ library, app: vault.app, assetManager: null, cutter: { ask: async (request) => answer(request), point: async () => ({ kind: 'nothing' }) } });
  const panel = mountPanel({ job: rig.job, vault });
  await panel.settle();
  panel.click(panel.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`));
  await panel.settle();
  panel.drag(panel.host.querySelector('.asi-token-layer'), [70, 70], [70, 110]);
  await panel.settle();
  await panel.settle();
  const work = rig.job.tokens;
  if (!work) throw new Error('no token work');
  const row = (): HTMLElement => {
    const found = panel.host.querySelector<HTMLElement>('.asi-token-cell');
    if (!found) throw new Error('no row');
    return found;
  };
  const one = (): HTMLElement => {
    const open = (): HTMLElement | null => panel.host.querySelector<HTMLElement>('.asi-open-token');
    if (!open()) panel.click(row().querySelector('.asi-token-cell__open'));
    const found = open();
    if (!found) throw new Error('nothing opened');
    return found;
  };
  const { frames } = rig.job;
  if (!frames) throw new Error('nothing finds squares');
  return { panel, row, one, rig, library, frames: (find) => void vi.spyOn(frames, 'frameAt').mockImplementation(find), crop: (token = 0) => work.store.getState().draft?.tokens[token]?.crop.cut, edit: (action) => act(() => work.book.edit(action)) };
}

const NONE = (): CutAnswer => ({ kind: 'figure', figure: null });

const press = (target: EventTarget, key: string, more: KeyboardEventInit = {}): void => act(() => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
});

describe('a square drawn', () => {
  it('has its background removed, and says in its row and to a screen reader where no figure was found', async () => {
    const { panel, row, crop } = await drawn(NONE);
    const said = [...panel.host.querySelectorAll('[role="status"].asi-visually-hidden')].map((each) => each.textContent);
    expect([crop(), row().querySelector('.asi-token-cell__told')?.textContent, said.includes(t('cut.none'))]).toEqual([{}, t('cut.none'), true]);
  });

  it('keeps its background on a press, with Touch up greyed out and why, and so does the next one', async () => {
    const { panel, one, crop } = await drawn(NONE);
    panel.click(named(one(), t('cut.keepBackground')));
    const why = named(one(), t('cut.touchUp'));
    const described = document.getElementById(why?.getAttribute('aria-labelledby') ?? '')?.textContent;
    const first = [crop(), why?.getAttribute('aria-disabled'), described];
    panel.drag(panel.host.querySelector('.asi-token-layer'), [160, 160], [240, 240]);
    await panel.settle();
    expect([first, panel.host.querySelectorAll('.asi-token-cell').length, [crop(0), crop(1)]]).toEqual([[undefined, 'true', t('cut.backgroundFirst')], 2, [undefined, undefined]]);
  });

  it('takes no strokes over from a token removed before it, whose name it was given', async () => {
    const { panel, row, one, crop, edit } = await drawn(NONE);
    edit({ type: 'cutTokens', ids: [row().dataset.token ?? ''], cut: { marks: [{ keep: false, radius: 20, points: [100, 100] }] } });
    panel.click(named(one(), t('cut.keepBackground')));
    panel.click(named(row(), t('book.token.remove')));
    await panel.settle();
    panel.drag(panel.host.querySelector('.asi-token-layer'), [40, 40], [120, 120]);
    await panel.settle();
    panel.click(named(one(), t('cut.removeBackground')));
    expect(crop()).toEqual({});
  });

  it('has its strokes back once its background is removed again', async () => {
    const { panel, row, one, crop, edit } = await drawn(NONE);
    const marks = [{ keep: true, radius: 5, points: [100, 100] }];
    const id = row().dataset.token ?? '';
    edit({ type: 'cutTokens', ids: [id], cut: { marks } });
    panel.click(named(one(), t('cut.keepBackground')));
    const kept = crop();
    panel.click(named(one(), t('cut.removeBackground')));
    expect([kept, crop()]).toEqual([undefined, { marks }]);
  });
});

describe('a click on a page', () => {
  /** A click on the page at a point of the screen, where 300 by 400 pixels show 600 by 800 points. */
  const click = (panel: MountedPanel, at: readonly [number, number]): void => panel.drag(panel.host.querySelector('.asi-token-layer'), at, at);
  const line = (panel: MountedPanel): string[] => [...panel.host.querySelectorAll('.asi-book-status')].map((each) => each.textContent ?? '');

  it('takes the square its creature stands in, as if it had been drawn, with a ring of light under the pointer meanwhile', async () => {
    const { panel, row, frames, crop } = await drawn(NONE);
    const asked: unknown[] = [];
    let answer: (rect: readonly [number, number, number, number]) => void = () => undefined;
    frames((page, at) => {
      asked.push([page, at]);
      return new Promise((resolve) => { answer = resolve; });
    });
    click(panel, [200, 250]);
    // Pressed again while it is looked for, it is the same click.
    click(panel, [203, 251]);
    const waiting = panel.host.querySelectorAll('.asi-cut-taking').length;
    await act(async () => answer([350, 450, 470, 570]));
    await panel.settle();
    expect([asked, waiting, panel.host.querySelectorAll('.asi-token-cell').length, row().dataset.token]).toEqual([[[0, { x: 400, y: 500 }]], 1, 2, 't1']);
    // Its place is kept with it, so the same creature is found after a restart.
    expect([crop(0), crop(1)]).toEqual([{}, { at: { x: 400, y: 500 } }]);
  });

  it('in a token\'s square takes another creature that stands there, and the token\'s own no second time', async () => {
    const { panel, frames } = await drawn(NONE);
    const square = panel.host.querySelector('.asi-book-token');
    let found: readonly [number, number, number, number] = [62, 62, 222, 222];
    frames(async () => found);
    panel.drag(square, [60, 60], [60, 60]);
    await panel.settle();
    const own = [panel.host.querySelectorAll('.asi-token-cell').length, line(panel)];
    found = [70, 70, 130, 130];
    // Elsewhere than before, where a second click so soon would be a double click.
    panel.drag(square, [48, 48], [48, 48]);
    await panel.settle();
    expect([own, panel.host.querySelectorAll('.asi-token-cell').length]).toEqual([[1, [t('book.tokenHint')]], 2]);
  });

  it('that finds nothing makes no token, and the line over the pages says so', async () => {
    const { panel, frames } = await drawn(NONE);
    frames(async () => null);
    const before = line(panel);
    click(panel, [200, 250]);
    await panel.settle();
    expect([before, line(panel), panel.host.querySelectorAll('.asi-token-cell').length]).toEqual([[t('book.tokenHint')], [t('cut.nothing')], 1]);
  });

  /** Presses Import, and what it asks. */
  async function imported(panel: MountedPanel): Promise<void> {
    panel.click(panel.host.querySelector('.asi-book-bar__import button'));
    await panel.settle();
    const dialog = document.body.querySelector('.asi-book-save-dialog');
    if (dialog) panel.click(named(dialog, t('book.import')));
    await panel.settle();
  }
  const TOKEN = (request: CutRequest): CutAnswer => (request.wish.kind === 'token' ? { kind: 'token', pictures: null } : NONE());
  const inAtlas = (panel: MountedPanel): number => panel.host.querySelectorAll('.asi-tokens-saved__pictures li').length;

  it('is waited for by an Import pressed while its creature is still looked for, and so is its name', async () => {
    const { panel, frames, rig, library } = await drawn(TOKEN);
    let answer: (rect: readonly [number, number, number, number]) => void = () => undefined;
    let say: (name: string) => void = () => undefined;
    frames(() => new Promise((resolve) => { answer = resolve; }));
    vi.spyOn(rig.job.figureNames, 'nameFor').mockImplementation(() => new Promise((resolve) => { say = resolve; }));
    click(panel, [200, 250]);
    await imported(panel);
    const waiting = [library.made.length, panel.host.querySelector('.asi-import-progress') !== null];
    await act(async () => answer([350, 450, 470, 570]));
    await panel.settle();
    const unnamed = library.made.length;
    await act(async () => say('Bog Hag'));
    await panel.settle();
    await panel.settle();
    expect([waiting, unnamed, library.made.length, library.made.at(-1)?.name, inAtlas(panel)]).toEqual([[0, true], 0, 2, 'Bog Hag', 2]);
  });

  it('takes nothing while an Import writes the book, whose result shows what it made', async () => {
    const { panel, frames, rig, library } = await drawn(TOKEN);
    let draw: (picture: ArrayBuffer) => void = () => undefined;
    vi.spyOn(rig.job.document, 'picture').mockImplementation(() => new Promise((resolve) => { draw = resolve; }));
    frames(async () => [350, 450, 470, 570]);
    await imported(panel);
    click(panel, [200, 250]);
    panel.drag(panel.host.querySelector('.asi-token-layer'), [160, 160], [240, 240]);
    await panel.settle();
    await act(async () => draw(new ArrayBuffer(16)));
    await panel.settle();
    await panel.settle();
    expect([library.made.length, rig.job.tokens?.store.getState().draft?.tokens.length, inAtlas(panel)]).toEqual([1, 1, 1]);
  });

  it('names two creatures found at once apart', async () => {
    const { panel, frames, rig } = await drawn(NONE);
    const answers: ((rect: readonly [number, number, number, number]) => void)[] = [];
    frames(() => new Promise((resolve) => { answers.push(resolve); }));
    click(panel, [200, 250]);
    click(panel, [250, 300]);
    await act(async () => {
      answers[0]?.([350, 450, 470, 570]);
      answers[1]?.([470, 570, 590, 690]);
    });
    await panel.settle();
    expect(new Set(rig.job.tokens?.store.getState().draft?.tokens.map(({ name }) => name)).size).toBe(3);
  });

  it('whose token is removed again gives its name to no other drawn after it', async () => {
    const { panel, frames, rig, row, edit } = await drawn(NONE);
    const say: ((name: string | null) => void)[] = [];
    vi.spyOn(rig.job.figureNames, 'nameFor').mockImplementation(() => new Promise((resolve) => { say.push(resolve); }));
    edit({ type: 'removeToken', id: row().dataset.token ?? '' });
    frames(async (_page, at) => [at.x - 50, at.y - 50, at.x + 50, at.y + 50]);
    click(panel, [200, 250]);
    await panel.settle();
    edit({ type: 'removeToken', id: row().dataset.token ?? '' });
    click(panel, [100, 100]);
    await panel.settle();
    await act(async () => say[0]?.('Bog Hag'));
    await panel.settle();
    expect([say.length, rig.job.tokens?.store.getState().draft?.tokens.map(({ name }) => name === 'Bog Hag')]).toEqual([2, [false]]);
  });

  it('takes nothing any more once its page was turned away', async () => {
    const { panel, frames } = await drawn(NONE);
    let answer: (rect: readonly [number, number, number, number]) => void = () => undefined;
    frames(() => new Promise((resolve) => { answer = resolve; }));
    click(panel, [200, 250]);
    panel.click(named(panel.host, t('book.next')));
    await panel.settle();
    await act(async () => answer([350, 450, 470, 570]));
    await panel.settle();
    expect(panel.host.querySelectorAll('.asi-token-cell')).toHaveLength(1);
  });
});

describe('touching a figure up', () => {
  /** A stroke over the page, in its pixels on the screen: 300 by 400 for a page of 600 by 800 points. */
  const stroke = (panel: MountedPanel, from: readonly [number, number], to: readonly [number, number]): void => panel.drag(panel.host.querySelector('.asi-cut-touch'), from, to);

  it('adds and erases by strokes kept in page points, with one bar over the pages in place of the hint', async () => {
    const { panel, one, crop } = await drawn(NONE);
    panel.click(named(one(), t('cut.touchUp')));
    const bar = panel.host.querySelector('.asi-cut-bar');
    const hint = [...panel.host.querySelectorAll('.asi-book-status')].some((each) => each.textContent === t('book.tokenHint'));
    stroke(panel, [40, 40], [60, 40]);
    panel.click(named(bar ?? document, t('cut.erase')));
    stroke(panel, [50, 60], [50, 80]);
    expect([bar?.getAttribute('role'), hint, crop()]).toEqual(['toolbar', false, { marks: [
      { keep: true, radius: 36, points: [80, 80, 120, 80] },
      { keep: false, radius: 36, points: [100, 120, 100, 160] },
    ] }]);
  });

  it('answers to its keys: brackets size the brush, Alt held swaps it, Ctrl+Z takes back, Enter and Escape are Done', async () => {
    const { panel, one, crop } = await drawn(NONE);
    panel.click(named(one(), t('cut.touchUp')));
    const layer = panel.host.querySelector('.asi-cut-touch');
    if (!layer) throw new Error('no layer');
    const chosen = (): string | null | undefined => panel.host.querySelector('.asi-cut-bar [role="radio"][aria-checked="true"]')?.textContent;
    const size = (): number => Number(panel.host.querySelector('.asi-cut-bar [role="slider"]')?.getAttribute('aria-valuenow'));
    const before = size();
    press(layer, ']');
    const larger = size() - before;
    press(layer, 'Alt');
    const held = chosen();
    act(() => void layer.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true })));
    stroke(panel, [40, 40], [60, 40]);
    const drawnOnce = crop();
    press(layer, 'z', { ctrlKey: true });
    const back = crop();
    press(layer, 'Enter');
    expect([larger > 0, held, chosen(), drawnOnce !== undefined, back, panel.host.querySelector('.asi-cut-bar')]).toEqual([true, t('cut.erase'), undefined, true, {}, null]);
    panel.click(named(one(), t('cut.touchUp')));
    expect(panel.key(panel.host.querySelector('.asi-cut-touch'), 'Escape')).toBe(true);
    // The tool stays on: Escape was Done.
    expect([panel.host.querySelector('.asi-cut-bar'), panel.host.querySelector('.asi-token-cell') !== null]).toEqual([null, true]);
  });

  it('greys Undo and Start over out in their places while there is no stroke, and takes Start over back', async () => {
    const { panel, one, crop } = await drawn(NONE);
    panel.click(named(one(), t('cut.touchUp')));
    const bar = panel.host.querySelector('.asi-cut-bar');
    if (!bar) throw new Error('no bar');
    const off = (): (string | null)[] => [t('cut.undo'), t('cut.startOver')].map((name) => named(bar, name)?.getAttribute('aria-disabled') ?? null);
    const first = off();
    stroke(panel, [40, 40], [60, 40]);
    const marked = [off(), JSON.stringify(crop())];
    panel.click(named(bar, t('cut.startOver')));
    const over = [off(), crop()];
    panel.click(named(bar, t('cut.undo')));
    expect([first, marked[0], over, JSON.stringify(crop()) === marked[1]]).toEqual([['true', 'true'], [null, null], [[null, 'true'], {}], true]);
  });

  it('has the picture of its own row drawn again with each stroke, and of no other', async () => {
    const { panel, row, one } = await drawn(NONE);
    panel.drag(panel.host.querySelector('.asi-token-layer'), [160, 160], [240, 240]);
    await panel.settle();
    panel.click(named(one(), t('cut.touchUp')));
    const wanted = vi.spyOn(TokenPictures.prototype, 'want');
    stroke(panel, [40, 40], [60, 40]);
    await panel.settle();
    expect([...new Set(wanted.mock.calls.map(([token]) => token.id))]).toEqual([row().dataset.token]);
  });

  it('ends with its token, and as its page is turned away', async () => {
    const { panel, row, one, edit } = await drawn(NONE);
    panel.click(named(one(), t('cut.touchUp')));
    panel.click(named(panel.host, t('book.next')));
    await panel.settle();
    const turned = panel.host.querySelector('.asi-cut-bar');
    panel.click(named(one(), t('cut.touchUp')));
    await panel.settle();
    const back = panel.host.querySelector('.asi-cut-bar') !== null;
    edit({ type: 'removeToken', id: row().dataset.token ?? '' });
    await panel.settle();
    expect([turned, back, panel.host.querySelector('.asi-cut-bar')]).toEqual([null, true, null]);
  });
});
