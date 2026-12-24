// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService } from '../../../src/app/services/AssetService';
import { SettingsService } from '../../../src/app/services/SettingsService';
import { saveTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { useTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/useTokenPreviews';
import { TokenPreviewCard } from '../../../src/app/packages/components/asset-manager/token-creator/TokenPreviewCard';
import type { TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { AtlasUIContext } from '../../../src/app/react/root/AtlasUIContext';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// The image workers a test has not: the whole art comes back as a tall 100 × 200 picture, a crop as the converted one.
const whole = vi.hoisted(() => ({ convert: vi.fn(async () => ({ bytes: new Uint8Array([7, 7]).buffer, width: 100, height: 200 })) }));
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: whole.convert }));
const images = vi.hoisted(() => {
  const converted = { image: { arrayBuffer: async () => new Uint8Array([1, 2]).buffer } as Blob, thumbnail: null, preview: null, sourcePreview: new Blob(['card']) };
  return { converted, crop: vi.fn(async () => converted), forPreview: vi.fn(async () => converted) };
});
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../src/app/packages/components/asset-manager/token-creator/tokenImages')>(),
  cropTokenImage: images.crop,
  convertForPreview: images.forPreview,
}));

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  images.crop.mockClear();
  images.forPreview.mockClear();
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  URL.createObjectURL = vi.fn(() => 'blob:card');
  URL.revokeObjectURL = vi.fn();
});
afterEach(cleanup);

/** A vault whose default ring is `defaultRing`, as Appearance sets it. */
function vault(defaultRing: string | null) {
  const { app, files } = createInMemoryApp();
  app.workspace.trigger = vi.fn();
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, new Uint8Array(data).join(',')); return new TFile(path); });
  new SettingsService(app).set('tokenRing', defaultRing);
  return { app, files, assetService: AssetService.getInstance(app) };
}

const tall = (): File => new File(['art'], 'tall.png', { type: 'image/png' });

/** A new card as the creator makes it from an upload, which follows the default ring. */
function card(changes: Partial<TokenPreview> = {}): TokenPreview {
  return { id: 'imp', name: 'Imp', tags: [], showRing: true, file: tall(), previewUrl: 'blob:card', imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: true, isOptimizing: false, ...changes };
}

describe('the default ring is "No ring"', () => {
  it('saves a new token with its whole art, uncropped and without a ring', async () => {
    const { assetService, app } = vault(null);
    const waitForOptimized = vi.fn(async (_id: string, kind: string) => (kind === 'whole' ? images.converted : undefined));
    expect(await saveTokenPreviews({ app, assetService, mode: 'token', previews: [card()], collection: 'Default', tags: [], waitForOptimized })).toBe(1);
    const [token] = await assetService.getTokenAssets();
    expect(images.crop).not.toHaveBeenCalled();
    expect(waitForOptimized).toHaveBeenCalledWith('imp', 'whole');
    expect(token!.showRing).toBe(false);
    // Zoom 1 fits the tall picture's longer side to the square, as the unframed card shows it
    expect(token!.look!.art!.scale).toBeCloseTo(1, 3);
  });

  it('frames a card only once a ring is chosen on it, and converts an upload whole for it', () => {
    const { app } = vault(null);
    const { result } = renderHook(() => useTokenPreviews('token', false, app));
    act(() => result.current.addFiles([tall()]));
    const added = result.current.previews[0]!;
    expect(result.current.framed(added)).toBe(false);
    expect(images.forPreview).toHaveBeenCalledWith(expect.any(File), 'token', false, expect.anything());
    act(() => result.current.changeSelectedLooks({ ring: 'atlas:iron' }));
    expect(result.current.framed(result.current.previews[0]!)).toBe(true);
  });

  it('shows a new card without the ring\'s frame', () => {
    const { app } = vault(null);
    const { container } = render(
      <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
        <TokenPreviewCard preview={card()} mode="token" onChange={vi.fn()} onToggleSelected={vi.fn()} onRemove={vi.fn()} />
      </AtlasUIContext.Provider>,
    );
    expect(container.querySelector('.atlas-token-card--unframed')).not.toBeNull();
  });
});

describe('the default ring is a ring', () => {
  it('crops a new token as before and saves it with the switch on', async () => {
    const { assetService, app } = vault('atlas:oak');
    expect(await saveTokenPreviews({ app, assetService, mode: 'token', previews: [card()], collection: 'Default', tags: [], waitForOptimized: async () => undefined })).toBe(1);
    const [token] = await assetService.getTokenAssets();
    expect(images.crop).toHaveBeenCalled();
    expect(token!.showRing).toBe(true);
  });
});
