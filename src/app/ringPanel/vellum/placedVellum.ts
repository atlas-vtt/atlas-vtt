import type { App } from 'obsidian';
import type { StoreApi } from 'zustand';
import type { ViewAtlasState } from '../../storeFactory';
import { levelObjects } from '../../levels/levelObjects';
import { mapTokens } from '../../tokens/offMap';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { vellumOf, vellumWaits } from '../../tokenLooks/lookVellum';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import type { TokenUpdates } from '../../types/viewState';
import type { TokenEntity } from '../../types';
import { runInBackground } from '../../utils/backgroundTask';
import { ringDefaultsOf } from '../cardFrame';
import { placedChange, placedLibraryToken, withUpdates } from '../placedLook';
import type { PanelChange } from '../ringPanelModel';
import { liveVellum, vellumAsked, type ArtLoads, type LiveVellumToken } from './liveVellum';

/** The token after `changes`, with a background still to be made back to what it was: a look never keeps one. */
function withBackground(token: TokenEntity, changes: TokenUpdates, background: TokenLook['background'] | undefined): TokenUpdates {
  if (background !== undefined) return { ...changes, look: { ...(changes.look ?? token.look), background } };
  const look = changes.look;
  if (!look || !vellumWaits(look.background)) return changes;
  const { background: _waiting, ...rest } = look;
  const before = token.look?.background;
  const next: TokenLook = before === undefined ? rest : { ...rest, background: before };
  return { ...changes, look: Object.keys(next).length > 0 ? next : undefined };
}

/** A name for art without a token's name: its file's, without its folder or extension. */
const artName = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');

/** A placed token as `liveVellum` sees it before and after `changes`. */
export function placedVellumToken(app: App, token: TokenEntity, changes: TokenUpdates): LiveVellumToken {
  const library = placedLibraryToken(app, token);
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const draft = withUpdates(token, changes);
  const before = resolveShownLook(token, library, defaultRing, ringOf);
  const after = resolveShownLook(draft, library, defaultRing, ringOf);
  const own = draft.look?.background;
  return {
    name: library?.name ?? ('name' in token && token.name ? token.name : artName(token.imagePath)),
    artPath: after.art.picture?.kind === 'vault' ? after.art.picture.path : token.imagePath,
    before, after,
    background: own !== undefined ? own : library?.look?.background,
  };
}

/**
 * Changes the placed tokens `ids` as the ring panel asks (`placedChange`), with the vellum the change brings each made
 * from its own art (`liveVellum`): in one write and so one undo step. A change that brings no vellum is written at once;
 * one that does once every token's is made, so duplicates of a token share one picture.
 */
export function changePlacedLooks(app: App, store: StoreApi<ViewAtlasState>, ids: readonly string[], change: PanelChange): void {
  const tokens = mapTokens(levelObjects(store.getState()));
  const planned = ids.flatMap((id) => {
    const token = tokens[id];
    if (!token) return [];
    const changes = placedChange(token, change, placedLibraryToken(app, token)?.look);
    return [{ id, token, changes, vellum: placedVellumToken(app, token, changes) }];
  });
  if (!planned.some(({ vellum }) => vellumAsked(vellum, change))) {
    store.getState().updateTokens(planned.map(({ id, changes }) => ({ id, changes })));
    return;
  }
  const loads: ArtLoads = new Map();
  runInBackground((async () => {
    const made = await Promise.all(planned.map(async ({ id, token, changes, vellum }) => {
      const background = await liveVellum(app, vellum, change, 'vault', loads).catch((error: unknown) => {
        console.warn(`[Vellum] ${vellum.name} gets no vellum:`, error);
        return undefined;
      });
      return { id, changes: withBackground(token, changes, background) };
    }));
    // Tokens deleted or undone meanwhile are left as they are.
    const now = mapTokens(levelObjects(store.getState()));
    store.getState().updateTokens(made.filter(({ id }) => now[id]));
  })(), 'Making vellum for placed tokens');
}

/**
 * `changes` a plugin's call makes to a placed token (`tokens.setLook`), with the vellum it asks for made from the token's
 * own art at once and stored, or, where none can be, the background it had.
 */
export async function placedLookWithVellum(app: App, token: TokenEntity, changes: TokenUpdates): Promise<TokenUpdates> {
  const vellum = vellumOf(changes.look?.background);
  if (vellum === null || !vellumWaits(changes.look?.background)) return changes;
  const background = await liveVellum(app, placedVellumToken(app, token, changes), { vellum }, 'vault').catch(() => undefined);
  return withBackground(token, changes, background);
}
