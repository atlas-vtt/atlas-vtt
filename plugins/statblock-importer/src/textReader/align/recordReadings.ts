import type { BookLine, StatRecord } from '../../detect/detectTypes';
import { nameOf } from '../../detect/recordNames';
import type { ReadingRules, RecordReading } from './readingTypes';
import { readRecord } from './recordReading';

/** A record of `lines` read with `rules`, the rest of its name line read as its own. */
export function readOwnRecord(lines: readonly BookLine[], record: StatRecord, rules: ReadingRules): RecordReading {
  return readRecord(lines, record, rules, nameOf(lines, record.nameLines, new Set()).rest);
}

/**
 * The readings of one Book's records, each kept by the rules it was read with: a record's reading
 * depends on the Book's lines, the record and the rules alone, so a record read again with equal
 * rules (a kind ranked again after teaching changed one of its records) is read once.
 */
export class RecordReadings {
  private readonly kept = new WeakMap<StatRecord, Map<string, RecordReading>>();
  private readonly keys = new WeakMap<ReadingRules, string>();

  constructor(readonly lines: readonly BookLine[]) {}

  read(record: StatRecord, rules: ReadingRules): RecordReading {
    const key = this.keyOf(rules);
    let own = this.kept.get(record);
    if (!own) {
      own = new Map<string, RecordReading>();
      this.kept.set(record, own);
    }
    const known = own.get(key);
    if (known) return known;
    const reading = readOwnRecord(this.lines, record, rules);
    own.set(key, reading);
    return reading;
  }

  private keyOf(rules: ReadingRules): string {
    const known = this.keys.get(rules);
    if (known !== undefined) return known;
    const every = {
      labels: [...rules.labels],
      beside: [...rules.beside],
      side: rules.side,
      labelInks: [...rules.labelInks],
      entryLook: rules.entryLook,
      scoreLabels: [...rules.scoreLabels],
      orderLabels: [...rules.orderLabels ?? []],
    } satisfies Record<keyof ReadingRules, unknown>;
    const key = JSON.stringify(every);
    this.keys.set(rules, key);
    return key;
  }
}
