// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CutAnswer } from '../../src/cutOut/work/cutProtocol';
import { t } from '../../src/i18n';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from '../tokens/tokenBookRig';
import { mountPanel } from '../tokens/tokensPanel';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const FIGURE = (): CutAnswer => ({
  kind: 'figure',
  figure: { width: 100, height: 100, bitmap: { width: 100, height: 100, close: () => undefined } as unknown as ImageBitmap, rgba: null },
  outline: 'M100 100L220 100L220 220L100 220Z',
});

describe('a press on a token\'s square', () => {
  it('that trembles is a click, which reads its creature otherwise, and moves nothing', async () => {
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    vi.stubGlobal('createImageBitmap', async () => ({ width: 100, height: 100, close: () => undefined }));
    const vault = memoryApp();
    const rig = await openBook({ library: tokenLibrary(), app: vault.app, assetManager: null, cutter: { ask: async () => FIGURE(), point: async () => ({ kind: 'nothing' }) } });
    const panel = mountPanel({ job: rig.job, vault });
    await panel.settle();
    panel.click(panel.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`));
    await panel.settle();

    const frameAt = vi.spyOn(rig.job.frames!, 'frameAt')
      .mockResolvedValueOnce([100, 100, 220, 220])
      .mockResolvedValue(null);

    // First click creates the token at [100, 100, 220, 220] (page 600x800 shown in 300x400 -> screen [80, 80] is page [160, 160])
    panel.drag(panel.host.querySelector('.asi-token-layer'), [80, 80], [80, 80]);
    await panel.settle();
    await panel.settle();
    expect(rig.job.tokens!.store.getState().draft?.tokens[0]?.crop.rect).toEqual([100, 100, 220, 220]);

    // Advance past DOUBLE_MS (500ms) so the second click is not treated as a double-click.
    const now = performance.now.bind(performance);
    vi.spyOn(performance, 'now').mockImplementation(() => now() + 1000);

    // User clicks again on the creature (now covered by .asi-book-token) with 1 CSS pixel of hand jitter.
    const tokenEl = panel.host.querySelector('.asi-book-token')!;
    panel.drag(tokenEl, [80, 80], [81, 80]);
    await act(async () => { await new Promise((done) => setTimeout(done, 80)); });

    expect(frameAt.mock.calls.map(([, , , opts]) => opts?.turn)).toEqual([undefined, 1]);
    // Its next reading is the same figure here: the square stands where it was.
    expect(rig.job.tokens!.store.getState().draft?.tokens[0]?.crop.rect).toEqual([100, 100, 220, 220]);

    await rig.sessions.dispose();
  });

  it('let go before the view was drawn with it leaves the square as it was, held by nobody', async () => {
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    const vault = memoryApp();
    const rig = await openBook({ library: tokenLibrary(), app: vault.app, assetManager: null, cutter: { ask: async () => FIGURE(), point: async () => ({ kind: 'nothing' }) } });
    const panel = mountPanel({ job: rig.job, vault });
    await panel.settle();
    panel.click(panel.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`));
    await panel.settle();
    panel.drag(panel.host.querySelector('.asi-token-layer'), [70, 70], [70, 110]);
    await panel.settle();

    const tokenEl = panel.host.querySelector<HTMLElement>('.asi-book-token')!;
    act(() => {
      tokenEl.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 70, clientY: 70 }));
      tokenEl.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 70, clientY: 70 }));
    });
    await panel.settle();

    expect(tokenEl.getAttribute('data-editing')).toBeNull();

    await rig.sessions.dispose();
  });
});
