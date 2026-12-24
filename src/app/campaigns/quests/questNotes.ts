import { TFile, type App } from 'obsidian';
import { ensureFolder, isPathTaken } from '../../plugin/vaultFolders';
import { freeNamedPath, nameStem } from '../../services/recordFiles/recordNames';
import { randomHex } from '../../utils/randomHex';
import { campaignOf, QUEST_ID } from './questProperties';
import { QUEST_PROPERTY, QUEST_TYPE, type Quest, type QuestKind, type QuestStatus } from './questTypes';

/** The folder of a campaign's quests Atlas creates, inside the campaign's own folder. */
export const QUESTS_FOLDER = 'quests';
const FALLBACK_TITLE = 'Quest';

type Frontmatter = Record<string, unknown>;

/** A new quest id: 96 random bits in hex, from the cryptographic source. */
export const newQuestId = (): string => randomHex(12);

/** Changes a note's frontmatter with Obsidian's own YAML writer; false when the note is gone. */
async function changeFrontmatter(app: App, path: string, change: (frontmatter: Frontmatter) => void): Promise<boolean> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return false;
  await app.fileManager.processFrontMatter(file, change);
  return true;
}

/**
 * Creates a quest note of the campaign `campaignId` in `folder`/quests, named after `title`, with
 * its properties set (an id among them), and returns it. `parent`: the path of the quest it is part of.
 */
export async function createQuestNote(app: App, folder: string, campaignId: string, title: string, kind: QuestKind, parent?: string): Promise<TFile> {
  const questsFolder = await ensureFolder(app, `${folder}/${QUESTS_FOLDER}`);
  const path = freeNamedPath(questsFolder.path, nameStem(title, FALLBACK_TITLE), '.md', (candidate) => isPathTaken(app, candidate));
  const file = await app.vault.create(path, '');
  await app.fileManager.processFrontMatter(file, (frontmatter: Frontmatter) => {
    frontmatter[QUEST_PROPERTY.type] = QUEST_TYPE;
    frontmatter[QUEST_PROPERTY.campaign] = campaignId;
    frontmatter[QUEST_PROPERTY.kind] = kind;
    frontmatter[QUEST_PROPERTY.status] = 'open';
    if (parent !== undefined) frontmatter[QUEST_PROPERTY.parent] = linkTo(app, parent, file.path);
    frontmatter[QUEST_PROPERTY.id] = newQuestId();
  });
  return file;
}

/** A link to the note at `path` as Obsidian writes one in the note at `from`, which it keeps right when the note moves. */
function linkTo(app: App, path: string, from: string): string | undefined {
  const file = app.vault.getFileByPath(path);
  return file === null ? undefined : `[[${app.metadataCache.fileToLinktext(file, from)}]]`;
}

/** Makes a quest part of the one at `parent`, or lets it stand by itself for null; its place was among others, so it goes. */
export function setQuestParent(app: App, path: string, parent: string | null): Promise<boolean> {
  return changeFrontmatter(app, path, (frontmatter) => {
    delete frontmatter[QUEST_PROPERTY.order];
    if (parent === null) delete frontmatter[QUEST_PROPERTY.parent];
    else frontmatter[QUEST_PROPERTY.parent] = linkTo(app, parent, path);
  });
}

/** Puts quests that stand side by side in this order: each note is given its number, those that have it are left alone. */
export async function setQuestOrder(app: App, quests: readonly Pick<Quest, 'path' | 'order'>[]): Promise<void> {
  await Promise.all(quests.flatMap(({ path, order }, at) => (order === at + 1 ? [] : [changeFrontmatter(app, path, (frontmatter) => { frontmatter[QUEST_PROPERTY.order] = at + 1; })])));
}

export function setQuestStatus(app: App, path: string, status: QuestStatus): Promise<boolean> {
  return changeFrontmatter(app, path, (frontmatter) => { frontmatter[QUEST_PROPERTY.status] = status; });
}

/**
 * Gives the quest note `id` unless it holds a valid id already, and returns the id it holds then.
 * An id is never changed: only a note without one, or a copy of another note (`replace`), gets one.
 */
export async function writeQuestId(app: App, path: string, id: string, replace = false): Promise<string | null> {
  let held: string | null = null;
  const written = await changeFrontmatter(app, path, (frontmatter) => {
    const current = frontmatter[QUEST_PROPERTY.id];
    if (!replace && typeof current === 'string' && QUEST_ID.test(current)) held = current;
    else frontmatter[QUEST_PROPERTY.id] = held = id;
  });
  return written ? held : null;
}

/**
 * Writes the campaign's id into a quest note that names it by `name`, and gives the note an id of
 * its own should it hold none, in one write. A note that names another campaign by now is left alone.
 */
export function nameCampaignById(app: App, path: string, name: string, campaignId: string): Promise<boolean> {
  return changeFrontmatter(app, path, (frontmatter) => {
    if (campaignOf(frontmatter[QUEST_PROPERTY.campaign]) !== name) return;
    frontmatter[QUEST_PROPERTY.campaign] = campaignId;
    const id = frontmatter[QUEST_PROPERTY.id];
    if (typeof id !== 'string' || !QUEST_ID.test(id)) frontmatter[QUEST_PROPERTY.id] = newQuestId();
  });
}
