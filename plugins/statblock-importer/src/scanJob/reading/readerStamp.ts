import { isPlainRecord } from '../../atlasModel/statblocks/values/fieldValueOf';
import type { ReaderStamp } from './statblockReader';

/**
 * A kept reading's stamp, compared and read back. Stamps kept before the reader that really read a
 * Book stamped it mean what they meant then: one naming no reader is the scan reader's, and the text
 * reader of that time wrote both readers' versions as one (1000 × text + scan), since it handed every
 * Book no layout fitted to the scan reader; a stopped reading under it was always that scan reader's.
 */

/** Versions the text reader wrote at or above this held the scan reader's below it. */
const BOTH_VERSIONS = 1000;

const isVersion = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

const textVersionOf = (stamp: ReaderStamp): number | undefined => (stamp.reader === 'scan' ? stamp.textVersion : undefined);

export function sameStamp(a: ReaderStamp, b: ReaderStamp): boolean {
  return a.reader === b.reader && a.version === b.version && textVersionOf(a) === textVersionOf(b);
}

/** A stamp read back from a kept reading that stopped before its end (`partial`) or not; `null` for anything else. */
export function stampOf(value: unknown, partial: boolean): ReaderStamp | null {
  if (!isPlainRecord(value) || !isVersion(value.version)) return null;
  const { version, textVersion } = value;
  if (value.reader === 'scan') {
    if (textVersion === undefined) return { reader: 'scan', version };
    return isVersion(textVersion) ? { reader: 'scan', version, textVersion } : null;
  }
  if (value.reader === 'text') {
    if (version < BOTH_VERSIONS) return { reader: 'text', version };
    const text = Math.floor(version / BOTH_VERSIONS);
    return partial ? { reader: 'scan', version: version % BOTH_VERSIONS, textVersion: text } : { reader: 'text', version: text };
  }
  return typeof value.templateId === 'string' ? { reader: 'scan', version } : null;
}
