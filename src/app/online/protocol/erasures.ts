/** Each stroke is a radius followed by x, y pairs from the art's centre, in ten-thousandths of its longer side. */
export type Erasures = number[][];
export const ART_UNITS = 10000;
export const MAX_ERASURE_VALUES = 8192;

export function isErasures(value: unknown): value is Erasures {
  if (!Array.isArray(value)) return false;
  let left = MAX_ERASURE_VALUES;
  for (const stroke of value) {
    if (!Array.isArray(stroke) || stroke.length < 3 || stroke.length % 2 !== 1 || stroke.length > left) return false;
    if (!stroke.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= ART_UNITS) || stroke[0] <= 0) return false;
    left -= stroke.length;
  }
  return true;
}
