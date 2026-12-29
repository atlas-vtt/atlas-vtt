import { textFingerprint } from '../fingerprint';
import { inSaveScope, type BookDraft } from './bookDraft';
import { printedParts } from './printedParts';

/**
 * Whether a book's last save still holds: a fingerprint of what a save is made from (the statblocks
 * it writes, the tokens, where they go and with which template), so a page turned or a statblock
 * left out of the save changes nothing. Pure.
 */

/** "Not saved yet", "Saved", or "Changes since saving". */
export type SaveState = 'unsaved' | 'saved' | 'changed';

export function savedContent(draft: BookDraft): string {
  const statblocks = draft.statblocks
    .filter((statblock) => inSaveScope(statblock, draft.saveScope))
    .map((statblock) => [statblock.id, statblock.fields, statblock.art, statblock.templateId, ...(draft.schema && !draft.noPrints ? [printedParts(statblock)] : [])]);
  const tokens = draft.tokens.map((token) => [token.id, token.name, token.crop]);
  return textFingerprint(JSON.stringify([draft.templateId, draft.createMode, draft.folder, draft.collectionId, draft.saveScope, statblocks, tokens]));
}

/** Whether a save has written anything of the book that is still recorded (an undone save has not). */
export function hasSaved(draft: Pick<BookDraft, 'saved' | 'library'>): boolean {
  return draft.library.length > 0 || draft.saved.some((file) => file.of.kind !== 'template');
}

export function saveStateOf(draft: BookDraft): SaveState {
  if (!hasSaved(draft)) return 'unsaved';
  return draft.savedContent === savedContent(draft) ? 'saved' : 'changed';
}
