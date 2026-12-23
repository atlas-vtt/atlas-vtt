import type { App } from 'obsidian';
import { ringSwitch } from '../ringPanel/ringPanelModel';
import { runHistoryTransaction } from '../stores/history';
import { isStringArray } from '../utils/guards';
import { isHexColor } from '../utils/hexColor';
import { apiError } from './apiError';
import { checkLookRing, lookWithInput, readLookInput, storedPictures } from './apiLooks';
import { placedVellumToken, withBackground } from '../ringPanel/vellum/placedVellum';
import { liveAsk, vellumAsked, vellumInputs } from '../ringPanel/vellum/liveVellum';
import { makeVellum } from '../ringPanel/vellum/vellumJob';
import type { TokenLook } from '../tokenLooks/lookTypes';
import type { TokenEntity } from '../types';
import type { TokenUpdates } from '../types/viewState';
import { WrittenPictures } from './apiPictures';
import { stillRunning, stopIfUnloaded, type Running } from './apiRunning';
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
 * folder first, with the vellum it brings made from the token's own art: the one it asked for, or the one it has, made
 * anew for new art or a ring of another opening. The change is laid over the token as it is once they are made, so calls
 * at once each keep theirs, in one undo step; a vellum made for a ring or background changed meanwhile is dropped. A
 * token gone, or another map in front by then, keeps nothing of the call, its pictures included.
 */
export async function setTokenLook(app: App, running: Running, id: unknown, value: unknown): Promise<void> {
  if (typeof id !== 'string') throw apiError('tokens.setLook', 'id is no token id.');
  const read = value === null ? null : readLookInput(app, 'tokens.setLook', value);
  await stillRunning(running, checkLookRing(app, 'tokens.setLook', read));
  const store = storeOf(app);
  const tokenNow = (): TokenEntity | undefined => (store && storeOf(app) === store && Object.hasOwn(shownTokens(store), id) ? shownTokens(store)[id] : undefined);
  const before = tokenNow();
  if (!store || !before) return;
  const written = new WrittenPictures(app, before.imagePath.slice(before.imagePath.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '') || 'token');
  try {
    const path = read && await stillRunning(running, storedPictures(read, (source) => written.path(source)));
    const changesOf = (token: TokenEntity): TokenUpdates => (read && path
      ? { look: lookWithInput(token.look, read, path), ...(read.ring !== undefined && { showRing: ringSwitch(read.ring === null ? { ring: null } : { ring: read.ring }, token.showRing) }) }
      // Nothing of its own: it follows its library token again, the ring switch older versions read included.
      : { look: undefined, showRing: undefined });
    const write = (token: TokenEntity, background: TokenLook['background'] | undefined): void => {
      const changes = withBackground(token, changesOf(token), background);
      runHistoryTransaction(store, () => store.getState().updateTokens([{ id, changes }]));
    };
    const token = tokenNow();
    if (!token) return await written.discard();
    const vellum = placedVellumToken(app, token, changesOf(token));
    const asked = read && vellumAsked(vellum, false);
    if (!asked) return write(token, undefined);
    const madeFor = vellumInputs(app, vellum);
    let taken = false;
    await makeVellum(liveAsk(app, vellum, asked), written.vellums, {
      wanted: () => {
        const now = running() ? tokenNow() : undefined;
        return now !== undefined && vellumInputs(app, placedVellumToken(app, now, changesOf(now))) === madeFor;
      },
      take: (made) => {
        const now = tokenNow();
        if (!now) return made?.release();
        write(now, made?.background);
        taken = true;
      },
    });
    stopIfUnloaded(running);
    if (taken) return;
    const now = tokenNow();
    if (now) write(now, undefined);
    else await written.discard();
  } catch (error) {
    await written.discard();
    throw error;
  }
}
