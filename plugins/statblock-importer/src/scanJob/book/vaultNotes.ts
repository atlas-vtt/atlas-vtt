import { textFingerprint } from '../fingerprint';
import type { NoteVault } from '../noteWriter';
import { frontmatterImage, noteFrontmatter, tidyProperties } from '../noteText';
import type { BookDraft } from './bookDraft';
import type { VaultNote } from './vaultChanges';

/**
 * Every note a save recorded, read as the vault holds it now. A note gone, or whose properties cannot
 * be read (YAML the user is still typing), is passed over: it is no word that its values went.
 */
export async function readNotes(vault: NoteVault, draft: BookDraft): Promise<VaultNote[]> {
  const read = await Promise.all(draft.saved.map(async (file): Promise<VaultNote | null> => {
    if (file.of.kind !== 'note') return null;
    const text = await vault.read(file.path);
    const frontmatter = text === null ? null : noteFrontmatter(text);
    if (text === null || !frontmatter) return null;
    const image = frontmatterImage(frontmatter);
    return { id: file.of.id, path: file.path, properties: tidyProperties(frontmatter), image, pictured: image !== null && vault.exists(image), asWritten: textFingerprint(text) === file.written };
  }));
  return read.filter((note): note is VaultNote => note !== null);
}
