import type { GmMessage } from '../../protocol/index.ts';
import { sharedEntry, type FoundLogEntry } from '../log/logEntries.ts';

/**
 * The found notes the log shows no line of, each with the players handed it: a note goes only to a player who opens its pin (marked `quiet`, so their page reads it without
 * a line), and so does every change of it. A page from before `quiet` shows its own player a line of what they opened.
 */
export class NotesApart {
  private readonly notes = new Map<string, { entry: FoundLogEntry; readonly readers: Set<string> }>();

  constructor(private readonly send: (body: GmMessage, to: string) => void) {}

  entries(): FoundLogEntry[] {
    return [...this.notes.values()].map(({ entry }) => entry);
  }

  /** The notes a player was handed. */
  readBy(player: string): string[] {
    return [...this.notes].filter(([, { readers }]) => readers.has(player)).map(([id]) => id);
  }

  /** Hands a note to a player who opened its pin. */
  hand(entry: FoundLogEntry, to: string): void {
    const readers = this.notes.get(entry.id)?.readers ?? new Set<string>();
    readers.add(to);
    this.notes.set(entry.id, { entry, readers });
    this.tell(entry, to);
  }

  /** A changed note, to everyone handed it. */
  revise(entry: FoundLogEntry): void {
    const note = this.notes.get(entry.id);
    if (note === undefined) return;
    note.entry = entry;
    for (const reader of note.readers) this.tell(entry, reader);
  }

  private tell(entry: FoundLogEntry, to: string): void {
    const shared = sharedEntry(entry);
    if (shared.kind === 'found') this.send({ t: 'log-entry', entry: { ...shared, quiet: true } }, to);
  }
}
