// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from '../tokens/tokenBookRig';
import { mountPanel } from '../tokens/tokensPanel';

/** The wheel over a book's pages in its panel: a swipe turns the spread once, and Ctrl with the wheel turns nothing. */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the wheel over the pages', () => {
  it('turns the spread once for a swipe of many events, and not with Ctrl held, which zooms', async () => {
    const vault = memoryApp();
    const rig = await openBook({ library: tokenLibrary(), app: vault.app });
    const panel = mountPanel({ job: rig.job, vault });
    await panel.settle();
    const spread = panel.host.querySelector('.asi-book-spread');
    const page = (): number => rig.job.reader.store.getState().page;
    const before = page();
    const swipe = (init: WheelEventInit): void => act(() => {
      for (let pixels = 30; pixels > 1; pixels *= 0.8) spread?.dispatchEvent(new WheelEvent('wheel', { deltaY: pixels, bubbles: true, cancelable: true, ...init }));
    });
    swipe({ ctrlKey: true });
    await panel.settle();
    const zoomed = page();
    swipe({});
    await panel.settle();
    // From the cover alone, one spread on: pages 2 and 3.
    expect([before, zoomed, page()]).toEqual([0, 0, 1]);
  });
});
