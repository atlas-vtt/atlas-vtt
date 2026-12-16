/**
 * What a link or an unlink writes into its statblock note (the picture, a template's art field), remembered,
 * so that an open map tells Obsidian's report of that write from an edit of the note, which renames the
 * statblock's tokens.
 */

import type { App } from 'obsidian';
import { NoteFieldWriter, type WriteOutcome } from '../statblocks/notes/NoteFieldWriter';
import { editingViewOf } from '../statblocks/notes/openEditors';
import { OwnEchoes } from '../statblocks/notes/ownEchoes';
import type { PatchBuilder } from '../statblocks/notes/applyWrites';

const written = new WeakMap<App, OwnEchoes>();

/**
 * Remembers the note as a write of a link has just left it: the text of the editor that took the write,
 * else of the file. Obsidian reports the write once the editor has saved, or once its cache has parsed the file.
 */
export async function rememberLinkWrite(app: App, path: string): Promise<void> {
  const view = editingViewOf(app, path);
  const file = view ? null : app.vault.getFileByPath(path);
  const text = view ? view.editor.getValue() : file && await app.vault.read(file);
  if (!text) return;
  const echoes = written.get(app) ?? new OwnEchoes();
  written.set(app, echoes);
  echoes.remember(path, text);
}

/** Writes a link's change of the note at once (`NoteFieldWriter.patchNow`) and remembers it. */
export async function patchForLink(app: App, path: string, build: PatchBuilder): Promise<WriteOutcome> {
  const outcome = await NoteFieldWriter.forApp(app).patchNow(path, build);
  if (outcome.applied.length > 0) await rememberLinkWrite(app, path);
  return outcome;
}

/** Whether the note text Obsidian reports is one a link or an unlink wrote a moment ago, not an edit. */
export function isLinkWrite(app: App, path: string, text: string): boolean {
  return written.get(app)?.isOwn(path, text) ?? false;
}
