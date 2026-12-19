import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { commands, page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { screenStage, type ScreenStage } from '../support/screenStage';

/**
 * Renders a book's view stops as it moves on, with the plugin's PDF worker and MuPDF: each one stopped before it began,
 * while it runs and once it is done ends quietly, with no rejection left that nobody handles.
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

const wait = (ms: number): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

describe('a render a view stops', () => {
  it('leaves no unhandled rejection, stopped before it began, mid-flight or after', async () => {
    stage = await screenStage();
    const { host } = stage.pane(900, 640);
    act(() => void stage?.screens.show(stage.sha256, host));
    for (let tries = 0; tries < 200 && !stage.job(); tries++) await wait(25);
    const job = stage.job();
    if (!job) throw new Error('the book did not open');
    await wait(500);
    const unhandled: unknown[] = [];
    const heard = (event: PromiseRejectionEvent): void => {
      unhandled.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener('unhandledrejection', heard);
    try {
      const stopped: Promise<string>[] = [];
      // Scales no view drew yet, so each is a render of its own: the cover's, which the opening flight asks for, and another page's.
      for (const [at, scale, after] of [[0, 0.37, 0], [0, 0.61, 1], [0, 0.83, 30], [2, 0.45, 1]] as const) {
        const controller = new AbortController();
        stopped.push(job.document.pageImage(at, null, scale, controller.signal).then(() => 'drawn', () => 'stopped'));
        if (after === 0) controller.abort();
        else window.setTimeout(() => controller.abort(), after);
      }
      const outcomes = await Promise.all(stopped);
      await wait(300);
      expect([outcomes.includes('stopped'), unhandled.map(String)]).toEqual([true, []]);
    } finally {
      window.removeEventListener('unhandledrejection', heard);
    }
  });
});
