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

interface RecordedCanvas {
  width: number;
  height: number;
  rotatedRad: number[];
}

let exportedCanvases: RecordedCanvas[] = [];

beforeEach(() => {
  Notice.shown = [];
  exportedCanvases = [];
  vi.stubGlobal('OffscreenCanvas', class {
    readonly rotatedRad: number[] = [];
    constructor(public width: number, public height: number) {}
    getContext(): unknown {
      return {
        drawImage: () => undefined,
        putImageData: () => undefined,
        translate: () => undefined,
        rotate: (rad: number) => { this.rotatedRad.push(rad); },
      };
    }
    convertToBlob(): Promise<Pick<Blob, 'arrayBuffer'>> {
      exportedCanvases.push({ width: this.width, height: this.height, rotatedRad: [...this.rotatedRad] });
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

    panel.drag(mapLayer(panel), [170, 20], [280, 300]);
    await panel.settle();

    expect(confirmForm(panel)).not.toBeNull();
    const expectedTitle = t('reader.map.name', { book: 'Deep Dwellers', page: 1 });
    expect(nameInput(panel)?.value).toBe(expectedTitle);
    // Default map name is already populated on initial mount so the full text is selected on open.
    expect([nameInput(panel)?.selectionStart, nameInput(panel)?.selectionEnd]).toEqual([0, expectedTitle.length]);

    // Edit name and submit via form
    panel.type(nameInput(panel), 'Sunken Temple');
    act(() => {
      confirmForm(panel)?.requestSubmit();
    });
    await panel.settle();

    expect(api.created).toHaveLength(1);
    expect(api.created[0]).toMatchObject({ collectionId: 'c2', name: 'Sunken Temple', tags: ['Deep Dwellers'] });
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
    panel.drag(mapLayer(panel), [170, 20], [280, 300]);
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

    // Click inside the image on cover page 0 (right slot of 1200x800 spread in 300x400 box -> x=[175..275], y=[50..300])
    const layer = mapLayer(panel);
    act(() => {
      layer?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 225, clientY: 150 }));
      layer?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 225, clientY: 150 }));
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
    // Preview rendered both spread halves at one consistent preview scale before saving.
    expect(regionSpy).toHaveBeenCalledTimes(2);
    expect(regionSpy.mock.calls[0]?.[0]).toBe(1);
    expect(regionSpy.mock.calls[1]?.[0]).toBe(2);
    expect(regionSpy.mock.calls[0]?.[2]).toBe(regionSpy.mock.calls[1]?.[2]);

    regionSpy.mockClear();
    panel.click(addBtn(panel));
    await panel.settle();

    expect(regionSpy).toHaveBeenCalledTimes(2);
    expect(regionSpy.mock.calls[0]?.[0]).toBe(1);
    expect(regionSpy.mock.calls[1]?.[0]).toBe(2);
    expect(regionSpy.mock.calls[0]?.[2]).toBe(regionSpy.mock.calls[1]?.[2]);
    expect(api.created).toHaveLength(1);
  });

  it('shows a live preview with 90-degree rotation controls and rotates the exported map', async () => {
    const api = mapsApi();
    const { panel, job } = await opened(api);
    vi.spyOn(job.document, 'regionImage').mockResolvedValue({
      width: 300,
      height: 120,
      bitmap: null,
      rgba: new Uint8ClampedArray(300 * 120 * 4),
    });

    panel.click(mapToolBtn(panel));
    panel.drag(mapLayer(panel), [170, 20], [280, 300]);
    await panel.settle();

    const preview = panel.host.querySelector<HTMLElement>('.asi-map-confirm__preview');
    const angle = panel.host.querySelector<HTMLElement>('.asi-map-confirm__angle');
    expect(preview?.getAttribute('data-rotation')).toBe('0');
    expect(preview?.querySelector('canvas')).not.toBeNull();
    expect(angle?.textContent).toBe('0°');

    // Rotate left 90° -> 270°, then right twice -> 0° -> 90°
    panel.click(named(panel, t('reader.map.rotateLeft')));
    expect(preview?.getAttribute('data-rotation')).toBe('270');
    expect(angle?.textContent).toBe('270°');

    panel.click(named(panel, t('reader.map.rotateRight')));
    expect(angle?.textContent).toBe('0°');
    panel.click(named(panel, t('reader.map.rotateRight')));
    expect(preview?.getAttribute('data-rotation')).toBe('90');
    expect(angle?.textContent).toBe('90°');

    panel.click(addBtn(panel));
    await panel.settle();

    // 300×120 source rotated 90° swaps output dimensions to 120×300
    expect(exportedCanvases).toHaveLength(1);
    expect(exportedCanvases[0]?.width).toBe(120);
    expect(exportedCanvases[0]?.height).toBe(300);
    expect(exportedCanvases[0]?.rotatedRad).toEqual([Math.PI / 2]);

    // Next selection starts fresh at 0°
    panel.drag(mapLayer(panel), [170, 20], [280, 300]);
    await panel.settle();
    expect(panel.host.querySelector('.asi-map-confirm__preview')?.getAttribute('data-rotation')).toBe('0');
  });

  it('cancels selection on Escape from input, clears on page turn, and keeps selection on failure', async () => {
    const api = mapsApi(() => Promise.reject(new Error('disk full')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { panel } = await opened(api);
    panel.click(mapToolBtn(panel));
    panel.drag(mapLayer(panel), [170, 20], [280, 300]);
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
    panel.drag(mapLayer(panel), [170, 20], [280, 300]);
    await panel.settle();
    expect(confirmForm(panel)).not.toBeNull();
    panel.click(named(panel, t('book.next')));
    await panel.settle();
    expect(confirmForm(panel)).toBeNull();
  });

  it('portals into the spread layer outside .asi-reader-page__clip on cropped single pages and discards empty-margin drags', async () => {
    const api = mapsApi();
    const { panel, job } = await opened(api);
    act(() => {
      job.reader.store.setState((record) => ({ ...record, crop: { mode: 'custom', x: 0.1, y: 0.1 } }));
    });
    await panel.settle();
    panel.click(mapToolBtn(panel));
    await panel.settle();

    // Dragging purely in the empty left slot of cover page 0 discards immediately without opening MapConfirm.
    panel.drag(mapLayer(panel), [20, 40], [120, 260]);
    await panel.settle();
    expect(confirmForm(panel)).toBeNull();

    // Dragging on the cropped page opens MapConfirm inside .asi-reader-tool--spread, outside .asi-reader-page__clip.
    panel.drag(mapLayer(panel), [170, 40], [270, 260]);
    await panel.settle();
    const form = confirmForm(panel);
    expect(form).not.toBeNull();
    expect(form?.closest('.asi-reader-tool--spread')).not.toBeNull();
    expect(form?.closest('.asi-reader-page__clip')).toBeNull();
  });

  it('closes only the open Collection Select dropdown on Escape without destroying the map selection', async () => {
    const api = mapsApi();
    const { panel } = await opened(api);
    panel.click(mapToolBtn(panel));
    panel.drag(mapLayer(panel), [170, 20], [280, 300]);
    await panel.settle();

    const trigger = panel.host.querySelector<HTMLButtonElement>('.asi-map-confirm [role="combobox"]');
    panel.click(trigger);
    await panel.settle();
    const option = panel.host.querySelector<HTMLButtonElement>('.asi-map-confirm [role="option"]');
    expect(option).not.toBeNull();

    // First Escape closes the dropdown and keeps MapConfirm open.
    const takenByBook = panel.key(option, 'Escape');
    await panel.settle();
    expect(takenByBook).toBe(false);
    expect(panel.host.querySelector('.asi-map-confirm [role="listbox"]')).toBeNull();
    expect(confirmForm(panel)).not.toBeNull();

    // Second Escape drops the map selection.
    panel.key(trigger, 'Escape');
    await panel.settle();
    expect(confirmForm(panel)).toBeNull();
  });

  it('does not leak an in-flight save box, spinner, or failed retry onto the next spread after turning pages', async () => {
    let failSave: (reason: Error) => void = () => undefined;
    const api = mapsApi(() => new Promise<CreatedMap>((_resolve, reject) => {
      failSave = reject;
    }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { panel } = await opened(api);
    panel.click(named(panel, t('book.next')));
    await panel.settle();
    panel.click(mapToolBtn(panel));
    await panel.settle();

    panel.drag(mapLayer(panel), [75, 50], [225, 350]);
    await panel.settle();
    panel.click(addBtn(panel));
    await panel.settle();
    expect(addBtn(panel)?.getAttribute('aria-busy')).toBe('true');

    // Turn to the next page while save is in flight: box and dimmer clear immediately.
    panel.click(named(panel, t('book.previous')));
    await panel.settle();
    expect(confirmForm(panel)).toBeNull();
    expect(panel.host.querySelector('.asi-book-dim')?.hasAttribute('data-active')).toBe(false);

    // Rejecting the stale save does not resurrect a confirm box on the new page.
    await act(async () => {
      failSave(new Error('disk full'));
      await Promise.resolve();
    });
    await panel.settle();
    expect(confirmForm(panel)).toBeNull();
  });
});
