import React from 'react';
import type { App } from 'obsidian';
import { getDomHost } from '../host/dom';
import { TokenCreator } from '../packages/components/asset-manager/TokenCreator';
import { AtlasUIContext } from '../react/root/AtlasUIContext';
import { showHostedDialog } from '../statblocks/editor/hostedDialog';

/** The apps a creator of a call is open over, or about to be: a second one would lie over the first. */
const open = new WeakSet<App>();

type CreatorProps = Omit<React.ComponentProps<typeof TokenCreator>, 'isOpen' | 'onClose' | 'mode'>;

/**
 * Opens the asset manager's token creator on its own, in the window Atlas's views live in, with what `prepare` gives
 * it, and resolves once it has closed; false where it opened none: `prepare` gave nothing, or one is open already.
 */
export async function hostTokenCreator(app: App, prepare: () => Promise<CreatorProps | null>): Promise<boolean> {
  if (open.has(app)) return false;
  open.add(app);
  try {
    const props = await prepare();
    if (!props) return false;
    await new Promise<void>((resolve) => {
      // As the creator closes, not only once its host goes: a window out of view never plays its exit motion to the end.
      showHostedDialog(getDomHost().mainDocument(), 'atlas-vtt-plugin', (close) => (
        <AtlasUIContext.Provider key="token-creator" value={{ app, view: null, pixiApp: null, renderer: null }}>
          <TokenCreator {...props} isOpen onClose={() => { resolve(); close(); }} />
        </AtlasUIContext.Provider>
      ), resolve);
    });
    return true;
  } finally {
    open.delete(app);
  }
}
