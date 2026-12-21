import type { FiveEFields, ScanFlag } from '../scanTypes';

/** Some fields of a statblock with the doubts their reading left. */
export interface PartialReading {
  readonly fields: FiveEFields;
  readonly flags: readonly ScanFlag[];
}
