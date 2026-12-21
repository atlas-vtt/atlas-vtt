// @vitest-environment jsdom
import { Notice } from '../mocks/obsidian';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasMaps, CreatedMap, NewMap } from '../../src/atlas/atlasMaps';
import { t } from '../../src/i18n';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from '../tokens/tokenBookRig';
import { mountPanel, type MountedPanel } from '../tokens/tokensPanel';

const WEBP = [0x52, 0x49, 0x46, 0x46];

beforeEach(() => {
  Notice.shown = [];
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {}
    getContext(): unknown {
      return { drawImage: () => undefined, putImageData: () => undefined };
    }
    convertToBlob(): Promise<Pick<Blob, 'arrayBuffer'>> {
      return Promise.resolve({ arrayBuffer: () => Promise.resolve(new Uint8Array(WEBP).buffer) });
    }
  });
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mapsApi(answer?: (map: NewMap) => Promise<CreatedMap>): AtlasMaps & { readonly created: NewMap[] } {
  const created: NewMap[] = [];
  return {
    created,
    create: async (map) => {
      created.push(map);
      if (answer) return answer(map);
      const id = `m${created.length}`;
      return {
        id,
        mapFilePath: `atlas-vtt/assets/${map.name}.webp`,
        ...(map.createScene && { sceneId: `s${created.length}`, scenePath: `atlas-vtt/collections/${map.collectionId}/scenes/${map.name}.atlasmap` }),
      };
    },
  };
}

async function opened(
  libraryMaps: AtlasMaps | null,
  collections: readonly { id: string; name: string }[] = [{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Campaign' }],
  bookCollectionId: string | null = null,
): Promise<{ panel: MountedPanel; job: Awaited<ReturnType<typeof openBook>>['job'] }> {
  const vault = memoryApp();
  const rig = await openBook({ library: tokenLibrary(collections), app: vault.app, libraryMaps });
  const panel = mountPanel({ job: rig.job, vault }, bookCollectionId ? { collectionId: () => bookCollectionId } : {});
  await panel.settle();
  return { panel, job: rig.job };
}

const mapToolBtn = (panel: MountedPanel): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.maps')}"]`);
const mapLayer = (panel: MountedPanel): Element | null => panel.host.querySelector('.asi-map-layer');
const confirmForm = (panel: MountedPanel): HTMLFormElement | null => panel.host.querySelector<HTMLFormElement>('.asi-map-confirm');
const nameInput = (panel: MountedPanel): HTMLInputElement | null => panel.host.querySelector<HTMLInputElement>('.asi-map-confirm__name');
const addBtn = (panel: MountedPanel): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>('.asi-map-confirm__submit');
const sceneBtn = (panel: MountedPanel): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>('.asi-map-confirm__scene');
const named = (panel: MountedPanel, label: string): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

describe('the create map tool', () => {
  it('is offered only when Atlas exposes libraryMaps', async () => {
    const without = await opened(null);
    expect(mapToolBtn(without.panel)).toBeNull();
    without.panel.unmount();

    const withMaps = await opened(mapsApi());
    expect(mapToolBtn(withMaps.panel)?.getAttribute('aria-pressed')).toBe('false');
  });

  it('draws a box, defaults name and book collection, submits on Enter, and stays active for the next map', async () => {
    const api = mapsApi();
    const { panel } = await opened(api, [{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Campaign' }], 'c2');
    panel.click(mapToolBtn(panel));
    // Drag shorter than 8px draws nothing
    panel.drag(mapLayer(panel), [20, 20], [25, 200]);
    expect(confirmForm(panel)).toBeNull();

    panel.drag(mapLayer(panel), [20, 20], [200, 300]);
    await panel.settle();

    expect(confirmForm(panel)).not.toBeNull();
    expect(nameInput(panel)?.value).toBe(t('reader.map.name', { book: 'Deep Dwellers', page: 1 }));

    // Edit name and submit via form
    panel.type(nameInput(panel), 'Sunken Temple');
    act(() => {
      confirmForm(panel)?.requestSubmit();
    });
    await panel.settle();

    expect(api.created).toHaveLength(1);
    expect(api.created[0]).toMatchObject({ collectionId: 'c2', name: 'Sunken Temple' });
    expect(api.created[0]?.createScene).toBeUndefined();
    expect([...new Uint8Array(api.created[0]!.image)]).toEqual(WEBP);
    expect(confirmForm(panel)).toBeNull();
    expect(mapLayer(panel)).not.toBeNull();
    expect(Notice.shown.at(-1)).toContain('Sunken Temple');
  });

  it('creates a map and scene when clicking Add & create scene', async () => {
    const api = mapsApi();
    const { panel } = await opened(api);
    panel.click(mapToolBtn(panel));
    panel.drag(mapLayer(panel), [20, 20], [200, 300]);
    await panel.settle();

    panel.click(sceneBtn(panel));
    await panel.settle();

    expect(api.created).toHaveLength(1);
    expect(api.created[0]).toMatchObject({ collectionId: 'c1', createScene: true });
    expect(Notice.shown.at(-1)).toContain(t('reader.map.addedWithScene', { name: t('reader.map.name', { book: 'Deep Dwellers', page: 1 }) }));
  });

  it('supports clicking an embedded PDF image and passes draws to regionImage', async () => {
    const api = mapsApi();
    const { panel, job } = await opened(api);
    vi.spyOn(job.document, 'imageDraws').mockResolvedValue([
      { kind: 'mask', bbox: [0, 0, 10, 10], visible: null },
      { kind: 'image', bbox: [100, 100, 500, 600], visible: [100, 100, 500, 600] },
    ]);
    const regionSpy = vi.spyOn(job.document, 'regionImage').mockResolvedValue({
      width: 100,
      height: 100,
      bitmap: null,
      rgba: new Uint8ClampedArray(100 * 100 * 4),
    });

    panel.click(mapToolBtn(panel));
    await panel.settle();

    // Click inside the image (screen box is 300x400 for 600x800 page -> x=150, y=150 is page (300, 300))
    const layer = mapLayer(panel);
    act(() => {
      layer?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 150 }));
      layer?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 150, clientY: 150 }));
    });
    await panel.settle();

    expect(confirmForm(panel)).not.toBeNull();
    panel.click(addBtn(panel));
    await panel.settle();

    expect(regionSpy).toHaveBeenCalledWith(0, [100, 100, 500, 600], expect.any(Number), [1]);
    expect(api.created).toHaveLength(1);
  });

  it('drags across a two-page spread, defaults name to both pages, and renders both pages at one scale', async () => {
    const api = mapsApi();
    const { panel, job } = await opened(api);
    // Advance to spread [1, 2] (pages 2-3)
    panel.click(named(panel, t('book.next')));
    await panel.settle();
    panel.click(mapToolBtn(panel));
    await panel.settle();

    const regionSpy = vi.spyOn(job.document, 'regionImage').mockResolvedValue({
      width: 200,
      height: 300,
      bitmap: null,
      rgba: new Uint8ClampedArray(200 * 300 * 4),
    });

    // Spread layer in mountPanel has mocked getBoundingClientRect width=300 for 1200pt spread (0..150 = left, 150..300 = right)
    const layer = mapLayer(panel);
    expect(layer?.closest('.asi-reader-tool--spread')).not.toBeNull();
    panel.drag(layer, [75, 50], [225, 350]);
    await panel.settle();

    expect(nameInput(panel)?.value).toBe(t('reader.map.nameSpread', { book: 'Deep Dwellers', left: 2, right: 3 }));

    panel.click(addBtn(panel));
    await panel.settle();

    expect(regionSpy).toHaveBeenCalledTimes(2);
    expect(regionSpy.mock.calls[0]?.[0]).toBe(1);
    expect(regionSpy.mock.calls[1]?.[0]).toBe(2);
    expect(regionSpy.mock.calls[0]?.[2]).toBe(regionSpy.mock.calls[1]?.[2]);
    expect(api.created).toHaveLength(1);
  });

  it('cancels selection on Escape from input, clears on page turn, and keeps selection on failure', async () => {
    const api = mapsApi(() => Promise.reject(new Error('disk full')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { panel } = await opened(api);
    panel.click(mapToolBtn(panel));
    panel.drag(mapLayer(panel), [20, 20], [200, 300]);
    await panel.settle();

    // Failure keeps box open and shows error notice
    panel.click(addBtn(panel));
    await panel.settle();
    expect(confirmForm(panel)).not.toBeNull();
    expect(Notice.shown.at(-1)).toBe(t('reader.map.failed'));

    // Escape inside the name input drops the box cleanly
    act(() => {
      nameInput(panel)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await panel.settle();
    expect(confirmForm(panel)).toBeNull();
    expect(mapLayer(panel)).not.toBeNull();

    // Turning pages drops any open box
    panel.drag(mapLayer(panel), [20, 20], [200, 300]);
    await panel.settle();
    expect(confirmForm(panel)).not.toBeNull();
    panel.click(named(panel, t('book.next')));
    await panel.settle();
    expect(confirmForm(panel)).toBeNull();
  });
});
