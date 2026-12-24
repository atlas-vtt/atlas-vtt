import type { App } from 'obsidian';
import { runHistoryTransaction } from '../stores/history';
import { isStringArray } from '../utils/guards';
import { isHexColor } from '../utils/hexColor';
import { apiError } from './apiError';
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
