import { NO_SCENE, parsePlayerMessage, type AdvantageSide, type GmMessage, type RollRequestAnswer, type SharedRoll } from '../../protocol/index.ts';
import type { DiceSet } from '../../../types/diceSetTypes';
import type { DiceRollResult } from '../../../types/diceTypes';
import type { DiceSource } from '../atlasDice.ts';
import { rollFaceOf } from '../log/logEntries.ts';
import type { LoggedRoll, RollRequest, SpokenAs } from '../log/logTypes.ts';
import { PlayerRolls } from '../PlayerRolls.ts';
import { quietRoll } from '../quietRoll.ts';
import { sharedRollDice } from '../rollAdvantage.ts';
import { RollShare, type RollNotes } from '../RollShare.ts';
import { characterToken, type RollingCharacter } from './characterToken.ts';
import { offMapDice, OFF_MAP_VIEW } from './offMapDice.ts';

export interface OffMapRollsPorts {
  send(body: GmMessage, to?: string): void;
  /** The players at the table now. */
  players(): readonly string[];
  /** The character a player plays, whose template may roll dice of its own and whose name the GM's log shows. */
  character(player: string): RollingCharacter | null;
  /** The played campaign's dice, else those of the players' collection. */
  rules(): DiceSet;
  setOf(statblockPath: string | undefined): DiceSet | undefined;
  request(from: string, answer: RollRequestAnswer): RollRequest | null;
  logged(roll: LoggedRoll): void;
  /** A roll made in the open, for the GM's screen. */
  thrown(result: DiceRollResult): void;
  now(): number;
  randomId(): string;
}

/**
 * Rolls at a table that shares no scene (theatre of the mind): players' rolls that name none
 * (`NO_SCENE`), checked, rolled, shown and logged as those of a shared scene are (`PlayerRolls`,
 * `RollShare`), and the GM's from the log. Each player is told the dice they roll with then
 * (`table-dice`), which is also how their page knows that it may.
 */
export class OffMapRolls {
  private readonly dice: DiceSource;
  private readonly share: RollShare;
  private readonly rolls: PlayerRolls;
  /** The dice each player was last told. */
  private readonly told = new Map<string, string>();

  constructor(private readonly ports: OffMapRollsPorts) {
    this.dice = offMapDice({ rules: () => ports.rules(), setOf: (path) => ports.setOf(path), rollId: () => ports.randomId() });
    this.share = new RollShare({
      send: (body, to) => ports.send(body, to), showGmRolls: () => true, named: () => null, players: () => ports.players(), alias: (id) => id,
      logged: (roll, source) => ports.logged({ ...roll, ...rollFaceOf(source, {}) }),
    });
    this.rolls = new PlayerRolls({
      context: (from) => ({ scene: NO_SCENE, mapPath: OFF_MAP_VIEW, listedToken: () => undefined, ownerOf: () => undefined, tokens: {}, character: characterToken(ports.character(from)) }),
      dice: () => this.dice,
      rollAs: (who, run, notes) => this.share.rollAs(who, run, notes),
      quietRoll: (formula, set, setAppearance, advantage) => this.quietRoll(formula, set, setAppearance, advantage),
      request: (from, answer) => ports.request(from, answer),
      logged: (roll) => ports.logged(roll),
      alias: () => null, send: (body, to) => ports.send(body, to), now: () => ports.now(),
    });
    this.share.start(this.dice);
    this.dice.on('dice-rolled', (result) => ports.thrown(result));
  }

  /** A player's roll while no scene is shared; false for anything else. */
  receive(from: string, body: unknown): boolean {
    const message = parsePlayerMessage(body);
    if (message?.t !== 'roll') return false;
    this.rolls.receive(from, message);
    return true;
  }

  /** Tells a player, or each at the table, the dice they roll with now, where they were told others. One who only just joined is not among those at the table yet, and is named. */
  tell(to?: string): void {
    for (const player of to === undefined ? this.ports.players() : [to]) {
      const dice = sharedRollDice(this.ports.setOf(this.ports.character(player)?.statblockPath ?? undefined) ?? this.ports.rules());
      const key = JSON.stringify(dice);
      if (this.told.get(player) === key) continue;
      this.told.set(player, key);
      this.ports.send({ t: 'table-dice', dice }, player);
    }
  }

  /** A page that reaches the table anew was told nothing; all of them without a player. */
  forget(player?: string): void {
    if (player === undefined) this.told.clear();
    else this.told.delete(player);
  }

  quietRoll(formula: string, set?: DiceSet, setAppearance?: true, advantage?: AdvantageSide): SharedRoll | null {
    return quietRoll(formula, set ?? this.ports.rules(), this.ports.randomId(), Date.now(), undefined, setAppearance, advantage);
  }

  /** Runs a GM's public roll from the log on these dice; false where nothing was rolled. */
  rollAsGm(run: (dice: DiceSource) => boolean, notes: RollNotes): boolean {
    let rolled = false;
    this.share.rollAs('gm', () => {
      rolled = run(this.dice);
    }, notes, true);
    return rolled;
  }

  /** Nobody speaks as a token where no map has one. */
  speaker(): Promise<SpokenAs | null> {
    return Promise.resolve(null);
  }
}
