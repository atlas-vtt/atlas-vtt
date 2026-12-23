import { builtInRingPicture, IRON_RING_ID, shownBuiltInRing } from './builtInRings';
import { resolveShownLook, type LookedToken } from './resolveLook';
import type { LookHolder } from './lookTypes';
import type { LookChange, LookSource, PictureRef, ShownLook } from './shownLook';

/** A token as drawers hand it to the look source: a placed token, or one in hand that is not placed yet. */
export interface LookSubject extends LookedToken {
  readonly id?: string | undefined;
  /** The library token it was placed from; without one, the library token showing its art. */
  readonly assetId?: string | undefined;
  readonly imagePath: string;
  /**
   * A library token's own look and switch as its holder last read the record: worn only where the source knows no
   * library token of `assetId`, never over the one it knows, whose record may be newer.
   */
  readonly library?: LookHolder | undefined;
}

const looks = new WeakMap<LookSubject, ShownLook>();

/**
 * Where nothing installed another source (the players' page until the table sends looks, a test):
 * built-in rings only, iron for a token without a choice, no files of a vault.
 */
const BUILT_IN_ONLY: LookSource<LookSubject> = {
  shownLook: (token) => {
    let look = looks.get(token);
    if (!look) {
      look = resolveShownLook(token, token.library ?? null, IRON_RING_ID, shownBuiltInRing);
      looks.set(token, look);
    }
    return look;
  },
  defaultRing: () => shownBuiltInRing(IRON_RING_ID),
  pictureUrl: (picture) => (picture.kind === 'built-in' ? builtInRingPicture(picture.ringId) : null),
  onChange: () => () => undefined,
};

let installed: LookSource<LookSubject> = BUILT_IN_ONLY;
let stopForwarding: () => void = () => undefined;
const listeners = new Set<(change: LookChange<LookSubject>) => void>();

const ALL: LookChange<LookSubject> = { all: true, touches: () => true };

function tell(change: LookChange<LookSubject>): void {
  for (const listener of [...listeners]) listener(change);
}

/**
 * The looks every drawer of tokens asks: on the canvas, in portraits and previews. It answers from
 * whatever source was installed last, and tells its listeners when that source's looks change or
 * another source takes its place.
 */
export const lookSource: LookSource<LookSubject> = {
  shownLook: (token) => installed.shownLook(token),
  defaultRing: () => installed.defaultRing(),
  pictureUrl: (picture: PictureRef) => installed.pictureUrl(picture),
  onChange: (listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

/** Makes `source` the one `lookSource` answers from until the returned function puts the one before back. */
export function installLookSource(source: LookSource<LookSubject>): () => void {
  const previous = installed;
  stopForwarding();
  installed = source;
  stopForwarding = source.onChange(tell);
  tell(ALL);
  return () => {
    if (installed !== source) return;
    stopForwarding();
    installed = previous;
    stopForwarding = previous.onChange(tell);
    tell(ALL);
  };
}

/**
 * Calls `listener` whenever the ring a token without any choice wears turns into another (`defaultRing`), the
 * way drawers that show that one ring follow it; returns what stops it.
 */
export function onDefaultRingChange(listener: () => void): () => void {
  let shown = lookSource.defaultRing();
  return lookSource.onChange(() => {
    const next = lookSource.defaultRing();
    if (next === shown) return;
    shown = next;
    listener();
  });
}
