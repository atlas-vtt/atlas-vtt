import type { AssetStoring } from '../assets/assetUses.ts';
import type { LinkedNote } from '../../protocol/index.ts';

/** A note, or a heading of one, that a link leads to. */
export interface NotePlace {
  readonly path: string;
  /** The heading as the link writes it; null for the whole note. */
  readonly heading: string | null;
}

/** A note as a player reads it: what is sent of it, and where its links lead, by the target its text now writes each with. */
export interface LinkedReading {
  readonly note: LinkedNote;
  readonly links: ReadonlyMap<string, NotePlace>;
  /** Its whole text, of which `note` may carry the opening alone. */
  readonly text: string;
}

/** How the books find and read the notes links lead to. */
export interface NoteLinkGate {
  /** Where a link written as `target` in the note at `source` ('' for a text of no note) leads; null where no note players may read lies there, whether there is one or not. */
  placeOf(target: string, source: string): NotePlace | null;
  /** The note at a place as players read it now; null where it is gone or is not one they may read now. */
  read(place: NotePlace, stored: AssetStoring | undefined): Promise<LinkedReading | null>;
  /** Calls `listener` whenever a link may lead elsewhere or the folders the GM opened changed; returns what stops it. */
  onChange(listener: () => void): () => void;
  /** This gate with the folders the GM opens now, whatever is opened or closed after: a table that ends saves its books once its campaign is played no longer. */
  held?(): NoteLinkGate;
}

let gate: NoteLinkGate | null = null;
const listeners = new Set<() => void>();
let stopGate: (() => void) | null = null;

const tell = (): void => {
  for (const listener of [...listeners]) listener();
};

/** Names who follows the links of players' texts: Atlas, over the vault. Without a gate no link opens a note. */
export function setNoteLinkGate(next: NoteLinkGate | null): void {
  stopGate?.();
  stopGate = null;
  gate = next;
  if (gate !== null && listeners.size > 0) stopGate = gate.onChange(tell);
  tell();
}

/** The gate set now, for the players' books. */
export const gatedNoteLinks: NoteLinkGate = {
  placeOf: (target, source) => gate?.placeOf(target, source) ?? null,
  read: async (place, stored) => (gate === null ? null : gate.read(place, stored)),
  onChange: (listener) => {
    listeners.add(listener);
    if (gate !== null && stopGate === null) stopGate = gate.onChange(tell);
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      stopGate?.();
      stopGate = null;
    };
  },
  held: () => gate?.held?.() ?? gatedNoteLinks,
};
