import { useEffect } from 'react';
import type { App } from 'obsidian';

/** Asks every open asset manager to close (`assetManager.close`): the one over the window and those of map views. */
export const CLOSE_ASSET_MANAGERS_EVENT = 'atlas-vtt:close-asset-managers';

/** Closes the open manager when another plugin asks, before it shows something the manager would lie over. */
export function useClosesOnRequest(app: App, isOpen: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!isOpen) return undefined;
    const ref = app.workspace.on(CLOSE_ASSET_MANAGERS_EVENT, onClose);
    return () => app.workspace.offref(ref);
  }, [app, isOpen, onClose]);
}
