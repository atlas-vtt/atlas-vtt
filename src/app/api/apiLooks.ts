import type { App } from 'obsidian';
import { RingLibrary } from '../services/rings/RingLibrary';
import { LOOK_SCALE, MAX_EFFECTS, type LookBackground, type LookEffect, type TokenLook, type Vellum } from '../tokenLooks/lookTypes';
import { vellumToMake } from '../tokenLooks/lookVellum';
import { isRecord } from '../utils/guards';
import { isHexColor } from '../utils/hexColor';
import { apiError } from './apiError';
import type { LookSummary } from './apiLookTypes';
import { checkStills, readPicture, type PictureKind, type PictureSource } from './apiPictures';

type Read<T> = T | null | undefined;

/** A look another plugin handed in, checked and copied, its pictures not written yet. `null` goes back to the level below. */
export interface ReadLook {
  readonly ring?: string | null;
  readonly colour?: string | null;
  readonly background?: { colour: string } | { gradient: [string, string] } | { picture: PictureSource } | { vellum: Vellum } | null;
  readonly art?: { picture: PictureSource; scale: number; x: number; y: number } | null;
  readonly over?: 'top' | { mask: PictureSource } | null;
  readonly effects?: readonly { picture: PictureSource; animation?: PictureSource; span: number; at: 'behind' | 'front'; tint?: boolean }[] | null;
}

const FIELDS = new Set(['ring', 'colour', 'background', 'art', 'over', 'effects']);

/** How far the art may lie off the token's centre, in token diameters. */
const MAX_OFFSET = LOOK_SCALE.max;

/** Whether `id` names a ring, or may: until the vault's rings are read after Atlas's start, any id (`checkLookRing` asks again then). */
function knownRing(app: App, id: string): boolean {
  const library = RingLibrary.forApp(app);
  return library.get(id) !== null || !library.isLoaded();
}

/** Refuses a look whose ring names none once the vault's rings are read: a call at Atlas's start waits for them. */
export async function checkLookRing(app: App, call: string, read: ReadLook | null | undefined): Promise<void> {
  if (typeof read?.ring !== 'string') return;
  const library = RingLibrary.forApp(app);
  await library.load();
  if (!library.get(read.ring)) throw apiError(call, 'look.ring names no ring of rings.list.');
}

/** Reads the look `value` for `call`; throws, saying what is wrong, for anything that is no look. */
export function readLookInput(app: App, call: string, value: unknown): ReadLook {
  if (!isRecord(value)) throw apiError(call, 'look is no object.');
  const unknown = Object.keys(value).find((key) => !FIELDS.has(key));
  if (unknown !== undefined) throw apiError(call, `look has no field ${unknown}.`);
  const fail = (what: string): never => { throw apiError(call, `look.${what}`); };
  const picture = (field: string, input: unknown, kind: PictureKind = 'still'): PictureSource => readPicture(app, call, `look.${field}`, input, kind);
  const span = (field: string, input: unknown): number => {
    if (typeof input !== 'number' || !(input >= LOOK_SCALE.min && input <= LOOK_SCALE.max)) fail(`${field} is no number from ${LOOK_SCALE.min} to ${LOOK_SCALE.max}.`);
    return input as number;
  };
  const offset = (field: string, input: unknown): number => {
    if (typeof input !== 'number' || !(Math.abs(input) <= MAX_OFFSET)) fail(`${field} is no number from -${MAX_OFFSET} to ${MAX_OFFSET}.`);
    return input as number;
  };
  const colour = (field: string, input: unknown): string => (isHexColor(input) ? input.toLowerCase() : fail(`${field} is no #rrggbb colour.`));
  const read: { -readonly [K in keyof ReadLook]: ReadLook[K] } = {};
  // A field handed in as undefined is left out, as every other call of the API takes it.
  const { ring, colour: tint, background, art, over, effects } = value;
  if (ring !== undefined) {
    if (ring !== null && (typeof ring !== 'string' || !knownRing(app, ring))) fail('ring names no ring of rings.list.');
    read.ring = ring as string | null;
  }
  if (tint !== undefined) read.colour = tint === null ? null : colour('colour', tint);
  if (background !== undefined) read.background = readBackground(background, colour, picture, fail);
  if (art !== undefined) {
    read.art = art === null ? null : isRecord(art)
      ? { picture: picture('art.picture', art.picture, 'any'), scale: span('art.scale', art.scale), x: offset('art.x', art.x), y: offset('art.y', art.y) }
      : fail('art is no object.');
  }
  if (over !== undefined) {
    read.over = over === null || over === 'top' ? over : isRecord(over) ? { mask: picture('over.mask', over.mask) } : fail("over is neither 'top' nor { mask }.");
  }
  if (effects !== undefined) {
    if (effects !== null && (!Array.isArray(effects) || effects.length > MAX_EFFECTS)) fail(`effects is no list of at most ${MAX_EFFECTS}.`);
    read.effects = effects === null ? null : (effects as unknown[]).map((effect, index) => {
      if (!isRecord(effect)) return fail(`effects[${index}] is no object.`);
      if (effect.at !== 'behind' && effect.at !== 'front') fail(`effects[${index}].at is neither 'behind' nor 'front'.`);
      if (effect.tint !== undefined && typeof effect.tint !== 'boolean') fail(`effects[${index}].tint is no boolean.`);
      return {
        picture: picture(`effects[${index}].picture`, effect.picture),
        ...(effect.animation !== undefined && { animation: picture(`effects[${index}].animation`, effect.animation, 'any') }),
        span: span(`effects[${index}].span`, effect.span),
        at: effect.at as 'behind' | 'front',
        ...(effect.tint !== undefined && { tint: effect.tint as boolean }),
      };
    });
  }
  return read;
}

function readBackground(
  value: unknown, colour: (field: string, input: unknown) => string, picture: (field: string, input: unknown) => PictureSource, fail: (what: string) => never,
): Exclude<ReadLook['background'], undefined> {
  if (value === null) return null;
  if (!isRecord(value)) return fail('background is no object.');
  if (value.colour !== undefined) return { colour: colour('background.colour', value.colour) };
  const { gradient } = value;
  if (gradient !== undefined) {
    if (!Array.isArray(gradient) || gradient.length !== 2) return fail('background.gradient is no pair of colours.');
    return { gradient: [colour('background.gradient[0]', gradient[0]), colour('background.gradient[1]', gradient[1])] };
  }
  if (value.picture !== undefined) return { picture: picture('background.picture', value.picture) };
  if (value.vellum !== undefined) return { vellum: value.vellum === true ? true : colour('background.vellum', value.vellum) };
  return fail('background has no colour, gradient, picture or vellum.');
}

/** Every picture `read` names, so a caller can count or stage them before anything is written. */
export function picturesOf(read: ReadLook): PictureSource[] {
  const background = read.background && 'picture' in read.background ? [read.background.picture] : [];
  const art = read.art ? [read.art.picture] : [];
  const over = read.over && read.over !== 'top' ? [read.over.mask] : [];
  const effects = (read.effects ?? []).flatMap((effect) => [effect.picture, ...(effect.animation ? [effect.animation] : [])]);
  return [...background, ...art, ...over, ...effects];
}

/** Stores every picture `read` names (`store`), each once, once none that should be still moves; the vault path of each, for `lookWithInput`. */
export async function storedPictures(read: ReadLook, store: (source: PictureSource) => Promise<string>): Promise<(source: PictureSource) => string> {
  await checkStills(picturesOf(read));
  const paths = new Map<PictureSource, string>();
  for (const source of picturesOf(read)) if (!paths.has(source)) paths.set(source, await store(source));
  return (source) => paths.get(source)!;
}

/**
 * `before` with `read` laid over it: a field `read` gives replaces it, `null` takes it away (`ring`, `background`
 * and `over`: none; an empty list of effects is kept, as none). `path` gives the vault path a picture is stored under (`storedPictures`). Undefined where the look holds nothing then.
 */
export function lookWithInput(before: TokenLook | undefined, read: ReadLook, path: (source: PictureSource) => string): TokenLook | undefined {
  const next: TokenLook = { ...before };
  const set = <K extends keyof TokenLook>(key: K, value: Read<TokenLook[K]>, nullMeans: 'none' | 'below'): void => {
    if (value === undefined) return;
    if (value === null && nullMeans === 'below') delete next[key];
    else next[key] = value as TokenLook[K];
  };
  set('ring', read.ring, 'none');
  set('colour', read.colour, 'below');
  const background = read.background;
  // Vellum is made from the token's art by the caller once the look is laid out (`apiVellum.ts`).
  set('background', background && 'picture' in background ? { picture: path(background.picture) } : background && 'vellum' in background ? vellumToMake(background.vellum) : background as Read<LookBackground>, 'none');
  set('art', read.art && { ...read.art, picture: path(read.art.picture) }, 'below');
  set('over', read.over === null || read.over === 'top' || read.over === undefined ? read.over : { mask: path(read.over.mask) }, 'none');
  // An empty list is a list: it takes the effects away, the library token's too; null goes back to them.
  set('effects', read.effects && read.effects.map(({ animation, ...effect }): LookEffect => ({ ...effect, picture: path(effect.picture), ...(animation && { animation: path(animation) }) })), 'below');
  return Object.keys(next).length > 0 ? next : undefined;
}

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    for (const each of Object.values(value)) deepFreeze(each);
    Object.freeze(value);
  }
  return value;
};

/** A stored look as plugins read it: its fields this version knows, copied and frozen; empty for none. */
export function lookSummary(look: TokenLook | undefined): LookSummary {
  if (!look) return Object.freeze({});
  const known = Object.fromEntries(Object.entries(look).filter(([key]) => FIELDS.has(key)));
  return deepFreeze(structuredClone(known) as LookSummary);
}
