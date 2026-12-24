import type { ComponentType } from 'react';
import type { App } from 'obsidian';

export interface CharacterNoteTabProps {
  readonly app: App;
  /** The character's note, which the tab stands beside. */
  readonly notePath: string;
  /** The far end of the tab row, for a control of the tab's own (portal it there); null until it is in the page. */
  readonly rowEnd: HTMLElement | null;
}

/**
 * A tab beside a character's note: what Atlas keeps of the character that the note does not hold.
 * Whoever owns such a thing registers its tab; a note that has any shows a tab bar with "Notes" first.
 */
export interface CharacterNoteTab {
  readonly id: string;
  /** Where it stands among the tabs, the lowest first; "Notes" stands before them all. */
  readonly order: number;
  label(): string;
  /** Whether the note at `notePath` has this tab. */
  shows(app: App, notePath: string): boolean;
  /** Calls `listener` whenever `shows` may answer otherwise; returns the way to stop. */
  onChange(app: App, listener: () => void): () => void;
  readonly Panel: ComponentType<CharacterNoteTabProps>;
}

const tabs = new Map<string, CharacterNoteTab>();
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of [...listeners]) listener();
}

/** Adds a tab to every character's note that has it; returns the way to take it off again. */
export function registerCharacterNoteTab(tab: CharacterNoteTab): () => void {
  tabs.set(tab.id, tab);
  changed();
  return () => {
    if (tabs.get(tab.id) === tab) tabs.delete(tab.id);
    changed();
  };
}

/** Every registered tab, in its order. */
export const characterNoteTabs = (): CharacterNoteTab[] => [...tabs.values()].sort((a, b) => a.order - b.order);

/** Calls `listener` whenever a tab was registered or taken off; returns the way to stop. */
export function onCharacterNoteTabs(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
