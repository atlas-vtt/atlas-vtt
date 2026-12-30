import type { App } from 'obsidian';
import type { EditTokenInput } from '../packages/components/asset-manager/token-creator/types';
import { formatServiceAsset } from '../packages/components/asset-manager/utils/assetFormatters';
import { editTokenInput } from '../packages/components/asset-manager/utils/editTokenInput';
import { AssetService } from '../services/AssetService';
import { isStringArray } from '../utils/guards';
import { apiError } from './apiError';
import { stillRunning, type Running } from './apiRunning';
import type { EditedTokens } from './apiTypes';
import { hostTokenCreator } from './hostedTokenCreator';

/** The library tokens `ids` names, each once, as the asset manager hands them to its editor. */
async function tokensToEdit(app: App, ids: readonly string[]): Promise<{ editTokens: readonly EditTokenInput[]; selectedCollection: string } | null> {
  const byId = new Map((await AssetService.getInstance(app).getTokenAssets()).map((token) => [token.id, token]));
  const found = [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
  if (!found[0]) return null;
  const editTokens = found.flatMap((token) => {
    const shown = formatServiceAsset(token, null, app);
    return shown.type === 'tokens' ? [editTokenInput(app, shown)] : [];
  });
  return { editTokens, selectedCollection: found[0].collection };
}

/** `assetManager.editTokens`: the asset manager's token editor on the tokens `ids` names. */
export async function editTokens(app: App, running: Running, ids: unknown): Promise<EditedTokens> {
  if (!isStringArray(ids)) throw apiError('assetManager.editTokens', 'ids is no list of token ids.');
  let saved = false;
  await hostTokenCreator(app, async () => {
    const tokens = await stillRunning(running, tokensToEdit(app, ids));
    return tokens && { ...tokens, onStored: () => { saved = true; } };
  });
  return Object.freeze({ saved });
}
