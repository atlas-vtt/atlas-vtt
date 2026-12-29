import { isErasures, type Erasures } from './erasures.ts';
import { parseAsset, parseVideoAsset, type AssetRef } from './asset.ts';
import { isRecord } from './shape.ts';

/**
 * A look's or a ring's name in a table of looks: random, given by the GM for as long as the look stays
 * the same, and naming nothing of the GM's (no ring's id or name, no path, no token).
 */
export const LOOK_NAME_PATTERN = /^[0-9a-f]{12}$/;
/** A ring that comes with Atlas, by its id: the page draws it from its own copy. */
export const BUILT_IN_RING_PATTERN = /^atlas:[a-z][a-z-]{0,31}$/;
/** Looks one table names at most; one past them is not read. */
export const MAX_LOOKS = 256;
/** Own rings one table names at most. */
export const MAX_SHARED_RINGS = 64;
/** Pictures one look draws in front of the token or behind it. */
export const MAX_LOOK_EFFECTS = 4;
/** The range of a ring's span, an effect's span and the art's scale, in token diameters. */
export const SHARED_LOOK_SCALE = { min: 0.5, max: 3 } as const;
/** The farthest the art's offset and a ring's opening lie from the centre, and the tallest a ring's picture is by its width. */
const MAX_REACH = 3;

const HEX_COLOUR = /^#[0-9a-f]{6}$/;

/** Where an own ring leaves the art visible, in its picture's half widths from its centre (`y` below it). */
export interface SharedOpening {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  /** With a `shape`: how far the whole opening reaches from that centre. */
  readonly reach?: number;
}

/** A ring of the GM's own, as players draw it: its pictures by hash. Built-in rings go by their id instead. */
export interface SharedRing {
  readonly picture: AssetRef;
  /** The moving picture (an image or a video) a page plays in the still's place where it can. */
  readonly animation?: AssetRef;
  /** For an opening that is no circle: laid over the ring's picture, opaque where the art shows. */
  readonly shape?: AssetRef;
  readonly opening: SharedOpening;
  /** The picture's height by its width. */
  readonly aspect: number;
  /** Its width in token diameters. */
  readonly span: number;
  /** Whether the token's colour (`SharedToken.ring.colour`) dyes it. */
  readonly recolours: boolean;
}

export type SharedLookBackground =
  | { readonly colour: string }
  | { readonly gradient: readonly [string, string] }
  | { readonly picture: AssetRef };

/** The art: a whole picture (`picture`) or the token's own art (`SharedToken.art`, without it), its longer side and offset in token diameters. */
export interface SharedLookArt {
  readonly picture?: AssetRef;
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/**
 * What of the art rises over the ring: a slice around the token's centre, open toward `at` (degrees clockwise from the
 * art's top) and `width` degrees wide, or what a painted mask over the art keeps. `top` is the upper half, as sent before slices.
 */
export type SharedLookOver = 'top' | { readonly at: number; readonly width: number; readonly erasures?: Erasures } | { readonly mask: AssetRef };

export interface SharedLookEffect {
  readonly picture: AssetRef;
  readonly animation?: AssetRef;
  readonly span: number;
  readonly at: 'behind' | 'front';
  /** The token's colour dyes it. */
  readonly tint?: true;
}

/**
 * A token's look as players draw it. Its colour is the token's own (`SharedToken.ring.colour`), so a
 * new colour changes the token alone. What is absent is drawn as Atlas always drew a token.
 */
export interface SharedLook {
  /** A built-in ring's id, a name in the table's `rings`, or null for none. */
  readonly ring: string | null;
  readonly background?: SharedLookBackground;
  readonly art?: SharedLookArt;
  readonly over?: SharedLookOver;
  /** Drawn with depth. Added later: an older page draws the look flat. */
  readonly depth?: true;
  /** Behind ones first. */
  readonly effects?: readonly SharedLookEffect[];
}

/**
 * The looks the tokens of one message wear, each once under its name, and the own rings they name. Added later:
 * an older page reads neither and draws each token's ring as `SharedToken.ring` says, Atlas's own or none.
 */
export interface SharedLooks {
  readonly rings?: Readonly<Record<string, SharedRing>>;
  readonly looks?: Readonly<Record<string, SharedLook>>;
  /**
   * The GM tells a token in its last look and art while it reads the next ones: one told without a look or art has none.
   * Without this a token is also told so for the moment of that read, and a page keeps what it showed a while. Added later.
   */
  readonly keeps?: true;
}

const isIn = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isScale = (value: unknown): value is number => isIn(value, SHARED_LOOK_SCALE.min, SHARED_LOOK_SCALE.max);
const isOffset = (value: unknown): value is number => isIn(value, -MAX_REACH, MAX_REACH);
const isPositive = (value: unknown): value is number => isIn(value, Number.MIN_VALUE, MAX_REACH);

/** A look's name where a token or a table names one, or undefined for none and for anything malformed. */
export const parseLookName = (value: unknown): string | undefined => (typeof value === 'string' && LOOK_NAME_PATTERN.test(value) ? value : undefined);

/**
 * A token's colour beside its look (`SharedToken.lookColour`), or undefined for none and for anything malformed: what
 * a look dyes takes it where the token has no ring to carry it.
 */
export const parseLookColour = (value: unknown): string | undefined => (typeof value === 'string' && HEX_COLOUR.test(value) ? value : undefined);

const oneFile = (ref: AssetRef | null): AssetRef | null => (ref === null || ref.tiles === true || ref.segments === true ? null : ref);
/** A still picture, one file. */
const parseStill = (value: unknown): AssetRef | null => oneFile(parseAsset(value));
/** A moving picture: an image (an animated one) or a video, one file. */
const parseMoving = (value: unknown): AssetRef | null => parseStill(value) ?? oneFile(parseVideoAsset(value));

/** An optional picture: absent stays absent; one that cannot be read is null, which costs what holds it. */
function optional<K extends string>(key: K, value: unknown, read: (value: unknown) => AssetRef | null): Partial<Record<K, AssetRef>> | null {
  if (value === undefined) return {};
  const ref = read(value);
  return ref === null ? null : ({ [key]: ref } as Record<K, AssetRef>);
}

function parseOpening(value: unknown): SharedOpening | null {
  if (!isRecord(value) || !isOffset(value.x) || !isOffset(value.y) || !isPositive(value.radius)) return null;
  if (value.reach !== undefined && !isPositive(value.reach)) return null;
  return { x: value.x, y: value.y, radius: value.radius, ...(value.reach !== undefined && { reach: value.reach }) };
}

function parseRing(value: unknown): SharedRing | null {
  if (!isRecord(value) || !isPositive(value.aspect) || !isScale(value.span) || typeof value.recolours !== 'boolean') return null;
  const picture = parseStill(value.picture);
  const opening = parseOpening(value.opening);
  const animation = optional('animation', value.animation, parseMoving);
  const shape = optional('shape', value.shape, parseStill);
  if (picture === null || opening === null || animation === null || shape === null) return null;
  return { picture, ...animation, ...shape, opening, aspect: value.aspect, span: value.span, recolours: value.recolours };
}

function parseBackground(value: unknown): SharedLookBackground | null {
  if (!isRecord(value)) return null;
  if (typeof value.colour === 'string') return HEX_COLOUR.test(value.colour) ? { colour: value.colour } : null;
  if (Array.isArray(value.gradient)) {
    const [from, to] = value.gradient as unknown[];
    return value.gradient.length === 2 && typeof from === 'string' && typeof to === 'string' && HEX_COLOUR.test(from) && HEX_COLOUR.test(to) ? { gradient: [from, to] } : null;
  }
  const picture = parseStill(value.picture);
  return picture === null ? null : { picture };
}

function parseArt(value: unknown): SharedLookArt | null {
  if (!isRecord(value) || !isScale(value.scale) || !isOffset(value.x) || !isOffset(value.y)) return null;
  const picture = optional('picture', value.picture, parseStill);
  return picture === null ? null : { ...picture, scale: value.scale, x: value.x, y: value.y };
}

function parseOver(value: unknown): SharedLookOver | null {
  if (value === 'top') return 'top';
  if (isRecord(value) && isIn(value.at, 0, 360) && isIn(value.width, 1, 360)) {
    const { at, width, erasures } = value;
    if (erasures === undefined) return { at, width };
    return isErasures(erasures) ? { at, width, erasures } : null;
  }
  const mask = isRecord(value) ? parseStill(value.mask) : null;
  return mask === null ? null : { mask };
}

function parseEffect(value: unknown): SharedLookEffect | null {
  if (!isRecord(value) || !isScale(value.span) || (value.at !== 'behind' && value.at !== 'front')) return null;
  if (value.tint !== undefined && value.tint !== true) return null;
  const picture = parseStill(value.picture);
  const animation = optional('animation', value.animation, parseMoving);
  if (picture === null || animation === null) return null;
  return { picture, ...animation, span: value.span, at: value.at, ...(value.tint === true && { tint: true as const }) };
}

/** Fields of a look that may be absent; one that is there and cannot be read costs the look. */
function parseParts(value: Record<string, unknown>): Omit<SharedLook, 'ring'> | null {
  const read = <T>(field: unknown, parse: (value: unknown) => T | null): T | null | undefined => (field === undefined ? undefined : parse(field));
  const background = read(value.background, parseBackground);
  const art = read(value.art, parseArt);
  const over = read(value.over, parseOver);
  const effects = read(value.effects, (list) => {
    if (!Array.isArray(list) || list.length > MAX_LOOK_EFFECTS) return null;
    const parsed = list.map(parseEffect);
    return parsed.every((effect): effect is SharedLookEffect => effect !== null) ? parsed : null;
  });
  const { depth } = value;
  if (depth !== undefined && depth !== true) return null;
  if (background === null || art === null || over === null || effects === null) return null;
  return { ...(background && { background }), ...(art && { art }), ...(over && { over }), ...(depth && { depth }), ...(effects && { effects }) };
}

function parseLook(value: unknown, rings: Readonly<Record<string, SharedRing>>): SharedLook | null {
  if (!isRecord(value)) return null;
  const { ring } = value;
  const known = ring === null || (typeof ring === 'string' && (BUILT_IN_RING_PATTERN.test(ring) || Object.hasOwn(rings, ring)));
  const parts = known ? parseParts(value) : null;
  return parts === null ? null : { ring: ring as string | null, ...parts };
}

/** Each entry of a table that `read` can read, under a name of its own, at most `max`: one that cannot be read is left out alone. */
function namedEntries<T>(value: unknown, max: number, read: (entry: unknown) => T | null): Record<string, T> {
  const entries: Record<string, T> = {};
  if (!isRecord(value)) return entries;
  for (const [name, entry] of Object.entries(value).slice(0, max)) {
    if (!LOOK_NAME_PATTERN.test(name)) continue;
    const parsed = read(entry);
    if (parsed !== null) entries[name] = parsed;
  }
  return entries;
}

/**
 * The table of looks a message carries beside its tokens, read strictly: a ring or a look that cannot be
 * read is left out, and with a ring the looks that name it, never the table or the tokens. Absent fields stay absent.
 */
export function parseLookTable(value: Record<string, unknown>): SharedLooks {
  const keeps = value.keeps === true ? { keeps: true as const } : {};
  if (value.looks === undefined) return keeps;
  const rings = namedEntries(value.rings, MAX_SHARED_RINGS, parseRing);
  const looks = namedEntries(value.looks, MAX_LOOKS, (look) => parseLook(look, rings));
  return { ...keeps, ...(Object.keys(rings).length > 0 && { rings }), looks };
}
