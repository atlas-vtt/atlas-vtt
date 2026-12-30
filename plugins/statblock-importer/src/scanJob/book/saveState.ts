import type { BookDraft } from './bookDraft';
import { importList } from './importList';

/** "Not saved yet", "Saved", or "Changes since saving". */
export type SaveState = 'unsaved' | 'saved' | 'changed';

/** Whether a save has written anything of the book that is still recorded (an undone save has not). */
export function hasSaved(draft: Pick<BookDraft, 'saved' | 'library'>): boolean {
  return draft.library.length > 0 || draft.saved.some((file) => file.of.kind !== 'template');
}

/** Whether something of the book waits for an import after one. Pure. */
export function saveStateOf(draft: BookDraft): SaveState {
  if (!hasSaved(draft)) return 'unsaved';
  const { statblocks, tokens } = importList(draft);
  return statblocks.length + tokens.length === 0 ? 'saved' : 'changed';
}
