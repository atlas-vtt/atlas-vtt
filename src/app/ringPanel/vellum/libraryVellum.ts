import type { App } from 'obsidian';
import type { TokenLook } from '../../tokenLooks/lookTypes';
import { resolveShownLook } from '../../tokenLooks/resolveLook';
import type { ShownLook } from '../../tokenLooks/shownLook';
import { ringDefaultsOf } from '../cardFrame';
import { lookWith, ringSwitch, type PanelChange } from '../ringPanelModel';
import { askedBackground, askKey, liveAsk, shownWhileMade, vellumAsked, type LiveVellumToken } from './liveVellum';
import { makeVellum, vaultKeeper, type VellumAsk } from './vellumJob';

/** A library token as a panel without a save changes it at once: the statblock's token panel. */
export interface LibraryVellumToken {
  readonly name: string;
  readonly imagePath: string;
  readonly look?: TokenLook | undefined;
  readonly showRing?: boolean | undefined;
}

/** A library token's look and the switch older versions read, as one write stores them. */
export interface LibraryLookWrite {
  readonly look: TokenLook | undefined;
  readonly showRing: boolean;
}

const shownOf = (app: App, token: Pick<LibraryVellumToken, 'look' | 'showRing'>): ShownLook => {
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  return resolveShownLook(token, null, defaultRing, ringOf);
};

function vellumToken(app: App, token: LibraryVellumToken, before: ShownLook): LiveVellumToken {
  const after = shownOf(app, token);
  return { name: token.name, artPath: after.art.picture?.kind === 'vault' ? after.art.picture.path : token.imagePath, before, after, background: token.look?.background };
}

/**
 * What `change` asks of a library token, over what the panel asked before (`token`): a vellum it brings as a background
 * still to be made (`askedBackground`), and the vellum that asks for, made from the token's art as it lies.
 */
export function libraryLookChange(app: App, token: LibraryVellumToken, change: PanelChange): { asked: LibraryLookWrite; vellum: VellumAsk | null } {
  const look = lookWith(token.look, change);
  const showRing = ringSwitch(look, token.showRing);
  const changed = vellumToken(app, { ...token, look, showRing }, shownOf(app, token));
  const background = askedBackground(changed);
  const asked = { look: background === look?.background || background === undefined ? look : { ...look, background }, showRing };
  return { asked, vellum: vellumOf(app, { ...token, ...asked }) };
}

/** The vellum a library token whose look a panel asked for still waits for; null for none. */
function vellumOf(app: App, token: LibraryVellumToken): VellumAsk | null {
  const changed = vellumToken(app, token, shownOf(app, token));
  const wanted = vellumAsked(changed);
  return wanted && liveAsk(app, changed, wanted);
}

/** A library token's look as the panel last asked for it and as it shows meanwhile, while its writes or vellums are under way. */
interface Asked {
  asked: LibraryLookWrite;
  shown: LibraryLookWrite;
  /** Writes and vellums under way; at none the stored token is what the panel asked for. */
  busy: number;
  /** The token's last write, which the next waits for: one laid over an older one would put back what that changed. */
  written: Promise<void>;
  /** The vellums being made, by `askKey`. */
  readonly making: Set<string>;
  /** Resolves once nothing is under way any more. */
  readonly settled: Promise<void>;
  readonly settle: () => void;
}

const asked = new WeakMap<App, Map<string, Asked>>();

function newlyAsked(stored: LibraryLookWrite): Asked {
  let settle = (): void => undefined;
  const settled = new Promise<void>((resolve) => { settle = resolve; });
  return { asked: stored, shown: stored, busy: 0, written: Promise.resolve(), making: new Set(), settled, settle };
}

/**
 * Waits until every look a panel asked for the library token `id` is written, its vellum made: who writes the token's
 * look besides would have it written over by the last of them.
 */
export async function libraryLookSettled(app: App, id: string): Promise<void> {
  for (let state = asked.get(app)?.get(id); state; state = asked.get(app)?.get(id)) await state.settled;
}

/**
 * Changes a library token's look as a panel without a save asks, each choice over the one asked for before even while
 * that is still being written or its vellum made, its writes in their order (`write`). A chosen vellum shows once it is
 * made, a ring at once and its vellum after it. A vellum is taken only while the panel still asks for it: a newer choice
 * of ring or background drops it, and then no file is written; a new colour or Over the ring keeps it.
 */
export async function changeLibraryLook(app: App, token: LibraryVellumToken & { readonly id: string }, change: PanelChange, write: (look: LibraryLookWrite) => Promise<void>): Promise<void> {
  let tokens = asked.get(app);
  if (!tokens) asked.set(app, tokens = new Map<string, Asked>());
  const stored = { look: token.look, showRing: token.showRing !== false };
  const state: Asked = tokens.get(token.id) ?? newlyAsked(stored);
  tokens.set(token.id, state);
  const show = (next: LibraryLookWrite): Promise<void> => {
    const before = state.shown;
    state.asked = next;
    state.shown = shownWhileMade(next, before);
    if (JSON.stringify(state.shown) === JSON.stringify(before)) return state.written;
    const shown = state.shown;
    return (state.written = state.written.then(() => write(shown), () => write(shown)));
  };
  state.busy += 1;
  try {
    const { asked: next, vellum } = libraryLookChange(app, { ...token, ...state.asked }, change);
    const shown = show(next);
    const key = vellum && askKey(vellum);
    if (vellum && key !== null && !state.making.has(key)) {
      state.making.add(key);
      const stillAsked = (): boolean => {
        const again = vellumOf(app, { ...token, ...state.asked });
        return tokens.get(token.id) === state && again !== null && askKey(again) === key;
      };
      await makeVellum(vellum, vaultKeeper(app), {
        wanted: stillAsked,
        take: async (made) => {
          if (!stillAsked()) return made?.release();
          const now = state.asked;
          await show(made ? { ...now, look: { ...now.look, background: made.background } } : shownWhileMade(now, state.shown));
        },
      }).finally(() => state.making.delete(key));
    }
    await shown;
  } finally {
    state.busy -= 1;
    if (state.busy === 0 && tokens.get(token.id) === state) {
      tokens.delete(token.id);
      state.settle();
    }
  }
}
