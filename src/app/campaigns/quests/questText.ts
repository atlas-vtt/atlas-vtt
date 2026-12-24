import { getFrontMatterInfo, TFile, type App } from 'obsidian';
import { noteTextForPlayers } from '../../services/noteText/noteText';
import { withoutDefinitions } from '../../services/noteText/playerTags';

/** The text of the quest note at `path` as players read it (`noteTextForPlayers`), without the addresses set apart from their links, which reading view shows nobody. */
export function questBody(content: string, path: string): string {
  const start = getFrontMatterInfo(content).contentStart;
  return withoutDefinitions(noteTextForPlayers(content, start, start, content.length, path) ?? '').text.trim();
}

/** The text of the quest note at `path`, as `questBody` gives it; null when the note is gone. */
export async function readQuestBody(app: App, path: string): Promise<string | null> {
  const file = app.vault.getAbstractFileByPath(path);
  return file instanceof TFile ? questBody(await app.vault.cachedRead(file), path) : null;
}
