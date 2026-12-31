import { isErasures } from '../online/protocol/erasures';
import { isRecord } from '../utils/guards';
import { isHexColor } from '../utils/hexColor';
import type { LookArt, LookBackground, LookEffect, LookOver, Ring, RingOpening, TokenLook } from './lookTypes';

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isSize = (value: unknown): value is number => isNumber(value) && value > 0;

/** A picture beside a ring's file: a file name in its folder, never a way out of it and never a ring's own file. */
const isBesideRing = (value: unknown): value is string =>
  isText(value) && !/[/\\]/.test(value) && value !== '.' && value !== '..' && !value.toLowerCase().endsWith('.json');

function isBackground(value: unknown): value is LookBackground | null {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  if ('colour' in value) return isHexColor(value.colour);
  if ('gradient' in value) return Array.isArray(value.gradient) && value.gradient.length === 2 && value.gradient.every(isHexColor);
  return isText(value.picture);
}

const isArt = (value: unknown): value is LookArt =>
  isRecord(value) && isText(value.picture) && isSize(value.scale) && isNumber(value.x) && isNumber(value.y);

const isOver = (value: unknown): value is LookOver | null => value === null || value === 'top'
  || (isRecord(value) && (isText(value.mask) || (isNumber(value.at) && isNumber(value.width) && (value.erasures === undefined || isErasures(value.erasures)))));

const isEffect = (value: unknown): value is LookEffect =>
  isRecord(value) && isText(value.picture) && isSize(value.span) && (value.at === 'behind' || value.at === 'front')
  && (value.animation === undefined || isText(value.animation)) && (value.tint === undefined || typeof value.tint === 'boolean');

/** The fields of a look and whether a stored value of each is one this version can draw. */
const LOOK_FIELDS: Readonly<Record<keyof TokenLook, (value: unknown) => boolean>> = {
  ring: (value) => value === null || isText(value),
  colour: isHexColor,
  background: isBackground,
  art: isArt,
  over: isOver,
  depth: (value) => typeof value === 'boolean',
  effects: Array.isArray,
};

/**
 * A stored look as this version reads it: a field it cannot use is left out, a field it does not
 * know is kept for the newer Atlas that wrote it, and a look nothing was left out of is the stored
 * object itself, so a file read and written again stays as it was. Effects it cannot draw leave the
 * list. Undefined when `value` is no look at all.
 */
export function readTokenLook(value: unknown): TokenLook | undefined {
  if (!isRecord(value)) return undefined;
  const effects = Array.isArray(value.effects) && !value.effects.every(isEffect) ? value.effects.filter(isEffect) : null;
  const bad = Object.entries(LOOK_FIELDS).filter(([key, fits]) => key in value && !fits(value[key])).map(([key]) => key);
  if (bad.length === 0 && effects === null) return value;
  const read: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (bad.includes(key)) continue;
    read[key] = key === 'effects' && effects !== null ? effects : field;
  }
  return read;
}

/** Where a ring whose opening cannot be read shows the art: a round opening in its middle. */
const CENTRED_OPENING: RingOpening = { x: 0, y: 0, radius: 0.8 };

const readOpening = (value: unknown): RingOpening =>
  isRecord(value) && isNumber(value.x) && isNumber(value.y) && isSize(value.radius) ? { x: value.x, y: value.y, radius: value.radius, ...(isSize(value.reach) && { reach: value.reach }) } : CENTRED_OPENING;

/**
 * A ring as a ring file holds it, or null when it names no id or no picture: nothing could be shown.
 * A field it cannot use reads as its default (a name as the id, a round opening, span 1, recoloured)
 * or is left out; fields it does not know stay with the file.
 */
export function readRing(value: unknown): Ring | null {
  if (!isRecord(value) || !isText(value.id) || !isBesideRing(value.picture)) return null;
  const optional = (key: 'animation' | 'background' | 'shape', check: (field: unknown) => boolean): Partial<Ring> => (check(value[key]) ? { [key]: value[key] as string } : {});
  const text = (key: 'source' | 'author' | 'licence'): Partial<Ring> => (isText(value[key]) ? { [key]: value[key] } : {});
  return {
    id: value.id,
    name: isText(value.name) ? value.name : value.id,
    ...(Array.isArray(value.tags) && { tags: value.tags.filter(isText) }),
    picture: value.picture,
    ...optional('animation', isBesideRing),
    ...(isSize(value.aspect) && { aspect: value.aspect }),
    opening: readOpening(value.opening),
    ...optional('shape', isBesideRing),
    span: isSize(value.span) ? value.span : 1,
    colouring: value.colouring === 'none' ? 'none' : 'recolour',
    ...optional('background', isBesideRing),
    ...text('source'),
    ...text('author'),
    ...text('licence'),
  };
}

/**
 * A token, library or placed, with its stored look read (`readTokenLook`): itself where it holds none
 * or one that reads whole, so a file read and written again stays as it was.
 */
export function withReadLook<T extends object>(token: T): T {
  if (!('look' in token)) return token;
  const stored = (token as { look?: unknown }).look;
  const look = readTokenLook(stored);
  if (look === stored) return token;
  const { look: _dropped, ...rest } = token as T & { look?: unknown };
  return (look === undefined ? rest : { ...rest, look }) as T;
}
