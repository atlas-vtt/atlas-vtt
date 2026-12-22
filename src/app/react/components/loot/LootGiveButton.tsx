import React, { useRef } from 'react';
import { Gift } from 'lucide-react';
import { ActionsMenuButton } from '../../../packages/components/shared/ActionsMenuButton';
import { MENU_SEPARATOR, type ContextMenuEntry } from '../context-menu/AtlasContextMenu';
import { canReceive, giveLoot, type LootRecipient } from '../../../loot/lootRecipients';
import type { LootDraw } from '../../../loot/lootRoller';
import { showNotice } from '../../../ui/notice';
import { t } from '../../../i18n';
import { useLootRecipients } from './useLootRecipients';
import { GiveQuantity, type GiveCount } from './GiveQuantity';

/** The item as a notice names it: "Rope", or "3 × Rope". */
function itemLabel(draw: LootDraw, quantity: number): string {
  return quantity > 1 ? t('loot.give.copies', { count: quantity, item: draw.name }) : draw.name;
}

const nameOf = (recipient: LootRecipient): string => (recipient.party === true ? t('inventory.party') : recipient.name);

function give(recipient: LootRecipient, draw: LootDraw, quantity: number): void {
  const given = giveLoot(recipient.id, draw, quantity);
  const values = { item: itemLabel(draw, given || quantity), name: nameOf(recipient) };
  showNotice(given > 0 ? t('loot.give.done', values) : t('loot.give.failed', values));
}

/** Each player with a character gets the whole quantity. */
function giveAll(players: readonly LootRecipient[], draw: LootDraw, quantity: number): void {
  let reached = 0;
  for (const player of players) {
    if (canReceive(player) && giveLoot(player.id, draw, quantity) > 0) reached++;
  }
  const item = itemLabel(draw, quantity);
  showNotice(reached > 0 ? t('loot.give.doneAll', { item, count: reached }) : t('loot.give.failedAll', { item }));
}

/** The character an item goes to, and whether its player is there to see it arrive. */
function detailOf({ character, away, party }: LootRecipient): string | undefined {
  if (party === true) return undefined;
  if (character === null) return t('loot.give.noCharacter');
  return away === true ? t('loot.give.away', { character }) : character;
}

/** Everyone at once and the party, then one row per character: its player's name and the character the item goes to. */
function recipientEntries(recipients: readonly LootRecipient[], draw: LootDraw, count: GiveCount): ContextMenuEntry[] {
  const resetCount = (): void => { count.value = 1; };
  const players = recipients.filter((recipient) => recipient.party !== true);
  const row = (recipient: LootRecipient): ContextMenuEntry => {
    const detail = detailOf(recipient);
    return {
      type: 'item',
      label: nameOf(recipient),
      ...(detail !== undefined && { detail }),
      disabled: !canReceive(recipient),
      onClick: () => { give(recipient, draw, count.value); resetCount(); },
    };
  };
  return [
    {
      type: 'item',
      label: t('loot.give.all'),
      icon: 'users',
      disabled: !players.some(canReceive),
      onClick: () => { giveAll(players, draw, count.value); resetCount(); },
    },
    ...recipients.filter((recipient) => recipient.party === true).map(row),
    MENU_SEPARATOR,
    ...players.map(row),
  ];
}

/** The quantity, then the people; those of several campaigns each under their campaign's name. */
function giveMenuEntries(recipients: readonly LootRecipient[], draw: LootDraw, count: GiveCount): ContextMenuEntry[] {
  const campaigns = [...new Set(recipients.map(({ campaign }) => campaign))];
  return [
    { type: 'custom', render: () => <GiveQuantity count={count} /> },
    ...(campaigns.length <= 1 ? recipientEntries(recipients, draw, count) : campaigns.map((campaign): ContextMenuEntry => ({
      type: 'submenu', label: campaign ?? '', children: recipientEntries(recipients.filter((recipient) => recipient.campaign === campaign), draw, count),
    }))),
  ];
}

interface LootGiveButtonProps {
  draw: LootDraw;
  className?: string;
}

/** Hands an item to a campaign's players, one or all, or to their party, as many as chosen; there is no button while no campaign has players. */
export function LootGiveButton({ draw, className = 'atlas-loot-card__action' }: LootGiveButtonProps): React.ReactElement | null {
  const recipients = useLootRecipients();
  const count = useRef<GiveCount>({ value: 1 }).current;
  if (recipients.length === 0) return null;
  return <ActionsMenuButton label={t('loot.give.label')} icon={Gift} className={className} entries={giveMenuEntries(recipients, draw, count)} />;
}
