// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasMaps, NewMap } from '../../src/atlas/atlasMaps';
import { t } from '../../src/i18n';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from '../tokens/tokenBookRig';
import { mountPanel } from '../tokens/tokensPanel';

/** A map drawn across the first two pages of a book whose first page has the second beside it. */

beforeEach(() => {
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(public width: number, public height: number) {}
    getContext(): unknown {
      return { drawImage: () => undefined, putImageData: () => undefined, translate: () => undefined, rotate: () => undefined };
    }
    convertToBlob(): Promise<Pick<Blob, 'arrayBuffer'>> {
      return Promise.resolve({ arrayBuffer: () => Promise.resolve(new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer) });
    }
  });
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the create map tool on a book whose first page has the second beside it', () => {
  it('drags across the spine of the first spread and makes one map of pages 1 and 2', async () => {
    const created: NewMap[] = [];
    const libraryMaps: AtlasMaps = {
      create: async (map) => {
        created.push(map);
        return { id: 'm1', mapFilePath: `atlas-vtt/assets/${map.name}.webp` };
      },
    };
    const vault = memoryApp();
    const { job } = await openBook({ library: tokenLibrary(), app: vault.app, libraryMaps });
    job.reader.edit({ type: 'firstPagePaired', firstPagePaired: true });
    const panel = mountPanel({ job, vault });
    await panel.settle();
    panel.click(panel.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.maps')}"]`));
    await panel.settle();
    const regionSpy = vi.spyOn(job.document, 'regionImage').mockResolvedValue({ width: 200, height: 300, bitmap: null, rgba: new Uint8ClampedArray(200 * 300 * 4) });

    // The spread layer stands 300 pixels wide in this panel: its left page up to 150, its right page from there.
    const layer = panel.host.querySelector('.asi-reader-tool--spread .asi-map-layer');
    expect(layer).not.toBeNull();
    panel.drag(layer, [75, 50], [225, 350]);
    await panel.settle();

    expect(panel.host.querySelector<HTMLInputElement>('.asi-map-confirm__name')?.value).toBe(t('reader.map.nameSpread', { book: 'Deep Dwellers', left: 1, right: 2 }));
    regionSpy.mockClear();
    panel.click(panel.host.querySelector<HTMLButtonElement>('.asi-map-confirm__submit'));
    await panel.settle();
    expect(regionSpy.mock.calls.map((call) => call[0])).toEqual([0, 1]);
    expect(regionSpy.mock.calls[0]?.[2]).toBe(regionSpy.mock.calls[1]?.[2]);
    expect(created).toHaveLength(1);
  });
});
