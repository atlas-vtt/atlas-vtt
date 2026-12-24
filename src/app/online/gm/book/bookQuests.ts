import { MAX_BOOK_QUESTS, MAX_MAP_TITLE, MAX_QUEST_REWARDS, MAX_TOKEN_VALUE } from '../../protocol/index.ts';
import type { HashedRef } from '../assets/assetUses.ts';
import type { HandedImage, HandedQuest } from './questGate.ts';
import { isQuestForPlayers, isQuestOver, type Quest } from '../../../campaigns/quests/questTypes';
import { questOutline } from '../../../campaigns/quests/questOutline';
import { questKind } from '../../../campaigns/quests/questProperties';
import { textForPlayers } from '../../../services/noteText/noteText';
import { clippedLine } from './bookTexts.ts';

/** A quest's text as players are sent it: its opening, the whole text by hash where the opening is not all of it, and the images it embeds. */
export interface BookQuestText {
  readonly opening: string;
  readonly text?: HashedRef | undefined;
  readonly images: readonly HandedImage[];
}

/**
 * A quest note as players read it: its title (the note's name), its Markdown text and its
 * properties, each within the book's limits (longer titles are cut, rewards past the limit left
 * out) and without the GM's comments. `parent`: the id of the quest it is part of, where players are sent that one. Null for a quest
 * whose title shows nothing, or that the GM hides from players.
 */
export function bookQuestOf(quest: Quest, id: string, text: BookQuestText, parent?: string): HandedQuest | null {
  if (!isQuestForPlayers(quest)) return null;
  const line = (text: string): string | null => clippedLine(textForPlayers(text, quest.path), MAX_MAP_TITLE);
  const title = line(quest.title);
  if (title === null) return null;
  const rewards = quest.rewards.flatMap((reward) => line(reward) ?? []).slice(0, MAX_QUEST_REWARDS);
  return {
    id,
    ...(parent !== undefined && { parent }),
    kind: questKind(quest),
    state: quest.status,
    title,
    body: text.opening,
    ...(text.text !== undefined && { text: text.text }),
    ...(text.images.length > 0 && { images: text.images }),
    // Where it leads is the GM's pin on the world map (`QuestPlaces`), never the note.
    place: null,
    xp: Math.min(quest.experience ?? 0, MAX_TOKEN_VALUE),
    rewards,
  };
}

/** A quest a book shows, with the one it is part of there. */
export interface ShownQuest<T> {
  readonly quest: T;
  readonly parent: T | undefined;
}

/**
 * The quests a book shows, in its order: those still before the party first, then those behind it, each
 * followed by those that are part of it; no more than a book holds. None the GM hides, and nothing that
 * tells of one: a part of a hidden quest stands where that would, and names none it is part of.
 */
export function bookQuestOrder<T extends Pick<Quest, 'status'>>(quests: readonly T[], parentOf: (quest: T) => T | undefined = () => undefined): ShownQuest<T>[] {
  const outline = questOutline([...quests.filter((quest) => !isQuestOver(quest)), ...quests.filter(isQuestOver)], (quest) => {
    const parent = parentOf(quest);
    if (parent === undefined) return undefined;
    // An open quest does not stand under one that is behind the party, nor one behind it where a hidden one would among the open.
    return isQuestOver(quest) ? (isQuestForPlayers(parent) ? parent : undefined) : isQuestOver(parent) ? undefined : parent;
  });
  return outline.filter(({ quest }) => isQuestForPlayers(quest)).slice(0, MAX_BOOK_QUESTS)
    .map(({ quest, parent }) => ({ quest, parent: parent !== undefined && isQuestForPlayers(parent) ? parent : undefined }));
}
