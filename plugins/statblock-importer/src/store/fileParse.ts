import type { Rect } from '../geometry/rect';

/** The parts every kept file is made of, read back as untrusted data: each is `null` where it is not what it should be. Pure. */

export const isString = (value: unknown): value is string => typeof value === 'string';
export const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function rectOf(value: unknown): Rect | null {
  const items: unknown = value;
  if (!Array.isArray(items) || items.length !== 4) return null;
  const [x0, y0, x1, y1] = items.map((item: unknown) => item);
  return isNumber(x0) && isNumber(y0) && isNumber(x1) && isNumber(y1) ? [x0, y0, x1, y1] : null;
}

/** Every item of `value` read by `read`, or `null` where one is not what it should be. */
export function listOf<T>(value: unknown, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(read);
  return items.every((item): item is T => item !== null) ? items : null;
}
