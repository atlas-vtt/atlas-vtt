import type { App } from 'obsidian';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { LookHolder, TokenLook } from '../tokenLooks/lookTypes';
import { isRecord } from '../utils/guards';
import { isHexColor } from '../utils/hexColor';
import { apiError } from './apiError';
import type { LookInput, LookSummary } from './apiLookTypes';

const FIELDS = new Set(['ring', 'colour']);

/** Whether `id` names a ring, or may: until the vault's rings are read after Atlas's start, any id (`checkLookRing` asks again then). */
function knownRing(app: App, id: string): boolean {
  const library = RingLibrary.forApp(app);
  return library.get(id) !== null || !library.isLoaded();
}

/** Refuses a look whose ring names none once the vault's rings are read: a call at Atlas's start waits for them. */
export async function checkLookRing(app: App, call: string, read: LookInput | null | undefined): Promise<void> {
  if (typeof read?.ring !== 'string') return;
  const library = RingLibrary.forApp(app);
  await library.load();
  if (!library.get(read.ring)) throw apiError(call, 'look.ring names no ring of rings.list.');
}

/** Reads the look `value` for `call`, copied; throws, saying what is wrong, for anything that is no look. */
export function readLookInput(app: App, call: string, value: unknown): LookInput {
  if (!isRecord(value)) throw apiError(call, 'look is no object.');
  const unknown = Object.keys(value).find((key) => !FIELDS.has(key));
  if (unknown !== undefined) throw apiError(call, `look has no field ${unknown}.`);
  const { ring, colour } = value;
  if (ring !== undefined && ring !== null && (typeof ring !== 'string' || !knownRing(app, ring))) throw apiError(call, 'look.ring names no ring of rings.list.');
  if (colour !== undefined && colour !== null && !isHexColor(colour)) throw apiError(call, 'look.colour is no #rrggbb colour.');
  // A field handed in as undefined is left out, as every other call of the API takes it.
  return { ...(ring !== undefined && { ring }), ...(colour !== undefined && { colour: colour === null ? null : colour.toLowerCase() }) };
}

/**
 * `before` with `read` laid over it: `ring: null` is stored, as none; `colour: null` takes the colour away; `read` null
 * takes both away. The rest of the look stays. Undefined where the look holds nothing then.
 */
export function lookWithInput(before: TokenLook | undefined, read: LookInput | null): TokenLook | undefined {
  const next: TokenLook = { ...before };
  if (read === null) delete next.ring;
  else if (read.ring !== undefined) next.ring = read.ring;
  if (read === null || read.colour === null) delete next.colour;
  else if (read.colour !== undefined) next.colour = read.colour;
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * What plugins read of a library token's look: its ring and colour, frozen; undefined where it has neither. A token
 * whose ring was switched off before tokens had looks names no ring, and wears none all the same.
 */
export function lookSummary(token: LookHolder): LookSummary | undefined {
  const { colour, ring = token.showRing === false ? null : undefined } = token.look ?? {};
  if (ring === undefined && colour === undefined) return undefined;
  return Object.freeze({ ...(ring !== undefined && { ring }), ...(colour !== undefined && { colour }) });
}
