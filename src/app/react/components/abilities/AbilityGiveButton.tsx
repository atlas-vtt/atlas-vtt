import React, { useMemo, useSyncExternalStore } from 'react';
import { HandHelping } from 'lucide-react';
import type { App } from 'obsidian';
import { AbilityReceivers, type AbilityReceiver } from '../../../characters/abilities/AbilityReceivers';
import { giveAbilityWithNotice } from '../../../characters/abilities/giveAbility';
import { t } from '../../../i18n';
import { ActionsMenuButton } from '../../../packages/components/shared/ActionsMenuButton';
import type { ContextMenuEntry } from '../context-menu/AtlasContextMenu';

/** A character: its one list is where the ability goes, several are asked for. */
function receiverEntry(app: App, notePath: string, receiver: AbilityReceiver): ContextMenuEntry {
  const { name, player, lists } = receiver;
  const [first, ...others] = lists;
  if (first === undefined) return { type: 'item', label: name, detail: t('statblock.give.noList'), disabled: true, onClick: () => undefined };
  if (others.length === 0) return { type: 'item', label: name, detail: player, onClick: () => giveAbilityWithNotice(app, notePath, receiver, first) };
  return {
    type: 'submenu',
    label: name,
    children: lists.map((list) => ({ type: 'item', label: list.name, onClick: () => giveAbilityWithNotice(app, notePath, receiver, list) })),
  };
}

function entriesFor(app: App, notePath: string, receivers: readonly AbilityReceiver[]): ContextMenuEntry[] {
  const campaigns = [...new Set(receivers.map(({ campaign }) => campaign))];
  const of = (campaign: string | undefined): ContextMenuEntry[] => receivers.filter((receiver) => receiver.campaign === campaign).map((receiver) => receiverEntry(app, notePath, receiver));
  return campaigns.length <= 1 ? of(campaigns[0]) : campaigns.map((campaign) => ({ type: 'submenu', label: campaign, children: of(campaign) }));
}

interface AbilityGiveButtonProps {
  app: App;
  /** The ability's note. */
  notePath: string;
  className?: string;
}

/** Gives the ability a note holds to a campaign's character, into one of its statblock's lists; there is no button while no campaign's player has a character. */
export function AbilityGiveButton({ app, notePath, className }: AbilityGiveButtonProps): React.ReactElement | null {
  const source = useMemo(() => AbilityReceivers.forApp(app), [app]);
  const receivers = useSyncExternalStore(source.subscribe, source.current, source.current);
  if (receivers.length === 0) return null;
  return <ActionsMenuButton label={t('statblock.give.label')} icon={HandHelping} {...(className !== undefined && { className })} entries={entriesFor(app, notePath, receivers)} />;
}
