import { getFrontMatterInfo, TFile, type App } from 'obsidian';

/** Obsidian's comments (`%% … %%`) and HTML comments: the GM's own words, never shown in reading view. */
const COMMENTS = /%%[\s\S]*?(?:%%|$)|<!--[\s\S]*?(?:-->|$)/g;

/** A note's text as Markdown, without its frontmatter and without the comments the GM wrote for themselves. */
export function questBody(content: string): string {
  return withoutComments(content.slice(getFrontMatterInfo(content).contentStart));
}

/** Markdown without the comments the GM wrote for themselves, trimmed. */
export function withoutComments(text: string): string {
  return text.replace(COMMENTS, '').trim();
}

/** Stands where a comment was taken out of a text whose places still count. */
const MASK = '\u0000';

/**
 * A part of a note without the GM's comments: they are found in the whole note, since one may open
 * before the part begins or close after it ends, which the part alone would show as text.
 */
export function partWithoutComments(content: string, start: number, end: number): string {
  return content.replaceAll(MASK, ' ').replace(COMMENTS, (comment) => MASK.repeat(comment.length)).slice(start, end).replaceAll(MASK, '').trim();
}

/** The text of the quest note at `path`, as `questBody` gives it; null when the note is gone. */
export async function readQuestBody(app: App, path: string): Promise<string | null> {
  const file = app.vault.getAbstractFileByPath(path);
  return file instanceof TFile ? questBody(await app.vault.cachedRead(file)) : null;
}
