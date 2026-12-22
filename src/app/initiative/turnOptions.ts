/**
 * The GM's choices for what a turn change does, kept in Atlas' settings (`data.json`) and so the
 * same on every device: a banner names the turn (on unless switched off), online players move
 * their tokens only on their turn (off unless switched on), and their initiative rolls give their
 * combatants a number (on unless switched off). The GM's view always follows the turn.
 */
export interface InitiativeTurnOptions {
  banner: boolean;
  movesOnTurn: boolean;
  playersRoll: boolean;
}

/** The options before any choice. */
export const DEFAULT_TURN_OPTIONS: InitiativeTurnOptions = { banner: true, movesOnTurn: false, playersRoll: true };
