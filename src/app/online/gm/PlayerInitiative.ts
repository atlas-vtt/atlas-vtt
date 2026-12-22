import type { ViewState } from '../../types/viewState';
import type { InitiativeRules } from '../../types/initiativeRulesTypes';
import type { InitiativeEntry } from '../../types/initiativeTypes';
import type { TokenEntity } from '../../types';
import type { InitiativeSlice } from '../../stores/initiativeSlice';
import { hasInitiative, type InitiativeRoll } from '../../initiative/awaitingInitiative';
import { namesInitiative, rollsInitiativeOf } from '../../initiative/initiativeRollName';
import { labelsOf } from '../../initiative/modifierFields';
import { listedByCards, listedBySides } from '../../initiative/sides';
import type { StatblockGate } from './book/statblockGate.ts';

/** What of the shared tab's store the tracker's numbers are read and written by. */
export type InitiativeTab = Partial<Pick<ViewState, 'initiative'> & Pick<InitiativeSlice, 'takePlayersInitiative'>> & { readonly objects: { readonly tokens: Readonly<Record<string, TokenEntity>> } };

export interface PlayerInitiativePorts {
  tab(): InitiativeTab;
  /** The initiative rules of the shared map. */
  rules(): InitiativeRules;
  /** The GM's switch: players' rolls fill in initiative. */
  taken(): boolean;
  nameOf(player: string): string | null;
  readonly statblocks: Pick<StatblockGate, 'read' | 'libraryStatblock'>;
  /** Runs `run` once the dice of the roll `id` have landed on the GM's screen. */
  landed(id: string, run: () => void): void;
}

/** A player's roll as the tracker takes it. */
export interface PlayersRoll {
  readonly id: string;
  readonly total: number;
  /** The constants it added, where it is a plain sum. */
  readonly modifiers: number;
  /** What it was rolled for; unset for dice thrown from the tray. */
  readonly name?: string | undefined;
  /** It answers what the GM asked (`asked`), whatever it is named. */
  readonly answers: boolean;
}

/**
 * Players' initiative rolls and the GM's tracker. The GM asks for one (`InitiativeEntry.asked`), or a
 * player rolls their character's initiative value on their own; either way the first such roll becomes
 * the number of the combatant that waits for one, once its dice have landed, and names its player. A
 * combatant that has a number keeps it: rolling again until it is high changes nothing, and the GM
 * may still type another. Only a token's own player reaches it: the caller checks who owns it.
 */
export class PlayerInitiative {
  /** The entries whose roll is still in the air: a second one meanwhile is no roll for initiative. */
  private readonly rolling = new Set<string>();

  constructor(private readonly ports: PlayerInitiativePorts) {}

  /** The formula the GM asks of the player of `tokenId`; null where nothing is asked. */
  asked(tokenId: string): string | null {
    return this.waiting(tokenId)?.asked ?? null;
  }

  /** Hears of a roll player `from` made for their token `tokenId`. */
  rolled(from: string, tokenId: string, roll: PlayersRoll): void {
    const entry = this.waiting(tokenId);
    if (entry === undefined) return;
    if (roll.answers || (roll.name !== undefined && namesInitiative(roll.name))) return this.take(from, entry.id, roll);
    const token = this.ports.tab().objects.tokens[tokenId];
    if (roll.name === undefined || token === undefined) return;
    const { name } = roll;
    void this.rollsItsInitiative(token, name).then((yes) => {
      if (yes && this.waiting(tokenId)?.id === entry.id) this.take(from, entry.id, roll);
    });
  }

  /** The first turn of a token that waits for a number, in a fight that goes by numbers. */
  private waiting(tokenId: string): InitiativeEntry | undefined {
    const { initiative } = this.ports.tab();
    if (initiative === undefined || !this.ports.taken()) return undefined;
    const rules = this.ports.rules();
    if (listedBySides(initiative, rules) || listedByCards(initiative, rules)) return undefined;
    return initiative.entries.find((entry) => entry.tokenId === tokenId && !hasInitiative(entry) && !this.rolling.has(entry.id));
  }

  private async rollsItsInitiative(token: TokenEntity, name: string): Promise<boolean> {
    const path = (token.kind === 'character' ? token.statblockPath?.trim() : undefined) || this.ports.statblocks.libraryStatblock(token);
    const statblock = path ? await this.ports.statblocks.read(path) : null;
    if (statblock === null) return false;
    return rollsInitiativeOf(name, { meanings: statblock.meanings, labels: labelsOf(statblock.template?.fields ?? []) }, this.ports.rules());
  }

  private take(from: string, entryId: string, { id, total, modifiers }: PlayersRoll): void {
    const by = this.ports.nameOf(from);
    const roll: InitiativeRoll = { total, modifier: modifiers, ...(by !== null && { by }) };
    this.rolling.add(entryId);
    this.ports.landed(id, () => {
      this.rolling.delete(entryId);
      this.ports.tab().takePlayersInitiative?.(entryId, roll);
    });
  }
}
