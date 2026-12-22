import { getFrontMatterInfo, TFile, type App } from 'obsidian';
import { noteTextForPlayers } from '../../services/noteText/noteText';

/** A quest note's text as players read it (`noteTextForPlayers`). */
export function questBody(content: string): string {
  const start = getFrontMatterInfo(content).contentStart;
  return noteTextForPlayers(content, start, start, content.length) ?? '';
}

/** The text of the quest note at `path`, as `questBody` gives it; null when the note is gone. */
export async function readQuestBody(app: App, path: string): Promise<string | null> {
  const file = app.vault.getAbstractFileByPath(path);
  return file instanceof TFile ? questBody(await app.vault.cachedRead(file)) : null;
}
