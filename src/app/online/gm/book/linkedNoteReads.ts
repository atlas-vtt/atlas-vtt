import type { AssetStoring } from '../assets/assetUses.ts';
import type { Timers } from '../companionTimers.ts';
import type { LinkedReading, NoteLinkGate, NotePlace } from './noteLinkGate.ts';
import { keyOf, readLinked } from './NoteLinks.ts';

/** How long reads go on in one stretch before the main thread is let go of for a moment. */
const STRETCH_MS = 8;

export interface LinkedNoteReadsPorts extends Timers {
  readonly gate: NoteLinkGate;
  /** How the files the notes show are stored for players; without it they show none. */
  readonly stored?: AssetStoring | undefined;
}

/**
 * The notes links lead to as players read them (`NoteLinkGate.read`), read once for every player's saved
 * book and kept until the gate says a link may lead elsewhere or a note reads otherwise. Reads go one after
 * the other, and after every few milliseconds of them the main thread is let go of, so a vault of many
 * linked notes never holds it up.
 */
export class LinkedNoteReads {
  private readings = new Map<string, Promise<LinkedReading | null>>();
  private tail: Promise<unknown> = Promise.resolve();
  /** When the current stretch of reads began, and when the last read was done: a stretch goes on while one read follows another. */
  private stretch = -Infinity;
  private lastDone = -Infinity;
  private gate: NoteLinkGate;
  private stopGate: (() => void) | null = null;
  /** The gate's changes counted: what was read before the last one may read otherwise now. */
  changes = 0;

  constructor(private readonly ports: LinkedNoteReadsPorts) {
    this.gate = ports.gate;
  }

  start(): void {
    this.stopGate ??= this.gate.onChange(() => {
      this.readings = new Map();
      this.changes += 1;
    });
  }

  /** From here on the notes are read as the folders stand now (`NoteLinkGate.held`); what was read stays. */
  hold(): void {
    this.gate = this.gate.held?.() ?? this.gate;
    this.stopGate?.();
    this.stopGate = null;
    this.start();
  }

  stop(): void {
    this.stopGate?.();
    this.stopGate = null;
    this.readings = new Map();
  }

  /** The note at `place` as players read it now; null where it is gone or not one they may read, and where it was not read since it changed and `goOn` no longer holds. */
  read(place: NotePlace, goOn: () => boolean = () => true): Promise<LinkedReading | null> {
    const key = keyOf(place);
    let reading = this.readings.get(key);
    if (reading === undefined) {
      if (!goOn()) return Promise.resolve(null);
      reading = this.after(place);
      this.readings.set(key, reading);
    }
    return reading;
  }

  private after(place: NotePlace): Promise<LinkedReading | null> {
    const turn = this.tail.then(async () => {
      await this.breathe();
      const reading = await readLinked(this.gate, place, this.ports.stored);
      this.lastDone = this.ports.now();
      return reading;
    });
    this.tail = turn;
    return turn;
  }

  /** Lets go of the main thread for a moment once reads went on one after the other for a stretch. */
  private async breathe(): Promise<void> {
    const now = this.ports.now();
    if (now - this.lastDone > STRETCH_MS) this.stretch = now;
    if (now - this.stretch < STRETCH_MS) return;
    await new Promise<void>((resolve) => this.ports.setTimer(resolve, 0));
    this.stretch = this.ports.now();
  }
}
