import type { AdvantageSide, DiceSet } from '../../types/diceSetTypes';
import type { PlayerRoll, RollAnswer, SharedRoll } from '../protocol/index.ts';
import type { CollectionLookup } from '../../gameSystems/mapRules';
import type { DiceSource } from './atlasDice.ts';
import type { SceneState, SceneStore } from './atlasView.ts';
import { rollFaceOf } from './log/logEntries.ts';
import type { SpokenAs } from './log/TableLog.ts';
import { LogSpeakers } from './logSpeakers.ts';
import { PlayerInitiative } from './PlayerInitiative.ts';
import { InitiativeAsks } from './initiativeAsks.ts';
import { PlayerRolls } from './PlayerRolls.ts';
import { hiddenFromPlayers } from '../../perception/framePerception';
import { gatedStatblocks } from './book/statblockGate.ts';
import { whenRollLanded } from '../../dice3d/rollsInFlight';
import { mapDiceShelf, pinnedDesignedRoll } from './diceRowShare.ts';
import { quietRoll } from './quietRoll.ts';
import { RollShare, type NamedToken, type RollNotes } from './RollShare.ts';
import type { SceneSharePorts } from './sceneSharePorts.ts';
import { ownerIn } from './seatSource.ts';

/** What the dice read of the rest of the shared scene: the token lists of its floors. */
export interface SceneDiceParts {
  /** The random id players know a token by. */
  alias(tokenId: string): string;
  /** The scene of the token list player `player` was last sent (their floor's), or null while none is. */
  listedScene(player: string): string | null;
  /** The GM id of a token in the list player `player` was last sent, by the id players know it by. */
  listedToken(player: string, alias: string): string | undefined;
  /** The GM id of a combatant beside the map, by the id players know it by; undefined for any other. */
  besideToken(player: string, alias: string): string | undefined;
  /** The id players know a token by, while it is in a list they were sent. */
  listedAlias(tokenId: string): string | undefined;
  /** What players are asked for in the tracker reads otherwise, though neither the scene nor Atlas changed. */
  asksChanged(): void;
  /** A token of the scene as the players' frame shows it now, and who sees it; null when nobody does. */
  namedToken(mapPath: string, tokenId: string): NamedToken | null;
}

/**
 * The shared scene's rolls and speakers: every roll of the tab to the players and the log
 * (`RollShare`), players' rolls made by the GM's Atlas (`PlayerRolls`), the GM's rolls from the log,
 * rolls in a message and private rolls rolled quietly, and the tokens authors speak as (`LogSpeakers`).
 */
export class SceneDice {
  private readonly store: SceneStore;
  private readonly ports: SceneSharePorts;
  private readonly share: RollShare;
  private readonly rolls: PlayerRolls;
  private readonly speakers: LogSpeakers;
  private readonly parts: SceneDiceParts;
  /** The initiative the GM asks players for. */
  readonly asks: InitiativeAsks;
  private readonly playersNumbers: PlayerInitiative;
  /** Where the shared map's rules are looked up, as last read: the view's, whatever scene it shows. */
  private collections: CollectionLookup | null = null;

  constructor(store: SceneStore, ports: SceneSharePorts, parts: SceneDiceParts) {
    this.store = store;
    this.ports = ports;
    this.parts = parts;
    const seats = ports.seats;
    this.share = new RollShare({
      send: (body, to) => ports.send(body, to),
      showGmRolls: () => ports.atlas().settings.showDiceRolls,
      named: (origin) => parts.namedToken(origin.mapPath, origin.tokenId),
      players: () => seats?.onlinePlayers() ?? [],
      alias: (id) => parts.alias(id),
      logged: (roll, source) => ports.logRoll?.({ ...roll, ...rollFaceOf(source, store.getState().objects.tokens) }),
    });
    this.asks = new InitiativeAsks(store, { mapLayers: () => ports.tab().mapLayers(), atlas: () => ports.atlas(), readStatblock: ports.initiativeStatblock, changed: () => parts.asksChanged(), setTimer: (run, ms) => ports.setTimer(run, ms) });
    this.playersNumbers = new PlayerInitiative(this.asks, {
      nameOf: (player) => ports.nameOf?.(player) ?? null,
      statblocks: gatedStatblocks,
      landed: whenRollLanded,
    });
    this.rolls = new PlayerRolls({
      initiative: this.playersNumbers,
      context: (from) => ({
        scene: parts.listedScene(from),
        mapPath: store.getState().mapPath,
        listedToken: (alias) => parts.listedToken(from, alias) ?? parts.besideToken(from, alias),
        ownerOf: ownerIn(seats, store),
        tokens: store.getState().objects.tokens,
        character: this.knowsOwnToken(from) ? null : ports.characterOf?.(from) ?? null,
      }),
      dice: () => ports.tab().dice(),
      rollAs: (who, run, notes) => this.share.rollAs(who, run, notes),
      quietRoll: (formula, set, setAppearance, advantage) => this.quietRoll(formula, set, setAppearance, advantage),
      request: (from, answer) => ports.rollRequest?.(from, answer) ?? null,
      pinnedRoll: (id) => pinnedDesignedRoll(mapDiceShelf(this.lookup(), store.getState().mapPath), id),
      logged: (roll) => ports.logRoll?.(roll),
      alias: (id) => parts.alias(id),
      send: (body, to) => ports.send(body, to),
      now: () => ports.now(),
    });
    this.speakers = new LogSpeakers((path) => ports.readImage(path), ports.stored);
  }

  start(): void {
    this.share.start(this.ports.tab().dice());
    this.asks.start();
    this.lookup();
  }

  stop(): void {
    this.share.stop();
    this.asks.stop();
  }

  /** The scene changed, the GM leaves it (`state` is held then, told while the store still takes writes) or is back on it. */
  sceneChanged(state: SceneState): void {
    if (state.held === true) this.playersNumbers.landNow();
    else this.asks.held.sceneChanged();
  }

  /** Reads the speakers' artwork again: its reference may go out another way now (without a stored id). */
  refreshArt(): void {
    this.speakers.clear();
  }

  receive(from: string, message: PlayerRoll | RollAnswer): void {
    if (message.t === 'roll') this.rolls.receive(from, message);
    else this.rolls.answer(from, message);
  }

  private lookup(): CollectionLookup | null {
    this.collections = this.ports.tab().mapLayers()?.rules() ?? this.collections;
    return this.collections;
  }

  /** Whether the player sees a token of theirs in the scene: one they do not see must not show by the dice they roll. */
  private knowsOwnToken(player: string): boolean {
    return Object.entries(this.store.getState().objects.tokens).some(([id, token]) => !hiddenFromPlayers(token) && this.parts.listedAlias(id) !== undefined && this.ports.seats?.ownerOf(id, token) === player);
  }

  /** The token `who` may speak as in the log by `key`, or null (`LogSpeakers`). */
  speaker(who: string, key: string): Promise<SpokenAs | null> {
    const { parts } = this;
    const seats = this.ports.seats;
    return this.speakers.speaker(who, key, {
      tokens: this.store.getState().objects.tokens,
      listedToken: (alias) => parts.listedToken(who, alias),
      listedAlias: (tokenId) => parts.listedAlias(tokenId),
      ownerOf: ownerIn(seats, this.store),
    });
  }

  /** A formula rolled by the shared map's rules without a throw; null where it does not roll or the tab has no dice now. */
  quietRoll(formula: string, set?: DiceSet, setAppearance?: true, advantage?: AdvantageSide): SharedRoll | null {
    const dice = this.ports.tab().dice();
    return dice === null ? null : quietRoll(formula, set ?? dice.rules(), this.ports.randomId(), Date.now(), undefined, setAppearance, advantage);
  }

  /**
   * Runs a GM's public roll on the shared tab's dice, carrying `notes` into the log; false where the
   * tab has no dice or nothing was rolled. The GM chose to show it, so players see it whatever the
   * player view's "show dice rolls" setting says.
   */
  rollAsGm(run: (dice: DiceSource) => boolean, notes: RollNotes): boolean {
    const dice = this.ports.tab().dice();
    if (dice === null) return false;
    let rolled = false;
    this.share.rollAs('gm', () => {
      rolled = run(dice);
    }, notes, true);
    return rolled;
  }
}
