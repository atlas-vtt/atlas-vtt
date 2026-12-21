import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { NewMap } from '../../src/atlas/atlasMaps';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * Browser verification of two-page spread map selection and seamless edge-to-edge stitching in Chromium:
 * dragging across the spine draws one continuous box spanning both pages, renders both halves cleanly at one scale
 * (without CSS spine shadows), and stitches them into a single coherent WebP image.
 */

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function element<E extends Element = HTMLElement>(root: ParentNode, selector: string): E {
  const found = root.querySelector<E>(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
}

describe('create map two-page spread spanning and stitching', () => {
  it('drags one continuous box across the spine and stitches left and right pages with zero seam gap', async () => {
    const created: NewMap[] = [];
    book = await openToolBook({
      mode: 'floating',
      width: 1100,
      height: 700,
      page: 3,
      libraryMaps: {
        create: async (map) => {
          created.push(map);
          return { id: 'm1', mapFilePath: 'atlas-vtt/assets/spread.webp' };
        },
      },
    });
    await settle();

    // Activate Create Map tool
    const mapButton = element<HTMLButtonElement>(book.host, `.asi-reader-tools [aria-label="${t('reader.tool.maps')}"]`);
    act(() => mapButton.click());
    await settle(100);

    // Drag across the spine from the left page (page 3) onto the right page (page 4)
    const layer = element(book.host, '.asi-reader-tool--spread .asi-map-layer');
    const [leftX0, leftY0, leftX1, leftY1] = box(element(book.host, '.asi-reader-page[data-reader-page="3"]'));
    const [rightX0, , rightX1] = box(element(book.host, '.asi-reader-page[data-reader-page="4"]'));
    const startX = leftX0 + (leftX1 - leftX0) * 0.5;
    const startY = leftY0 + (leftY1 - leftY0) * 0.25;
    const endX = rightX0 + (rightX1 - rightX0) * 0.5;
    const endY = leftY0 + (leftY1 - leftY0) * 0.75;

    act(() => {
      layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: startX, clientY: startY }));
      layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: endX, clientY: endY }));
      layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: endX, clientY: endY }));
    });
    await settle(150);

    // Selection frame spans across both pages past the spine
    const [frameLeft, , frameRight] = box(element(book.host, '.asi-map-area'));
    expect(frameLeft).toBeLessThan(leftX1);
    expect(frameRight).toBeGreaterThan(rightX0);

    // Confirmation popover shows live preview, spread default name, and submits cleanly
    const previewCanvas = element<HTMLCanvasElement>(book.host, '.asi-map-confirm__canvas');
    expect(previewCanvas.width).toBeGreaterThan(0);
    expect(previewCanvas.height).toBeGreaterThan(0);
    expect(previewCanvas.width).toBeGreaterThan(previewCanvas.height);

    const input = element<HTMLInputElement>(book.host, '.asi-map-confirm__name');
    expect(input.value).toBe(t('reader.map.nameSpread', { book: 'Book', left: 4, right: 5 }));

    const previewCalls = book.regions.length;
    expect(previewCalls).toBe(2);

    const submit = element<HTMLButtonElement>(book.host, '.asi-map-confirm__submit');
    act(() => submit.click());
    await settle(300);

    expect(created).toHaveLength(1);
    const saveRegions = book.regions.slice(previewCalls);
    expect(saveRegions).toHaveLength(2);
    expect(saveRegions[0]?.page).toBe(3);
    expect(saveRegions[1]?.page).toBe(4);
    expect(saveRegions[0]?.scale).toBe(saveRegions[1]?.scale);

    // Decode the actual WebP bytes and verify stitched dimensions and seamless join (no dark spine shadow)
    const bitmap = await createImageBitmap(new Blob([created[0]!.image], { type: 'image/webp' }));
    const scale = saveRegions[0]!.scale;
    expect(Math.abs(bitmap.width - Math.round(PAGE.width * scale))).toBeLessThanOrEqual(4);
    expect(Math.abs(bitmap.height - Math.round(PAGE.height * 0.5 * scale))).toBeLessThanOrEqual(4);

    // Sample pixels right at the horizontal seam (middle x) — should be bright warm paper, never darkened by CSS spine gutter
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const seamX = Math.floor(bitmap.width / 2);
    const seamY = Math.floor(bitmap.height * 0.9);
    const [r, g, b, a] = ctx.getImageData(seamX, seamY, 1, 1).data;
    expect(a).toBe(255);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeGreaterThan(190);
    expect(b).toBeGreaterThan(170);
    bitmap.close();
  });

  it('rotates the map preview and exported WebP 90 degrees when using the rotate controls', async () => {
    const created: NewMap[] = [];
    book = await openToolBook({
      mode: 'floating',
      width: 1100,
      height: 700,
      page: 3,
      libraryMaps: {
        create: async (map) => {
          created.push(map);
          return { id: 'm-rot', mapFilePath: 'atlas-vtt/assets/rotated.webp' };
        },
      },
    });
    await settle();

    const mapButton = element<HTMLButtonElement>(book.host, `.asi-reader-tools [aria-label="${t('reader.tool.maps')}"]`);
    act(() => mapButton.click());
    await settle(100);

    // Drag a wide landscape box across the spread so 90° rotation visibly swaps width and height
    const layer = element(book.host, '.asi-reader-tool--spread .asi-map-layer');
    const [leftX0, leftY0, leftX1, leftY1] = box(element(book.host, '.asi-reader-page[data-reader-page="3"]'));
    const [rightX0, , rightX1] = box(element(book.host, '.asi-reader-page[data-reader-page="4"]'));
    const startX = leftX0 + (leftX1 - leftX0) * 0.4;
    const startY = leftY0 + (leftY1 - leftY0) * 0.3;
    const endX = rightX0 + (rightX1 - rightX0) * 0.6;
    const endY = leftY0 + (leftY1 - leftY0) * 0.7;

    act(() => {
      layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: startX, clientY: startY }));
      layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: endX, clientY: endY }));
      layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: endX, clientY: endY }));
    });
    await settle(200);

    const previewCanvas = element<HTMLCanvasElement>(book.host, '.asi-map-confirm__canvas');
    const origW = previewCanvas.width;
    const origH = previewCanvas.height;
    expect(origW).toBeGreaterThan(origH);

    const rotateRight = element<HTMLButtonElement>(book.host, `.asi-map-confirm [aria-label="${t('reader.map.rotateRight')}"]`);
    act(() => rotateRight.click());
    await settle(80);

    // Preview canvas swaps dimensions immediately on 90° rotation
    expect(previewCanvas.width).toBe(origH);
    expect(previewCanvas.height).toBe(origW);

    const submit = element<HTMLButtonElement>(book.host, '.asi-map-confirm__submit');
    act(() => submit.click());
    await settle(300);

    expect(created).toHaveLength(1);
    const bitmap = await createImageBitmap(new Blob([created[0]!.image], { type: 'image/webp' }));
    // Exported WebP is now portrait (height > width) matching the 90° rotation
    expect(bitmap.height).toBeGreaterThan(bitmap.width);
    expect(Math.abs(bitmap.width / bitmap.height - origH / origW)).toBeLessThan(0.03);
    bitmap.close();
  });

  it('drags one continuous handout box across the spine and stitches left and right pages with zero seam gap', async () => {
    book = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3 });
    await settle();

    const showButton = element<HTMLButtonElement>(book.host, `.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`);
    act(() => showButton.click());
    await settle(100);

    const layer = element(book.host, '.asi-reader-tool--spread .asi-show-layer');
    const [leftX0, leftY0, leftX1, leftY1] = box(element(book.host, '.asi-reader-page[data-reader-page="3"]'));
    const [rightX0, , rightX1] = box(element(book.host, '.asi-reader-page[data-reader-page="4"]'));
    const startX = leftX0 + (leftX1 - leftX0) * 0.5;
    const startY = leftY0 + (leftY1 - leftY0) * 0.25;
    const endX = rightX0 + (rightX1 - rightX0) * 0.5;
    const endY = leftY0 + (leftY1 - leftY0) * 0.75;

    act(() => {
      layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: startX, clientY: startY }));
      layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: endX, clientY: endY }));
      layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: endX, clientY: endY }));
    });
    await settle(150);

    const [frameLeft, , frameRight] = box(element(book.host, '.asi-show-area'));
    expect(frameLeft).toBeLessThan(leftX1);
    expect(frameRight).toBeGreaterThan(rightX0);

    const confirmBtn = element<HTMLButtonElement>(book.host, '.asi-show-area__show');
    act(() => confirmBtn.click());
    await settle(300);

    expect(book.shown).toHaveLength(1);
    expect(book.shown[0]?.name).toBe(t('reader.show.nameSpread', { book: 'Book', left: 4, right: 5 }));
    expect(book.regions).toHaveLength(2);
    expect(book.regions[0]?.page).toBe(3);
    expect(book.regions[1]?.page).toBe(4);
    expect(book.regions[0]?.scale).toBe(book.regions[1]?.scale);

    const bitmap = await createImageBitmap(new Blob([book.shown[0]!.image], { type: 'image/webp' }));
    const scale = book.regions[0]!.scale;
    expect(Math.abs(bitmap.width - Math.round(PAGE.width * scale))).toBeLessThanOrEqual(4);
    expect(Math.abs(bitmap.height - Math.round(PAGE.height * 0.5 * scale))).toBeLessThanOrEqual(4);
    bitmap.close();
  });
});
