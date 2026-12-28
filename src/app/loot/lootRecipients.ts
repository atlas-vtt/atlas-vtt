import type { LootDraw } from './lootRoller';

/** Someone an item can be handed to: a player with a character, or the party. */
export interface LootRecipient {
  id: string;
  name: string;
  /** The character it goes to; null for a player who has none, and then nothing can be handed to them. */
  character: string | null;
  /** The party's inventory, which is nobody's own; it has no name of its own here. */
  party?: true;
  /** A player who is not at the table: they find it in their inventory. */
  away?: true;
  /** The campaign they belong to, where the list holds more than one. */
  campaign?: string;
}

/** Whether something can be handed to them. */
export const canReceive = (recipient: LootRecipient): boolean => recipient.party === true || recipient.character !== null;

/** Whoever knows the people at the table: it lists them, hands an item over and says when the list changed. */
export interface LootRecipientSource {
  recipients(): LootRecipient[];
  /** False when the item could not be handed over (the recipient left, or plays no character). */
  give(recipientId: string, draw: LootDraw): boolean;
  subscribe(listener: () => void): () => void;
}

const NONE: readonly LootRecipient[] = [];
const listeners = new Set<() => void>();
/** The running table's people, which stand in for the campaigns' while it runs. */
let table: LootRecipientSource | null = null;
let campaigns: LootRecipientSource | null = null;
let source: LootRecipientSource | null = null;
let stopListening: (() => void) | null = null;
let current: readonly LootRecipient[] = NONE;

function refresh(): void {
  current = source?.recipients() ?? NONE;
  for (const listener of [...listeners]) listener();
}

function follow(): void {
  const next = table ?? campaigns;
  if (next !== source) {
    stopListening?.();
    source = next;
    stopListening = next?.subscribe(refresh) ?? null;
  }
  refresh();
}

/** Names the people of the running table, or none once it stopped. */
export function setLootRecipientSource(next: LootRecipientSource | null): void {
  table = next;
  follow();
}

/** Names the people of the vault's campaigns, who are handed items while no table runs. */
export function setCampaignRecipientSource(next: LootRecipientSource | null): void {
  campaigns = next;
  follow();
}

/** The people an item can be handed to now; the same list while nothing changed. */
export function lootRecipients(): readonly LootRecipient[] {
  return current;
}

/** Hands `quantity` copies of the item over, each its own item in the book; says how many arrived. */
export function giveLoot(recipientId: string, draw: LootDraw, quantity = 1): number {
  let given = 0;
  while (given < quantity && source?.give(recipientId, draw)) given++;
  return given;
}

export function subscribeLootRecipients(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
