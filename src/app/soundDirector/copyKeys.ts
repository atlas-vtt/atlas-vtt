import { NOT_CONVERTED } from '../soundLibrary/soundConversion';
import { isPlayable } from './growingCopies';
import type { CopyEntry } from './copyEntries';

/** Which entries hold each sound key: the last one made or found for it, and every one that holds it. */
export class CopyKeys {
  private readonly last = new Map<string, CopyEntry>();
  private readonly lost = new Set<string>();
  /** Newest last: a row of a file without a record holds the key of the record's copy too. */
  private readonly holders = new Map<string, CopyEntry[]>();

  get(key: string): CopyEntry | undefined {
    return this.last.get(key);
  }

  /** A copy being made is known by its key before anything holds it. */
  making(key: string, entry: CopyEntry): void {
    this.last.set(key, entry);
  }

  hold(key: string, entry: CopyEntry): void {
    this.lost.delete(entry.recordId);
    this.last.set(key, entry);
    const held = (this.holders.get(key) ?? []).filter((one) => one !== entry && one.key === key);
    this.holders.set(key, [...held, entry]);
  }

  available(key: string): boolean {
    const entry = this.get(key);
    return entry?.key === key && (entry.audioPath !== null || (entry.growing !== null && isPlayable(entry.growing)));
  }

  /** A lookup just after a failed read may still see a stale file listing. */
  needsLookup(entry: CopyEntry): boolean {
    return this.lost.has(entry.recordId) && !entry.looking && entry.conversion.state !== 'converting';
  }

  forget(key: string): boolean {
    const entries = this.holders.get(key) ?? [];
    let changed = false;
    for (const entry of entries) {
      if (entry.key !== key) continue;
      this.lost.add(entry.recordId);
      entry.identity = null;
      entry.key = null;
      entry.measure = null;
      entry.peaks = null;
      entry.audioPath = null;
      entry.conversion = NOT_CONVERTED;
      changed = true;
    }
    return changed;
  }

  /** How the sound a key names goes over its length, as any copy of it said: the waveform is the copy's, read by the key the copy plays by. */
  peaksOf(key: string): Uint8Array<ArrayBuffer> | null {
    const held = [this.last.get(key), ...(this.holders.get(key) ?? []).toReversed()];
    return held.find((entry) => entry?.key === key && entry.peaks)?.peaks ?? null;
  }

  /** A failed read clears the key on every holder. The last entry may also be a copy still being made. */
  recoveryIds(key: string): string[] {
    const ids = (this.holders.get(key) ?? []).map((entry) => entry.recordId);
    const last = this.last.get(key);
    if (last) ids.push(last.recordId);
    return [...new Set(ids)];
  }

  /** Every record that holds a key, newest first. */
  recordIdsOf(key: string): string[] {
    const held = (this.holders.get(key) ?? []).filter((entry) => entry.key === key).map((entry) => entry.recordId);
    return [...new Set(held.reverse())];
  }
}
