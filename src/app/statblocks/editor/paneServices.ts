import type { App } from 'obsidian';
import { NoteFieldWriter, type WriteOutcome } from '../notes/NoteFieldWriter';
import { NoteSource } from '../notes/noteSource';
import type { NotePatch } from '../notes/patchTypes';

/** What the pane reads its note's values from and writes them through: one source and one writer per app. */
export interface PaneServices {
  source: Pick<NoteSource, 'read' | 'watch'>;
  writer: Pick<NoteFieldWriter, 'write' | 'flush' | 'undo' | 'redo' | 'registerPending'>;
}

/** What an edit's write comes back with: the patches whose base no longer held, and why nothing was written. */
export type ValueWriteOutcome = Pick<WriteOutcome, 'conflicts' | 'problem'>;

/** Where the card's edits go: the pane's note through its writer, or the values a sheet holds in memory. */
export type ValueWriter = (patches: readonly NotePatch[]) => Promise<ValueWriteOutcome>;

/** The app's note source and writer. */
export function appPaneServices(app: App): PaneServices {
  return { source: NoteSource.forApp(app), writer: NoteFieldWriter.forApp(app) };
}
