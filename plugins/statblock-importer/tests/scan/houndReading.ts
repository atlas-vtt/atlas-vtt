import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import type { FiveEFields, ReadContext } from '../../src/scan/scanTypes';
import { houndWith, readLookedAt, type HoundParts, type LookAnswer } from './syntheticBox';

/**
 * Reading the hand-written statblock of `syntheticBox.ts` in the statblock tests: each test writes
 * the lines it is about into an otherwise clean statblock and holds what the reading gives, the
 * values, the doubts and the places it wants a second look at. Second looks are answered by what
 * was read at their place.
 */

/** The page names the hound in plain text, so its name is sure and no look is wanted at it. */
export const PAGE: ReadContext = { pageWords: new Map([['marsh', 2], ['hound', 3]]) };

export function read(parts: Partial<HoundParts>, context: ReadContext = PAGE): { fields: FiveEFields; flags: string[] } {
  const { fields, flags } = readStatblock([houndWith(parts)], context);
  return { fields, flags };
}

/** The statblock read again with second looks that read `looks[what was read there]`, nothing elsewhere. */
export function looked(parts: Partial<HoundParts>, looks: Readonly<Record<string, string>>, context: ReadContext = PAGE): { fields: FiveEFields; flags: string[]; asked: string[] } {
  const answer: LookAnswer = ({ read: there }) => looks[there] ?? '';
  const { fields, flags, asked } = readLookedAt([houndWith(parts)], answer, context);
  return { fields, flags, asked: asked.map((each) => each.read) };
}

/** The values of these keys a reading holds, with its doubts. */
export function pick<Key extends keyof FiveEFields>(reading: { fields: FiveEFields; flags: string[] }, ...keys: Key[]): { fields: Pick<FiveEFields, Key>; flags: string[] } {
  return { fields: Object.fromEntries(keys.flatMap((key) => (reading.fields[key] === undefined ? [] : [[key, reading.fields[key]]]))) as Pick<FiveEFields, Key>, flags: reading.flags };
}
