import type { App } from 'obsidian';
import type { StoreApi } from 'zustand';
import type { ViewAtlasState } from '../../storeFactory';
import { levelObjects } from '../../levels/levelObjects';
import { mapTokens } from '../../tokens/offMap';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { vellumWaits } from '../../tokenLooks/lookVellum';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import type { TokenUpdates } from '../../types/viewState';
import type { TokenEntity } from '../../types';
import { runInBackground } from '../../utils/backgroundTask';
import { ringDefaultsOf } from '../cardFrame';
import { placedChange, placedLibraryToken, withUpdates } from '../placedLook';
import type { PanelChange } from '../ringPanelModel';
import { askKey, liveAsk, vellumAsked, type ArtLoads, type LiveVellumToken } from './liveVellum';
import { makeVellum, vaultKeeper, type MadeVellum, type VellumAsk } from './vellumJob';

/** The token after `changes`, with a background still to be made back to what it was: a look never keeps one. */
export function withBackground(token: TokenEntity, changes: TokenUpdates, background: TokenLook['background'] | undefined): TokenUpdates {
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

/** A placed token as a vellum is made for it before and after `changes`. */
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

/** The GM's choices on tokens of a map whose vellum is still being made: each token's in the order made. */
type Batch = Map<string, PanelChange[]>;

/** A map's choices waiting for their vellum, and those vellums: being made (`undefined`), or made (null where none shows). */
interface Waiting {
  readonly batches: Batch[];
  readonly vellums: Map<string, MadeVellum | null | undefined>;
  readonly loads: ArtLoads;
}

const waiting = new WeakMap<StoreApi<ViewAtlasState>, Waiting>();

interface Planned {
  readonly id: string;
  readonly token: TokenEntity;
  readonly changes: TokenUpdates;
  readonly ask: VellumAsk | null;
}

/** What `batch` makes of its tokens as they are now: every choice in its order, and the vellum all of them ask for. */
function planOf(app: App, store: StoreApi<ViewAtlasState>, batch: Batch, loads: ArtLoads): Planned[] {
  const tokens = mapTokens(levelObjects(store.getState()));
  return [...batch].flatMap(([id, choices]) => {
    const token = tokens[id];
    if (!token) return [];
    const library = placedLibraryToken(app, token)?.look;
    const changes = choices.reduce<TokenUpdates>((made, choice) => ({ ...made, ...placedChange(withUpdates(token, made), choice, library) }), {});
    const vellum = placedVellumToken(app, token, changes);
    const asked = vellumAsked(vellum);
    return [{ id, token, changes, ask: asked && liveAsk(app, vellum, asked, loads) }];
  });
}

const keyOf = (planned: Planned): string | null => planned.ask && askKey(planned.ask);

/** Writes each batch whose vellums are all made, in one undo step, and starts the vellums the rest still ask for. */
function settle(app: App, store: StoreApi<ViewAtlasState>, state: Waiting): void {
  const plans = state.batches.map((batch) => ({ batch, plan: planOf(app, store, batch, state.loads) }));
  const used = new Set<string>();
  for (const { batch, plan } of plans) {
    if (plan.some((planned) => { const key = keyOf(planned); return key !== null && state.vellums.get(key) === undefined; })) continue;
    state.batches.splice(state.batches.indexOf(batch), 1);
    const entries = plan.map((planned) => {
      const key = keyOf(planned);
      if (key !== null) used.add(key);
      const made = key === null ? null : state.vellums.get(key);
      return { id: planned.id, changes: withBackground(planned.token, planned.changes, made?.background) };
    });
    if (entries.length > 0) store.getState().updateTokens(entries);
  }
  // A picture a token took is never let go again, also where another batch asked for the same one and changes its mind.
  for (const key of used) {
    const made = state.vellums.get(key);
    if (made) state.vellums.set(key, { background: made.background, release: () => undefined });
  }
  const asked = new Map<string, VellumAsk>();
  for (const { batch, plan } of plans) if (state.batches.includes(batch)) for (const { ask } of plan) if (ask) asked.set(askKey(ask), ask);
  for (const [key, made] of state.vellums) {
    if (made === undefined || asked.has(key)) continue;
    state.vellums.delete(key);
    if (!used.has(key)) made?.release();
  }
  for (const [key, ask] of asked) if (!state.vellums.has(key)) start(app, store, state, key, ask);
  if (state.batches.length === 0) state.loads.clear();
}

function start(app: App, store: StoreApi<ViewAtlasState>, state: Waiting, key: string, ask: VellumAsk): void {
  state.vellums.set(key, undefined);
  const wanted = (): boolean => state.batches.some((batch) => planOf(app, store, batch, state.loads).some((planned) => keyOf(planned) === key));
  runInBackground(makeVellum(ask, vaultKeeper(app), { wanted, take: (made) => { state.vellums.set(key, made); } }).finally(() => {
    if (state.vellums.get(key) === undefined) state.vellums.delete(key);
    settle(app, store, state);
  }), 'Making vellum for placed tokens');
}

/**
 * Changes the placed tokens `ids` as the ring panel asks (`placedChange`), with the vellum the change brings each made
 * from its own art: in one write and so one undo step with the choice that brought it. A change that brings no vellum
 * is written at once; one that does once its vellum is made. Choices made on those tokens meanwhile join it, in their
 * order, so the newest wins: one that changes what the vellum is a picture of (ring, background) makes it anew or
 * drops it, any other keeps it. Each choice is laid over the tokens as they are when it is written, an undo meanwhile
 * included; duplicates of a token share one picture, and a vellum no token takes leaves no file.
 */
export function changePlacedLooks(app: App, store: StoreApi<ViewAtlasState>, ids: readonly string[], change: PanelChange): void {
  let state = waiting.get(store);
  if (!state) waiting.set(store, state = { batches: [], vellums: new Map(), loads: new Map() });
  const joined = state.batches.filter((batch) => ids.some((id) => batch.has(id)));
  const batch: Batch = new Map(joined.flatMap((old) => [...old]));
  for (const id of new Set(ids)) batch.set(id, [...(batch.get(id) ?? []), change]);
  state.batches.splice(0, state.batches.length, ...state.batches.filter((old) => !joined.includes(old)), batch);
  settle(app, store, state);
}
