import React from 'react';
import type { App } from 'obsidian';
import { getDomHost } from '../host/dom';
import { TokenCreator } from '../packages/components/asset-manager/TokenCreator';
import type { EditTokenInput } from '../packages/components/asset-manager/token-creator/types';
import { formatServiceAsset } from '../packages/components/asset-manager/utils/assetFormatters';
import { editTokenInput } from '../packages/components/asset-manager/utils/editTokenInput';
import { AtlasUIContext } from '../react/root/AtlasUIContext';
import { AssetService } from '../services/AssetService';
import { showHostedDialog } from '../statblocks/editor/hostedDialog';
import { isStringArray } from '../utils/guards';
import { apiError } from './apiError';
import { stillRunning, type Running } from './apiRunning';
import type { EditedTokens } from './apiTypes';

/** The apps an editor of a call is open over, or about to be: a second one would edit the same tokens beside it. */
const editing = new WeakSet<App>();

const NOT_SAVED: EditedTokens = Object.freeze({ saved: false });

interface TokenEditorProps {
  app: App;
  tokens: readonly EditTokenInput[];
  collection: string;
  onStored: () => void;
  onClose: () => void;
}

function TokenEditor({ app, tokens, collection, onStored, onClose }: TokenEditorProps): React.JSX.Element {
  return (
    <AtlasUIContext.Provider value={{ app, view: null, pixiApp: null, renderer: null }}>
      <TokenCreator isOpen editTokens={tokens} selectedCollection={collection} onStored={onStored} onClose={onClose} />
    </AtlasUIContext.Provider>
  );
}

/** The library tokens `ids` names, each once, as the asset manager hands them to its editor. */
async function tokensToEdit(app: App, ids: readonly string[]): Promise<{ tokens: readonly EditTokenInput[]; collection: string } | null> {
  const byId = new Map((await AssetService.getInstance(app).getTokenAssets()).map((token) => [token.id, token]));
  const found = [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
  if (!found[0]) return null;
  const tokens = found.flatMap((token) => {
    const shown = formatServiceAsset(token, null, app);
    return shown.type === 'tokens' ? [editTokenInput(app, shown)] : [];
  });
  return { tokens, collection: found[0].collection };
}

/** `assetManager.editTokens`: the asset manager's token editor on its own, in the window Atlas's views live in. */
export async function editTokens(app: App, running: Running, ids: unknown): Promise<EditedTokens> {
  if (!isStringArray(ids)) throw apiError('assetManager.editTokens', 'ids is no list of token ids.');
  if (editing.has(app)) return NOT_SAVED;
  editing.add(app);
  try {
    const found = await stillRunning(running, tokensToEdit(app, ids));
    if (!found) return NOT_SAVED;
    return await new Promise<EditedTokens>((resolve) => {
      let saved = false;
      const stored = (): void => { saved = true; };
      // As the editor closes, not only once its host goes: a window out of view never plays its exit motion to the end.
      const gone = (): void => resolve(Object.freeze({ saved }));
      showHostedDialog(getDomHost().mainDocument(), 'atlas-vtt-plugin', (close) => (
        <TokenEditor key="edit-tokens" app={app} {...found} onStored={stored} onClose={() => { gone(); close(); }} />
      ), gone);
    });
  } finally {
    editing.delete(app);
  }
}
