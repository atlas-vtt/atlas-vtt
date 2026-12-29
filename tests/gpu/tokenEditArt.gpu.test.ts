import '../setup/obsidianDom';
import { createElement } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { page } from 'vitest/browser';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import css from '../../styles/main.scss?inline';
import { AssetService } from '../../src/app/services/AssetService';
import { TokenCreator } from '../../src/app/packages/components/asset-manager/TokenCreator';
import { TokenPreviewCard } from '../../src/app/packages/components/asset-manager/token-creator/TokenPreviewCard';
import { saveTokenPreviews } from '../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { previewFromFile } from '../../src/app/packages/components/asset-manager/token-creator/previewItems';
import { resourceUrl } from '../../src/app/packages/components/asset-manager/utils/assetFormatters';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { createInMemoryApp } from '../mocks/inMemoryVault';

beforeAll(() => { document.head.appendChild(document.createElement('style')).textContent = css; });
afterEach(cleanup);

async function centreOfPortrait(): Promise<number[]> {
  const portrait = document.querySelector<HTMLElement>('.atlas-token-card__look')!;
  const shot = await page.elementLocator(portrait).screenshot({ save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${shot}`;
  await image.decode();
  const context = new OffscreenCanvas(100, 100).getContext('2d')!;
  context.drawImage(image, 0, 0, 100, 100);
  return [...context.getImageData(50, 50, 1, 1).data];
}

it.each([[true, true], [false, true], [true, false], [false, false]] as const)('keeps art and crop on Update (ring %s, whole art readable %s)', async (showRing, readable) => {
  await page.viewport(1280, 900);
  const { app } = createInMemoryApp();
  AssetService.resetInstance();
  const assetService = AssetService.getInstance(app);
  await assetService.initialize();
  // The chosen crop centres the red top of a tall image. Clamping it as a square moves the blue part into view.
  const canvas = new OffscreenCanvas(320, 800);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#2060ff';
  context.fillRect(0, 0, 320, 800);
  context.fillStyle = '#ff4030';
  context.fillRect(0, 0, 320, 180);
  const file = new File([await canvas.convertToBlob()], 'Óriás (red) hero.png', { type: 'image/png' });
  const preview = { ...previewFromFile(file), showRing, imageScale: 1, imagePosition: { x: 0, y: showRing ? 0.9 : 0.36 } };
  await saveTokenPreviews({ app, assetService, mode: 'token', collection: 'Default', tags: [], previews: [preview], waitForOptimized: async () => undefined });
  const [token] = await assetService.getTokenAssets();
  const art = structuredClone(token!.look!.art!);
  const crop = await app.vault.adapter.readBinary(token!.imagePath);
  const whole = await app.vault.adapter.readBinary(art.picture);
  const cropUrl = URL.createObjectURL(new Blob([crop]));
  const wholeUrl = URL.createObjectURL(new Blob([readable ? whole : new ArrayBuffer(0)]));
  try {
    vi.mocked(app.vault.getResourcePath).mockImplementation((f) => `${f.path === art.picture ? wholeUrl : cropUrl}#Hősök (test)`);
    const editToken = { ...token!, imageUrl: resourceUrl(app, token!.imagePath), wholeArtUrl: resourceUrl(app, art.picture) };
    const close = vi.fn();
    render(createElement(AtlasUIContext.Provider, { value: { app, view: null, pixiApp: null, renderer: null } },
      createElement(TooltipProvider, null, createElement('div', { className: 'atlas-vtt-plugin' },
        createElement(TokenCreator, { isOpen: true, mode: 'token', editTokens: [editToken], onClose: close })))));
    const zoom = showRing && !readable ? '80%' : '100%';
    await expect.poll(() => document.querySelector('.atlas-token-card__zoom-value')?.textContent).toBe(zoom);
    await expect.poll(centreOfPortrait).toSatisfy(([red, green, blue]: number[]) => red! > 240 && green! < 80 && blue! < 70);
    const update = document.querySelector<HTMLButtonElement>('.atlas-token-creator__actions button:last-child')!;
    act(() => update.click());
    await expect.poll(() => close.mock.calls.length).toBe(1);
    const [saved] = await assetService.getTokenAssets();
    expect(saved!.imagePath).toBe(token!.imagePath);
    expect(saved!.look?.art).toEqual(art);
    expect(await app.vault.adapter.readBinary(token!.imagePath)).toEqual(crop);
    expect(await app.vault.adapter.readBinary(art.picture)).toEqual(whole);
  } finally {
    URL.revokeObjectURL(cropUrl);
    URL.revokeObjectURL(wholeUrl);
  }
});

it('draws a card without the portrait renderer from a vault path with spaces and parentheses', () => {
  const previewUrl = 'app://local/C:/Old Vault (2)/hero.webp';
  const preview = { ...previewFromFile(new File([], 'hero.webp')), file: null, previewUrl, isOptimizing: false };
  render(createElement(TooltipProvider, null, createElement(TokenPreviewCard, {
    preview, mode: 'token', onChange: vi.fn(), onToggleSelected: vi.fn(), onRemove: vi.fn(),
  })));
  const art = document.querySelector<HTMLElement>('.atlas-token-card__image')!;
  expect(getComputedStyle(art).backgroundImage).toContain('Old%20Vault%20(2)/hero.webp');
});
