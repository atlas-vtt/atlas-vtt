import type { LookSubject } from '../../../tokenLooks/lookSource';
import type { DiceRollResult } from '../../../types/diceTypes';

/** A roller's portrait: the token's artwork, framed as it is on the map. */
export interface DiceAvatar {
  src: string;
  showRing: boolean;
  ringColor: string | undefined;
  /** The token whose look the portrait wears, where it is drawn beside the GM's vault; else Atlas's ring by `showRing` in `ringColor`. */
  token?: LookSubject | undefined;
}

/** What a roller's portrait resolves its look from (`useTokenLook`). */
export function avatarToken({ token, showRing, ringColor }: DiceAvatar): LookSubject {
  return token ?? { imagePath: '', showRing, ringColor };
}

/** Who a shown roll names, fixed when it arrived: the name and portrait players may see. */
export interface RollSourcePresentation {
  readonly name: string | null;
  readonly avatar: DiceAvatar | null;
}

/**
 * The hook that finds a roller's portrait, handed to the roll views by whoever renders them:
 * a presented roll shows its own portrait, or none; otherwise the lookup decides.
 */
export type UseDiceAvatar = (
  source: DiceRollResult['source'],
  presentation?: RollSourcePresentation | null,
) => DiceAvatar | null;

/** Whom the GM's roll was shown to: the players as well (`players`), or the GM alone (`gm`). */
export type RollAudience = 'players' | 'gm';

/** A roll ready to show, with who it names. */
export interface PreparedDiceRoll {
  result: DiceRollResult;
  /**
   * Unset: the roller is looked up as the GM's window does. Null: the roll names nobody,
   * and nothing is looked up for it. A value: exactly this name and portrait.
   */
  sourcePresentation?: RollSourcePresentation | null;
  /**
   * Set only on the GM's own display, as "Show my rolls to players" stood when the roll
   * arrived; never in the player window, where a roll players do not see never arrives.
   */
  audience?: RollAudience;
}
