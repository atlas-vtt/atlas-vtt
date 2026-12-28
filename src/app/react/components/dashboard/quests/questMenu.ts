import { Menu, type App } from 'obsidian';
import type { OutlineEntry } from '../../../../campaigns/quests/questOutline';
import { setQuestParent } from '../../../../campaigns/quests/questNotes';
import { isQuestOver, type Quest } from '../../../../campaigns/quests/questTypes';
import { t } from '../../../../i18n';
import { runInBackground } from '../../../../utils/backgroundTask';

/** The most quests the menu offers as the one a quest is part of. */
const MAX_OFFERED = 40;

/** Whether `quest` is `other` or part of it, however deep: neither may become part of the other. */
function isWithin(quest: Quest, other: Quest, outline: readonly OutlineEntry<Quest>[]): boolean {
  const parents = new Map(outline.map((entry) => [entry.quest, entry.parent]));
  for (let at: Quest | undefined = quest; at !== undefined; at = parents.get(at)) if (at === other) return true;
  return false;
}

/** A quest's menu: a new quest inside it, and which quest it is part of. */
export function openQuestMenu(app: App, event: React.MouseEvent, quest: Quest, outline: readonly OutlineEntry<Quest>[], onNewPart: () => void): void {
  const parent = outline.find((entry) => entry.quest === quest)?.parent;
  const place = (path: string | null): void => runInBackground(setQuestParent(app, quest.path, path), `Placing ${quest.path} among the quests`, t('quest.writeFailed'));
  const menu = new Menu();
  menu.addItem((item) => item.setTitle(t('quest.newPart')).setIcon('plus').onClick(onNewPart));
  menu.addSeparator();
  menu.addItem((item) => item.setTitle(t('quest.partOf')).setIsLabel(true));
  menu.addItem((item) => item.setTitle(t('quest.partOfNone')).setChecked(parent === undefined).onClick(() => place(null)));
  // An open quest never stands under one that is behind the party (`bookQuestOrder`).
  for (const { quest: other } of outline.filter((entry) => !isWithin(entry.quest, quest, outline) && (isQuestOver(quest) || !isQuestOver(entry.quest))).slice(0, MAX_OFFERED)) {
    menu.addItem((item) => item.setTitle(other.title).setChecked(other === parent).onClick(() => place(other.path)));
  }
  menu.showAtMouseEvent(event.nativeEvent);
}
