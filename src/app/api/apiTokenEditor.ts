import type { App } from 'obsidian';
import { creatorRequests, type CreatorRequest } from '../packages/components/asset-manager/token-creator/creatorRequests';
import { rememberedCollection } from '../packages/components/asset-manager/token-creator/creatorDraft';
import type { PreviewImage } from '../packages/components/asset-manager/token-creator/types';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { dropHeld } from '../ringPanel/heldPictures';
import { AssetService } from '../services/AssetService';
import { isRecord } from '../utils/guards';
import { readCardArt, holdPluginPicture } from './apiCardEdits';
import type { PictureSource } from './apiPictures';
import { apiError } from './apiError';
import { NO_COLLECTION, nonEmpty, readTags, registeredTags, requireCollection } from './apiLibraryShared';
import { checkLookRing, lookWithInput, readLookInput, storedPictures, type ReadLook } from './apiLooks';
import { AtlasUnloaded, stillRunning, type Running } from './apiRunning';
import { CARD_LIMITS, type TokenEditorEntry } from './apiTokenEditorTypes';
import type { OpenAssetManager } from './apiAssetManager';
import { Extensions } from './extensionPoints';

const CREATE = 'tokenEditor.create';
const ENTRY_TITLE = 60;

/** The entries plugins added to the token editor's ring panel. */
export const tokenEditorEntries = new Extensions<TokenEditorEntry>();

/** An entry as another plugin hands it in, copied so it cannot change under Atlas; throws for one that is none. */
export function readEntry(value: unknown): TokenEditorEntry {
  const call = 'tokenEditor.addEntry';
  if (!isRecord(value)) throw apiError(call, 'the entry is no object.');
  const { title, icon, open } = value;
  if (typeof title !== 'string' || title.trim() === '' || title.length > ENTRY_TITLE) throw apiError(call, `title is no text of 1 to ${ENTRY_TITLE} characters.`);
  if (icon !== undefined && typeof icon !== 'string') throw apiError(call, 'icon is no text.');
  if (typeof open !== 'function') throw apiError(call, 'open is no function.');
  return Object.freeze({ title: title.trim(), open: open as TokenEditorEntry['open'], ...(icon && { icon }) });
}

/** How long `create` waits for Create tokens to take its cards. */
const TAKE_WAIT_MS = 30_000;

let stopEdits = new AbortController();

/** Aborted when Atlas unloads: every edit a plugin holds ends then. */
export const editsStopped = (): AbortSignal => stopEdits.signal;

const pending = new Set<{ request: CreatorRequest; fail: (error: Error) => void }>();

/** Ends what plugins added to the token editor and every edit they hold, and withdraws cards no creator took; at unload. */
export function releaseTokenEditor(): void {
  tokenEditorEntries.clear();
  stopEdits.abort();
  stopEdits = new AbortController();
  for (const each of [...pending]) each.fail(new AtlasUnloaded());
}

/** A card of `create`, checked: its art copied, its look's pictures held in memory until the GM saves. */
function readCard(app: App, value: unknown, index: number): { file: File; name: string; tags: readonly string[] | undefined; look: ReadLook | undefined } {
  if (!isRecord(value)) throw apiError(CREATE, `cards[${index}] is no object.`);
  const name = nonEmpty(value.name);
  if (!name) throw apiError(CREATE, `cards[${index}].name is empty.`);
  const file = readCardArt(CREATE, value.art, name);
  const tags = readTags(CREATE, value.tags);
  if (value.look !== undefined && !isRecord(value.look)) throw apiError(CREATE, `cards[${index}].look is no object.`);
  const { art: _art, ...look } = value.look ?? {};
  const read = value.look === undefined ? undefined : readLookInput(app, CREATE, look);
  return { file, name, tags, look: read };
}

/**
 * `tokenEditor.create`: opens Create tokens with the cards, in `collectionId` or the collection it was left on. The
 * cards' tags are registered there now, their pictures held in memory; resolves once a creator took them.
 */
export async function createCards(app: App, running: Running, open: OpenAssetManager, cards: unknown, collectionId?: unknown): Promise<void> {
  if (!Array.isArray(cards) || cards.length === 0 || cards.length > CARD_LIMITS.cards) throw apiError(CREATE, `cards is no list of 1 to ${CARD_LIMITS.cards} cards.`);
  if (collectionId !== undefined && !nonEmpty(collectionId)) throw apiError(CREATE, NO_COLLECTION);
  const read = cards.map((card, index) => readCard(app, card, index));
  for (const card of read) await stillRunning(running, checkLookRing(app, CREATE, card.look));
  const assets = AssetService.getInstance(app);
  const collection = nonEmpty(collectionId) ?? rememberedCollection('token', AssetService.defaultCollectionId());
  await stillRunning(running, requireCollection(CREATE, assets, collection));
  const staged: string[] = [];
  const hold = (source: Extract<PictureSource, { data: ArrayBuffer }>): string => {
    const address = holdPluginPicture(source);
    staged.push(address);
    return address;
  };
  const images: PreviewImage[] = [];
  try {
    for (const card of read) {
      const tags = card.tags && await stillRunning(running, registeredTags(assets, collection, 'tokens', card.tags));
      const path = card.look && await storedPictures(card.look, async (source) => (source.kind === 'path' ? source.path : hold(source)));
      const look = card.look && path ? lookWithInput(undefined, card.look, path) : undefined;
      images.push({ file: card.file, name: card.name, ...(tags && { tags }), ...(look && { look, showRing: ringSwitch(look, true) }) });
    }
  } catch (error) {
    // No creator has the cards: nothing holds what was held for them.
    dropHeld(staged);
    throw error;
  }
  await new Promise<void>((resolve, reject) => {
    const entry = {
      request: { images, collectionId: collection, taken: () => settle(null) } satisfies CreatorRequest,
      fail: (error: Error) => settle(error),
    };
    const timer = window.setTimeout(() => settle(apiError(CREATE, 'Create tokens did not open.')), TAKE_WAIT_MS);
    function settle(error: Error | null): void {
      window.clearTimeout(timer);
      pending.delete(entry);
      // Still waiting: no creator took the cards, so nothing holds their pictures.
      if (creatorRequests.remove(entry.request)) dropHeld(staged);
      if (error) reject(error);
      else resolve();
    }
    pending.add(entry);
    creatorRequests.add(entry.request);
    open('tokens');
  });
}
