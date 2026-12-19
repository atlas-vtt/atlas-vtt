import { afterEach, beforeAll, describe, it } from 'vitest';
import { commands, page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { screenStage, type ScreenStage } from '../support/screenStage';
import type { Theme } from '../support/toolBook';

/**
 * A book in a stand-in of Atlas's DM screen pane, narrow and wide, its side panel shut and open, and a highlight's
 * popover open, in a dark and a light theme (screenshots, for the eye: nothing here is asserted).
 */

let stage: ScreenStage | null = null;

beforeAll(async () => {
  await page.viewport(1000, 760);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const wasm = Uint8Array.from(atob(await commands.readFile('node_modules/mupdf/dist/mupdf-wasm.wasm', 'base64')), (char) => char.charCodeAt(0));
  const compiled = await WebAssembly.compile(wasm);
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
}, 120_000);

afterEach(async () => {
  await stage?.dispose();
  stage = null;
});

const settle = (ms = 600): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

describe('a book in Atlas\'s DM screen (screenshots)', () => {
  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    for (const [name, width] of [['narrow', 520], ['wide', 900]] as const) {
      it(`${name}, ${theme}`, async () => {
        stage = await screenStage();
        const { host } = stage.pane(width, 700, theme);
        let remove: () => void = () => undefined;
        act(() => {
          remove = stage!.screens.show(stage!.sha256, host);
        });
        await settle();
        const job = stage.job();
        // Left on the second page, with a highlight on it.
        act(() => remove());
        act(() => {
          job?.reader.edit({ type: 'view', page: 1 });
          job?.reader.edit({ type: 'highlight', highlight: { id: 'h1', page: 1, rects: [[320, 98, 520, 112], [320, 112, 520, 126]], text: 'ember stone', color: 'yellow', createdAt: 1 } });
        });
        act(() => {
          remove = stage!.screens.show(stage!.sha256, host);
        });
        await settle(900);
        await page.screenshot({ path: `__screenshots__/dm-${name}-${theme}.png` });
        const side = host.querySelector<HTMLButtonElement>(`[aria-label="${t('reader.side.show')}"], [aria-label="${t('reader.side.hide')}"]`);
        act(() => side?.click());
        await settle();
        await page.screenshot({ path: `__screenshots__/dm-${name}-${theme}-side.png` });
        act(() => side?.click());
        await settle(200);
        const sheet = host.querySelector('[data-reader-page="1"]');
        const box = sheet?.getBoundingClientRect();
        if (!sheet || !box) return;
        const at = { clientX: box.left + (420 / 612) * box.width, clientY: box.top + (105 / 792) * box.height };
        act(() => {
          sheet.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, ...at }));
          sheet.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, ...at }));
        });
        await settle();
        await page.screenshot({ path: `__screenshots__/dm-${name}-${theme}-popover.png` });
      });
    }
  }
});
