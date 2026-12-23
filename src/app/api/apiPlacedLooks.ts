import type { App } from 'obsidian';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { runHistoryTransaction } from '../stores/history';
import { isStringArray } from '../utils/guards';
import { isHexColor } from '../utils/hexColor';
import { apiError } from './apiError';
import { checkLookRing, lookWithInput, readLookInput, storedPictures } from './apiLooks';
import { placedLookWithVellum } from '../ringPanel/vellum/placedVellum';
import { WrittenPictures } from './apiPictures';
import { stillRunning, type Running } from './apiRunning';
import { shownTokens, storeOf } from './tokenAccess';

/** `tokens.setColour`: the live colour of the tokens on the map in front, as Ring Color sets it, in one undo step. */
export function setTokenColour(app: App, ids: unknown, colour: unknown): void {
  if (!isStringArray(ids)) throw apiError('tokens.setColour', 'ids is no list of token ids.');
  if (colour !== null && !isHexColor(colour)) throw apiError('tokens.setColour', 'colour is no #rrggbb colour and not null.');
  const store = storeOf(app);
  if (!store) return;
  const tokens = shownTokens(store);
  const ringColor = colour === null ? undefined : colour.toLowerCase();
  const entries = [...new Set(ids)].filter((id) => Object.hasOwn(tokens, id)).map((id) => ({ id, changes: { ringColor } }));
  if (entries.length > 0) runHistoryTransaction(store, () => store.getState().updateTokens(entries));
}

/**
 * `tokens.setLook`: a look of this placed token's own, laid over what it had, its pictures written into Atlas's assets
 * folder first. The change is laid over the token as it is once they are written, so calls at once each keep theirs; a
 * token gone, or another map in front by then, keeps nothing of the call, its pictures included.
 */
export async function setTokenLook(app: App, running: Running, id: unknown, value: unknown): Promise<void> {
  if (typeof id !== 'string') throw apiError('tokens.setLook', 'id is no token id.');
  const read = value === null ? null : readLookInput(app, 'tokens.setLook', value);
  await stillRunning(running, checkLookRing(app, 'tokens.setLook', read));
  const store = storeOf(app);
  const before = store && Object.hasOwn(shownTokens(store), id) ? shownTokens(store)[id] : undefined;
  if (!store || !before) return;
  const written = new WrittenPictures(app, before.imagePath.slice(before.imagePath.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '') || 'token');
  try {
    const path = read && await stillRunning(running, storedPictures(read, (source) => written.path(source)));
    const token = storeOf(app) === store && Object.hasOwn(shownTokens(store), id) ? shownTokens(store)[id] : undefined;
    if (!token) {
      await written.discard();
      return;
    }
    const asked = read && path
      ? { look: lookWithInput(token.look, read, path), ...(read.ring !== undefined && { showRing: ringSwitch(read.ring === null ? { ring: null } : { ring: read.ring }, token.showRing) }) }
      // Nothing of its own: it follows its library token again, the ring switch older versions read included.
      : { look: undefined, showRing: undefined };
    const changes = await stillRunning(running, placedLookWithVellum(app, token, asked));
    runHistoryTransaction(store, () => store.getState().updateTokens([{ id, changes }]));
  } catch (error) {
    await written.discard();
    throw error;
  }
}
