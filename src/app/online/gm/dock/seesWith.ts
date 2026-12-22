import { setIcon } from 'obsidian';
import { seesWith } from '../../../campaigns/players/sightGroups';
import { formatList, t } from '../../../i18n';
import type { MenuBranch, MenuEntry } from './dockMenu.ts';
import type { OnlinePlayer } from './panelModel.ts';

/** Who sees together with whom at the table, and what changes it. */
export interface SeesWithActions {
  /** The players as they are now. */
  playersNow(): readonly OnlinePlayer[];
  /** Whether Shared vision is on: then everyone sees with everyone, whatever groups they are in. */
  sharedVision(): boolean;
  setSeesWith(playerId: string, otherId: string, together: boolean): void;
  /** Tells of every change of the players; returns the way to stop. */
  onChange(listener: () => void): () => void;
}

/**
 * The row of a player's menu that says who they see together with while Shared vision is off: a menu of the other
 * players, those they see with ticked. Under Shared vision it says that they see with everyone, and offers nothing.
 */
export function seesWithRow(player: OnlinePlayer, actions: SeesWithActions): MenuEntry | MenuBranch {
  const row = { title: t('online.seesWith'), icon: 'eye', apart: true };
  const others = (): OnlinePlayer[] => actions.playersNow().filter(({ id }) => id !== player.id);
  if (actions.sharedVision()) return { ...row, detail: t('online.seesWithEveryone'), disabled: true, run: () => undefined };
  if (others().length === 0) return { ...row, disabled: true, run: () => undefined };
  return {
    ...row,
    choices: () => {
      const together = new Set(seesWith(actions.playersNow(), player.id).map(({ id }) => id));
      return others().map(({ id, name }) => ({ title: name, checked: together.has(id), run: () => actions.setSeesWith(player.id, id, !together.has(id)) }));
    },
    subscribe: (onChange) => actions.onChange(onChange),
  };
}

/** A mark beside the name of a player who sees together with others: an eye and their group's number. Nothing for one who sees alone, and under Shared vision. */
export function seesWithMark(parent: HTMLElement, player: OnlinePlayer, actions: SeesWithActions): void {
  if (player.sightGroup === undefined || actions.sharedVision()) return;
  const names = seesWith(actions.playersNow(), player.id).map(({ name }) => name);
  if (names.length === 0) return;
  const mark = parent.createSpan({ cls: 'atlas-online-player__sees', attr: { 'aria-label': t('online.seesWithNamed', { names: formatList(names) }) } });
  setIcon(mark, 'eye');
  mark.createSpan({ text: String(player.sightGroup) });
}
