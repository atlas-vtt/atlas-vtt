import { fightForPlayers } from '../../../initiative/playersFight';
import type { TokenSeen } from '../../../vision/measureOrigin';
import type { LayerVisibility } from '../../playerSafeFrame';
import { TurnMarkers, type TurnMarkerDeps, type TurnMarkerState } from './TurnMarkers';

/**
 * The turn's flashes on the map, told twice: to the GM by the fight, to the players by the fight as
 * they are shown it (`fightForPlayers`), so theirs neither begin nor end with a hidden combatant's
 * turn. Each picture (the canvas, the players' frame) shows one of the two.
 */
export class TurnFlashes {
  private readonly gm: TurnMarkers;
  private readonly players: TurnMarkers;

  constructor(deps: Omit<TurnMarkerDeps, 'fight'>) {
    this.gm = new TurnMarkers({ ...deps, fight: ({ initiative }) => initiative });
    this.players = new TurnMarkers({ ...deps, fight: (state: TurnMarkerState) => fightForPlayers(state) });
    this.showOnCanvas(false, false);
  }

  /** Runs the flashes by the ticker there is now (the app's, once the renderer has one). */
  followTicker(): void {
    this.gm.followTicker();
    this.players.followTicker();
  }

  /** Works the turn out again: the collection's resources, which say who is defeated, may have changed. */
  refresh(): void {
    this.gm.refresh();
    this.players.refresh();
  }

  /**
   * Whose flashes the canvas shows: the players' while it shows their view (session view, the peek,
   * the palette's player mode), and then only where they are shown their initiative list.
   */
  showOnCanvas(playersView: boolean, listShown: boolean): void {
    this.gm.showOnCanvas(!playersView);
    this.players.showOnCanvas(playersView && listShown);
  }

  /** The flashes in the players' frame: theirs alone (`TurnMarkers.playerLayers`). */
  playerLayers(seen: TokenSeen, shown: boolean): LayerVisibility[] {
    return [...this.gm.pictureLayers(), ...this.players.playerLayers(seen, shown)];
  }

  /** A picture of the scene shows no flash. */
  pictureLayers(): LayerVisibility[] {
    return [...this.gm.pictureLayers(), ...this.players.pictureLayers()];
  }

  destroy(): void {
    this.gm.destroy();
    this.players.destroy();
  }
}
