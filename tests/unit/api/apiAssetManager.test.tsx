// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { useClosesOnRequest } from '../../../src/app/packages/components/asset-manager/hooks/useClosesOnRequest';

function apiWith(openAssetManager = vi.fn()): { api: ReturnType<typeof createAtlasApi>; app: App; openAssetManager: typeof openAssetManager } {
  const heard = new Set<{ name: string; callback: () => void }>();
  const workspace = {
    on: (name: string, callback: () => void) => { const ref = { name, callback }; heard.add(ref); return ref; },
    offref: (ref: { name: string; callback: () => void }) => { heard.delete(ref); },
    trigger: (name: string) => { for (const ref of [...heard]) if (ref.name === name) ref.callback(); },
  };
  const app = { workspace } as unknown as App;
  const api = createAtlasApi(app, () => app, '1.0.0', { openAssetManager, openStartPage: () => Promise.resolve(null) });
  return { api, app, openAssetManager };
}

describe('assetManager', () => {
  it('opens on the tab asked for, and where it was left for none or one it has not', () => {
    const { api, openAssetManager } = apiWith();
    api.assetManager.open('maps');
    api.assetManager.open('nowhere' as never);
    api.assetManager.open();
    expect(openAssetManager.mock.calls).toEqual([['maps', undefined], [undefined, undefined], [undefined, undefined]]);
  });

  it('hands on the assets and the search to show, as far as they read, and nothing for what is no such object', () => {
    const { api, openAssetManager } = apiWith();
    api.assetManager.open('tokens', { ids: ['warden', 'hag'], search: 'Hag' });
    api.assetManager.open('tokens', { ids: ['warden', 3], search: 7 } as never);
    api.assetManager.open('tokens', 'warden' as never);
    expect(openAssetManager.mock.calls).toEqual([['tokens', { ids: ['warden', 'hag'], search: 'Hag' }], ['tokens', {}], ['tokens', undefined]]);
  });

  it('closes every asset manager while it is open, and none once it closed', () => {
    const { api, app } = apiWith();
    const onClose = vi.fn();
    const shown = renderHook(({ isOpen }) => useClosesOnRequest(app, isOpen, onClose), { initialProps: { isOpen: true } });
    const other = vi.fn();
    renderHook(() => useClosesOnRequest(app, true, other));

    api.assetManager.close();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    shown.rerender({ isOpen: false });
    api.assetManager.close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
