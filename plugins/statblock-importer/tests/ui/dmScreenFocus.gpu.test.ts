import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { screenStage, type ScreenStage } from '../support/screenStage';

/**
 * The book in Atlas's DM screen keeps the keys after its search closes, with real keys in Chromium: a press on a page,
 * the search opened, a word typed and Escape pressed, then ArrowRight and Space each turn the book, the focus on its
 * pages in the box.
 */

let stage: ScreenStage | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  const wasm = Uint8Array.from(atob(await commands.readFile('node_modules/mupdf/dist/mupdf-wasm.wasm', 'base64')), (char) => char.charCodeAt(0));
  const compiled = await WebAssembly.compile(wasm);
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await stage?.dispose();
  stage = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

describe('the DM screen\'s book after its search', () => {
  it('turns on ArrowRight and Space once Escape closed the search, the focus on its pages in the box', async () => {
    stage = await screenStage();
    const { host } = stage.pane(1000, 700);
    act(() => void stage?.screens.show(stage.sha256, host));
    for (let tries = 0; tries < 200 && !host.querySelector('.asi-reader-page'); tries++) await settle(25);
    await settle(500);
    const job = stage.job();
    if (!job) throw new Error('the book did not open');
    await userEvent.click(host.querySelector('.asi-book-spread') ?? host);
    const search = host.querySelector<HTMLElement>(`[aria-label="${t('book.find.label', { key: 'Ctrl+F' })}"]`);
    if (!search) throw new Error('no search button');
    await userEvent.click(search);
    await settle();
    await userEvent.keyboard('gate');
    await userEvent.keyboard('{Escape}');
    await settle();
    const after = [host.querySelector('.asi-book-find[data-open]'), host.contains(document.activeElement), document.activeElement?.className];
    const pages: number[] = [job.reader.store.getState().page];
    for (const key of ['{ArrowRight}', ' ']) {
      await userEvent.keyboard(key);
      await settle();
      pages.push(job.reader.store.getState().page);
    }
    expect(after).toEqual([null, true, 'asi-book-spread']);
    expect(pages.slice(1).every((at, step) => at > (pages[step] ?? at))).toBe(true);
  });
});
