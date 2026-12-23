import { FuzzySuggestModal, type App, type FuzzyMatch, type Plugin, type TFile } from 'obsidian';
import { t } from '../../i18n';
import { runInBackground } from '../../utils/backgroundTask';
import type { AbilityList } from './abilityLists';
import { readReceivers, type AbilityReceiver } from './AbilityReceivers';
import { giveAbilityWithNotice } from './giveAbility';

interface Choice {
  readonly receiver: AbilityReceiver;
  readonly list: AbilityList;
}

const choices = (app: App): Choice[] => readReceivers(app).flatMap((receiver) => receiver.lists.map((list) => ({ receiver, list })));

/** Picks the character and the list the open note's ability goes to, as Obsidian's quick switcher picks a note. */
class GiveAbilityModal extends FuzzySuggestModal<Choice> {
  constructor(app: App, private readonly note: TFile) {
    super(app);
    this.setPlaceholder(t('statblock.give.pick'));
  }

  getItems(): Choice[] {
    return choices(this.app);
  }

  getItemText({ receiver, list }: Choice): string {
    return `${receiver.name} ${list.name}`;
  }

  renderSuggestion({ item: { receiver, list } }: FuzzyMatch<Choice>, el: HTMLElement): void {
    el.addClass('mod-complex');
    const content = el.createDiv({ cls: 'suggestion-content' });
    content.createDiv({ cls: 'suggestion-title', text: `${receiver.name} · ${list.name}` });
    content.createDiv({ cls: 'suggestion-note', text: `${receiver.player} · ${receiver.campaign}` });
  }

  onChooseItem({ receiver, list }: Choice): void {
    runInBackground(giveAbilityWithNotice(this.app, this.note.path, receiver, list), `Giving ${this.note.path} as an ability`);
  }
}

/** The command that gives the open note to a character as an ability: for a note no ability base lists. */
export function registerGiveAbilityCommand(plugin: Plugin): void {
  const { app } = plugin;
  plugin.addCommand({
    id: 'give-note-as-ability',
    name: t('command.giveNoteAsAbility'),
    checkCallback: (checking) => {
      const note = app.workspace.getActiveFile();
      if (note?.extension !== 'md' || choices(app).length === 0) return false;
      if (!checking) new GiveAbilityModal(app, note).open();
      return true;
    },
  });
}
