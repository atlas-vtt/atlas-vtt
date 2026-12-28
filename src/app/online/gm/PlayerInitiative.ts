import type { ViewState } from '../../types/viewState';
import type { InitiativeRules } from '../../types/initiativeRulesTypes';
import type { TokenEntity } from '../../types';
import type { InitiativeSlice } from '../../stores/initiativeSlice';
import type { InitiativeRoll } from '../../initiative/awaitingInitiative';
import { namesInitiative, rollsInitiativeOf } from '../../initiative/initiativeRollName';
import { labelsOf } from '../../initiative/modifierFields';
import { waitingTurns, type WaitingTurn } from '../../initiative/playersAsks';
import type { HeldInitiative } from './heldInitiative.ts';
import type { StatblockGate } from './book/statblockGate.ts';

/** What of the shared tab's store the tracker's numbers are read and written by. */
export type InitiativeTab = Partial<Pick<ViewState, 'initiative'> & Pick<InitiativeSlice, 'throwPlayersInitiative' | 'landPlayersInitiative'>> & { readonly objects: { readonly tokens: Readonly<Record<string, TokenEntity>> } };

/** What says which rolls the tracker waits for from players. */
export interface InitiativeAsksPorts {
  tab(): InitiativeTab;
  /** The initiative rules of the shared map. */
  rules(): InitiativeRules;
  /** The GM's switch: players' rolls fill in initiative. */
  taken(): boolean;
  /** What the combatant rolls by those rules; null while its statblock is read for the first time. */
  formulaOf(entry: WaitingTurn): string | null;
  /** The tracker's writes while the GM works on another scene. */
  readonly held: Pick<HeldInitiative, 'has' | 'write'>;
}

export interface PlayerInitiativePorts {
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
}

/** An ask that stands: the token it is for, and what its player is told of it. */
export interface StandingAsk {
  readonly id: string;
  readonly tokenId: string;
  readonly formula: string;
}

const isAsked = ({ asked }: WaitingTurn): boolean => asked !== undefined && !asked.thrown;

function waiting(ports: InitiativeAsksPorts): WaitingTurn[] {
  // A combatant whose number waits for its scene to be loaded again has its roll
  return ports.taken() ? waitingTurns(ports.tab(), ports.rules()).filter(({ id }) => !ports.held.has(id)) : [];
}

/**
 * The asks that stand now, whose player has yet to roll: of combatants players see, while the fight goes
 * by numbers and the GM takes players' rolls, with what they roll by the rules of now. The one source for what a
 * player is asked and for what an answer does.
 */
export function standingAsks(ports: InitiativeAsksPorts): StandingAsk[] {
  return waiting(ports).filter(isAsked).flatMap((entry): StandingAsk[] => {
    const formula = ports.formulaOf(entry);
    return entry.asked === undefined || formula === null ? [] : [{ id: entry.asked.id, tokenId: entry.tokenId, formula }];
  });
}

/**
 * Players' initiative rolls and the GM's tracker. The GM asks for one (`InitiativeEntry.asked`), or a
 * player rolls their character's initiative value on their own; either way the first such roll becomes
 * the number of the combatant that waits for one, once its dice have landed, and names its player. A
 * combatant that has a number keeps it: rolling again until it is high changes nothing, and the GM
 * may still type another. Between the throw and the landing the roll stands on the combatant as its ask,
 * so whatever ends that ask (a reset, the fight's end, a typed number, another scene) ends the roll's
 * claim too. A roll made while the GM works on another scene of the view waits for this one (`HeldInitiative`), and one in the air as the GM leaves lands at once (`landNow`).
 * Only a token's own player reaches it: the caller checks who owns it.
 */
export class PlayerInitiative {
  /** What lands each roll whose dice are in the air. */
  private readonly inTheAir = new Set<() => void>();

  constructor(private readonly asks: InitiativeAsksPorts, private readonly ports: PlayerInitiativePorts) {}

  /** The ask `id` while it stands. */
  ask(id: string): StandingAsk | null {
    return standingAsks(this.asks).find((ask) => ask.id === id) ?? null;
  }

  /** Player `from` answered the ask `id`, which stood: `roll` is what the GM asked for. */
  answered(from: string, id: string, roll: PlayersRoll): void {
    const entry = waiting(this.asks).find(({ asked }) => asked?.id === id);
    if (entry) this.take(from, entry.id, roll);
  }

  /** Hears of a roll player `from` made for their token `tokenId` on their own, named `name`: it counts where that is its initiative. */
  rolled(from: string, tokenId: string, name: string, roll: PlayersRoll): void {
    const entry = this.next(tokenId);
    if (entry === undefined) return;
    if (namesInitiative(name)) return this.take(from, entry.id, roll);
    const token = this.asks.tab().objects.tokens[tokenId];
    if (token === undefined) return;
    void this.rollsItsInitiative(token, name).then((yes) => {
      if (yes && this.next(tokenId)?.id === entry.id) this.take(from, entry.id, roll);
    });
  }

  /** The first turn of a token that waits for a number and has no dice in the air. */
  private next(tokenId: string): WaitingTurn | undefined {
    return waiting(this.asks).find((entry) => entry.tokenId === tokenId && !entry.asked?.thrown);
  }

  private async rollsItsInitiative(token: TokenEntity, name: string): Promise<boolean> {
    const path = (token.kind === 'character' ? token.statblockPath?.trim() : undefined) || this.ports.statblocks.libraryStatblock(token);
    const statblock = path ? await this.ports.statblocks.read(path) : null;
    if (statblock === null) return false;
    return rollsInitiativeOf(name, { meanings: statblock.meanings, labels: labelsOf(statblock.template?.fields ?? []) }, this.asks.rules());
  }

  private take(from: string, entryId: string, roll: PlayersRoll): void {
    this.asks.held.write(entryId, () => this.fillIn(from, entryId, roll));
  }

  private fillIn(from: string, entryId: string, { id, total, modifiers }: PlayersRoll): void {
    const ask = this.asks.tab().throwPlayersInitiative?.(entryId) ?? null;
    if (ask === null) return;
    const by = this.ports.nameOf(from);
    const roll: InitiativeRoll = { total, modifier: modifiers, ...(by !== null && { by }) };
    const land = (): void => {
      if (!this.inTheAir.delete(land)) return;
      const stands = waiting(this.asks).some(({ asked }) => asked?.id === ask);
      this.asks.tab().landPlayersInitiative?.(ask, stands ? roll : null);
    };
    this.inTheAir.add(land);
    this.ports.landed(id, land);
  }

  /** The GM leaves the scene, whose store still holds it: dice in the air count now, for its file keeps none of them. */
  landNow(): void {
    for (const land of [...this.inTheAir]) land();
  }
}
