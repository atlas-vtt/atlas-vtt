import type { App } from 'obsidian';
import { takeUnsettledPreviews } from '../packages/components/asset-manager/token-creator/creatorDraft';
import type { CreatedCard, PreviewImage } from '../packages/components/asset-manager/token-creator/types';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { NEW_TOKEN_LOOK } from '../tokenLooks/newTokenLook';
import { newIds } from '../utils/ids';
import { inPool } from '../utils/inPool';
import { defaultCollectionId } from './apiCollections';
import { apiError } from './apiError';
import { NO_COLLECTION, nonEmpty, requireCollection } from './apiLibraryShared';
import { checkLookRing, lookWithInput } from './apiLooks';
import { stillRunning, type Running } from './apiRunning';
import { readTokenParts, type TokenParts } from './apiTokens';
import type { TokenMadeByGm } from './apiTypes';
import { frameWhole } from './apiWholeArt';
import { hostTokenCreator } from './hostedTokenCreator';

const CALL = 'assetManager.createTokens';

/** Pictures laid at once: one too long for a token is drawn anew for that. */
const FRAMED_AT_ONCE = 4;

/** The creator's card for `token`: the whole of its art, laid as its square shows it, or the square alone. */
async function cardOf(app: App, { name, art, whole, statblockPath, tags, look, key, playerCharacter }: TokenParts, id: string): Promise<PreviewImage> {
  const chosen = look && lookWithInput(undefined, look);
  const showRing = ringSwitch(chosen, true);
  const framed = whole && await frameWhole(app, whole, { look: chosen, showRing });
  return {
    id, name, showRing, look: { ...NEW_TOKEN_LOOK, ...chosen }, file: framed?.art ?? art, ...(framed && { framing: framed.framing }),
    ...(tags && { tags: tags.filter((tag) => tag.trim() !== '') }), ...(statblockPath !== undefined && { statblockPath }), ...(key !== undefined && { key }),
    ...(playerCharacter && { playerCharacter }),
  };
}

/** `assetManager.createTokens`: the token creator with a card for each of `tokens`; what the GM makes of them there, in their order. */
export async function createTokens(app: App, running: Running, value: unknown, collectionId?: unknown): Promise<readonly (TokenMadeByGm | null)[]> {
  if (!Array.isArray(value)) throw apiError(CALL, 'tokens is no list.');
  const tokens = value.map((token: unknown) => readTokenParts(app, CALL, token));
  const collection = collectionId === undefined ? defaultCollectionId(app) : nonEmpty(collectionId);
  if (!collection) throw apiError(CALL, NO_COLLECTION);
  for (const { look } of tokens) await stillRunning(running, checkLookRing(app, CALL, look));
  await stillRunning(running, requireCollection(CALL, AssetService.getInstance(app), collection));

  const ids = newIds('handed', tokens.length);
  const owner = Symbol(CALL);
  const saves: Promise<unknown>[] = [];
  const made = new Map<string, TokenAsset>();
  const onCreated = (created: readonly CreatedCard[]): void => { for (const { id, token } of created) made.set(id, token); };
  if (tokens.length > 0) {
    await hostTokenCreator(app, async () => {
      const images = await stillRunning(running, inPool(tokens.map((token, at) => ({ token, id: ids[at]! })), FRAMED_AT_ONCE, ({ token, id }) => cardOf(app, token, id)));
      return { handed: { owner, images, onCreated, onSaving: (save) => { saves.push(save); } }, selectedCollection: collection };
    });
  }
  // A save goes on for a moment where the creator went with its window or with Atlas.
  await Promise.allSettled(saves);
  // Tokens nobody can tell were stored are named too: a token the library lacks is made again, one it has never twice.
  for (const { id, record } of takeUnsettledPreviews(owner)) if (record?.type === 'token' && !made.has(id)) made.set(id, record);
  return Object.freeze(ids.map((id) => {
    const token = made.get(id);
    return token ? Object.freeze({ id: token.id, imagePath: token.imagePath, name: token.name, collectionId: token.collection }) : null;
  }));
}
