import type { BookStatblock } from '../../protocol/index.ts';
import type { ResourceDefinition, ResourceValue } from '../../../resources/resourceTypes';
import type { ResolvedStatblock } from '../../../statblocks/model/resolvedTypes';
import type { FieldValue } from '../../../statblocks/model/templateTypes';
import { deepEqual } from '../../../statblocks/notes/listIdentity';
import { readField, type FieldRead, type KeyedField } from '../../../statblocks/values/fieldValues';
import { withCommentsKept } from './playerAccess.ts';
import { drawnStatblock, statblockSheet, type DrawnStatblock } from './statblockSheet.ts';
import type { AssetStoring } from '../assets/assetUses.ts';

/**
 * A value this GM side wrote into a note: the key it stands under now, the keys it was taken from,
 * and the value (undefined: deleted). `readsBack` says whether the note, as read, holds the write
 * where it may hold more than this side knew of (an entry added to a list the GM changed meanwhile);
 * unset, it holds the write where it reads exactly `value`.
 */
export interface WrittenValue {
  readonly key: string;
  readonly cleared: readonly string[];
  readonly value: FieldValue | undefined;
  readonly readsBack?: (stored: FieldValue | undefined) => boolean;
}

export interface StatblockSheetPorts {
  read(path: string): Promise<ResolvedStatblock | null>;
  now(): number;
  /** The width of the GM's statblock panel, which the cards are laid out at; unset, a default. */
  panelWidth?(): number | undefined;
  /** How players are handed the whole texts a statblock names; without it they get each text's opening alone. */
  readonly stored?: AssetStoring | undefined;
  /** The text a link in an ability's name of the note at `path` names (`readLink`); unset, links are not followed. */
  readLink?(path: string, link: string): Promise<string | null>;
  /** The note at `path` was read or its statblock drawn anew: the books of its characters are looked at again. */
  changed(path: string): void;
}

/** How long a written value counts after its write was taken, should the note never read it back (someone else changed it since). */
export const WRITTEN_MS = 10_000;

interface Held extends WrittenValue {
  /** When its write was taken; null while it is under way. */
  settledAt: number | null;
}

/** One character's drawing of a note: the note and inputs it was asked for, and the statblock once it is drawn. */
interface Drawing {
  readonly source: ResolvedStatblock;
  readonly inputs: string;
  drawn: DrawnStatblock | undefined;
}

interface Entry {
  /** The note as last read; null where it defines no statblock, undefined before it was read. */
  resolved: ResolvedStatblock | null | undefined;
  reading: boolean;
  stale: boolean;
  /** How many changes from outside this GM side's own writes were heard, and how many of them a finished read has taken in. */
  doubted: number;
  trusted: number;
  readonly written: Map<string, Held>;
  /** The note as last read with what was written since, and as its player may change it (`withCommentsKept`): what is drawn and checked. */
  source: ResolvedStatblock | null | undefined;
  /** The drawing last asked for by each character whose statblock the note is, by the character's key. */
  readonly drawings: Map<string, Drawing>;
}

/** What a player without a statblock is sent. */
export const NO_STATBLOCK: DrawnStatblock = { statblock: null, texts: [] };

/** The note's record with the values written into it since it was read (writes taken, not those under way). */
function withWritten(resolved: ResolvedStatblock, written: ReadonlyMap<string, Held>): ResolvedStatblock {
  const taken = [...written.values()].filter((held) => held.settledAt !== null);
  if (taken.length === 0) return resolved;
  const fields: Record<string, unknown> = { ...resolved.fields };
  for (const { key, cleared, value } of taken) {
    for (const old of cleared) delete fields[old];
    if (value === undefined) delete fields[key];
    else fields[key] = value;
  }
  return { ...resolved, fields };
}

/**
 * The statblocks of the characters' notes, as their players are sent them: each note read through
 * Atlas's resolver once and again only when it may read otherwise (`forget`), each drawn once for
 * every character whose statblock it is, with the resources that character's token holds, so the
 * books' poll costs a lookup. Characters that share a note (two tokens linking one statblock) each
 * keep their own drawing: with one drawing per note each would throw the other's away, and every
 * finished drawing has the books ask for both again, without end. Edits are checked against
 * what the note holds with the values this GM side is writing or wrote and has not seen read back
 * yet, so a player's second quick edit names what the first one wrote; a value is drawn once its
 * write was taken, so the statblock that answers an edit shows it before the note reads it back.
 * A written value counts until the note reads it, its write was refused, or `WRITTEN_MS` after it
 * was taken.
 */
export class StatblockSheets {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly ports: StatblockSheetPorts) {}

  /** The drawn statblock of a note for one character (by key) and these resources; undefined while it is read or drawn, so nothing older is sent for it. */
  drawn(path: string, character: string, definitions: readonly ResourceDefinition[], resources: Readonly<Record<string, ResourceValue>> | undefined): DrawnStatblock | undefined {
    const entry = this.entry(path);
    const source = this.source(entry);
    if (source === undefined) return undefined;
    if (source === null) return NO_STATBLOCK;
    const panelWidth = this.ports.panelWidth?.();
    const inputs = JSON.stringify([definitions, resources ?? null, panelWidth ?? null]);
    const last = entry.drawings.get(character);
    if (last?.source === source && last.inputs === inputs) return last.drawn;
    // Drawings of the note as it read before answer nobody any more, those of characters that left it included.
    for (const [key, drawing] of entry.drawings) if (drawing.source !== source) entry.drawings.delete(key);
    const asked: Drawing = { source, inputs, drawn: undefined };
    entry.drawings.set(character, asked);
    const readLink = this.ports.readLink?.bind(this.ports);
    void drawnStatblock({
      resolved: source, definitions, resources,
      ...(panelWidth !== undefined && { panelWidth }),
      ...(readLink !== undefined && { readLink: (link: string) => readLink(path, link) }),
    }, this.ports.stored).then((drawn) => {
      if (entry.drawings.get(character) !== asked || this.entries.get(path) !== entry) return;
      asked.drawn = drawn;
      this.ports.changed(path);
    }, (error: unknown) => console.error('[Atlas] Drawing a player\'s statblock failed:', error));
    return undefined;
  }

  /** The statblock of a note as its player gets it now, at once: the one drawn, or while that is on its way one without the texts it takes a while to fetch. Null for none. */
  sheet(path: string, character: string, definitions: readonly ResourceDefinition[], resources: Readonly<Record<string, ResourceValue>> | undefined): BookStatblock | null {
    const source = this.resolved(path);
    if (source === undefined || source === null) return null;
    const last = this.entries.get(path)?.drawings.get(character);
    return last?.source === source && last.drawn !== undefined ? last.drawn.statblock : statblockSheet({ resolved: source, definitions, resources });
  }

  /** The note as it is drawn now (what was written since it was read included), undefined before it was read. */
  resolved(path: string): ResolvedStatblock | null | undefined {
    const entry = this.entries.get(path);
    return entry === undefined ? undefined : this.source(entry);
  }

  /** What a note holds of a field now: what was written and not read back yet, else the note as read. */
  read(path: string, field: KeyedField): FieldRead | undefined {
    const entry = this.entries.get(path);
    const held = entry?.written.get(field.key);
    if (held !== undefined && this.counts(held)) return { value: held.value, key: field.key, viaFormerKey: false };
    const fields = entry?.resolved?.fields;
    return fields === undefined ? undefined : storedRead(fields, field);
  }

  /** Values about to be written: they count from now on. */
  hold(path: string, values: readonly WrittenValue[]): void {
    const entry = this.entry(path);
    for (const value of values) entry.written.set(value.key, { ...value, settledAt: null });
  }

  /** The write of these values was taken. */
  settle(path: string, values: readonly WrittenValue[]): void {
    const entry = this.entries.get(path);
    for (const value of values) {
      const held = entry?.written.get(value.key);
      if (held !== undefined && held.value === value.value) held.settledAt = this.ports.now();
    }
    if (entry !== undefined) entry.source = undefined;
  }

  /** A write into the note was refused: nothing written is assumed of it any more. */
  drop(path: string): void {
    const entry = this.entries.get(path);
    if (entry === undefined || entry.written.size === 0) return;
    entry.written.clear();
    entry.source = undefined;
  }

  /**
   * A note may read otherwise (every note for null): it is read again when next asked for. Until
   * that read is done no edit is checked against it (`checkable`), unless this note alone changed
   * while values this GM side wrote into it are not read back yet: that is taken as the write
   * coming back, so a player's quick second edit still lands. A change of every note (a template)
   * is never taken so.
   */
  forget(path: string | null): void {
    for (const [held, entry] of this.entries) {
      if (path !== null && held !== path) continue;
      entry.stale = true;
      if (path === null || entry.written.size === 0) entry.doubted += 1;
    }
  }

  /** Whether an edit of the note may be checked now: it was read, and no change from outside came since that a finished read has not taken in. */
  checkable(path: string): boolean {
    const entry = this.entries.get(path);
    return entry !== undefined && entry.resolved !== undefined && entry.trusted === entry.doubted;
  }

  /** Whether a write into the note is under way: what the note holds then, nobody was shown. */
  isWriting(path: string): boolean {
    return [...this.entries.get(path)?.written.values() ?? []].some((held) => held.settledAt === null);
  }

  /** Notes no character names any more are dropped. */
  retain(paths: ReadonlySet<string>): void {
    for (const path of [...this.entries.keys()]) if (!paths.has(path)) this.entries.delete(path);
  }

  private entry(path: string): Entry {
    let entry = this.entries.get(path);
    if (entry === undefined) {
      entry = { resolved: undefined, reading: false, stale: false, doubted: 0, trusted: 0, written: new Map(), source: undefined, drawings: new Map() };
      this.entries.set(path, entry);
    }
    this.readIfStale(path, entry);
    return entry;
  }

  private readIfStale(path: string, entry: Entry): void {
    if (entry.reading || (!entry.stale && entry.resolved !== undefined)) return;
    entry.reading = true;
    entry.stale = false;
    const doubted = entry.doubted;
    const read = this.ports.read(path).catch((error: unknown): null => {
      console.error('[Atlas] Reading a player\'s statblock failed:', error);
      return null;
    });
    void read.then((resolved) => {
      entry.reading = false;
      if (this.entries.get(path) !== entry) return;
      entry.resolved = resolved;
      entry.trusted = doubted;
      entry.source = undefined;
      this.readBack(entry);
      this.ports.changed(path);
    });
  }

  /** Written values the note now reads as written no longer need holding. */
  private readBack(entry: Entry): void {
    const fields = entry.resolved?.fields;
    if (fields === undefined) return;
    for (const [key, held] of [...entry.written]) {
      const stored = storedRead(fields, { key }).value;
      if (held.readsBack === undefined ? deepEqual(stored, held.value) : held.readsBack(stored)) entry.written.delete(key);
    }
  }

  private counts(held: Held): boolean {
    return held.settledAt === null || this.ports.now() - held.settledAt < WRITTEN_MS;
  }

  private source(entry: Entry): ResolvedStatblock | null | undefined {
    for (const [key, held] of [...entry.written]) {
      if (this.counts(held)) continue;
      entry.written.delete(key);
      entry.source = undefined;
    }
    if (entry.resolved === undefined || entry.resolved === null) return entry.resolved;
    entry.source ??= withCommentsKept(withWritten(entry.resolved, entry.written));
    return entry.source;
  }
}

/**
 * A field as the note stores it: the resolver gives a renamed field's value under its current key
 * too, so a value read there that a former key holds as the same value is the former key's.
 */
export function storedRead(fields: Readonly<Record<string, unknown>>, field: KeyedField): FieldRead {
  const read = readField(fields, field);
  if (read.value === undefined) return read;
  const former = field.formerKeys?.find((key) => Object.hasOwn(fields, key) && fields[key] === fields[field.key]);
  return former === undefined ? read : { ...read, key: former, viaFormerKey: true };
}
