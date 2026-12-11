import type { DiceRollOrigin } from '../types/diceRollOrigin';
import type { DiceRollResult } from '../types/diceTypes';
import { nameShownToPlayers } from '../pixi/token-renderer/nameplateVisibility';
import { tokenDisplayName } from '../pixi/token-renderer/tokenDisplayName';
import type { PreparedDiceRoll, RollSourcePresentation } from '../react/components/dice/diceSourcePresentation';
import type { PortraitLook } from '../packages/components/shared/TokenPortrait';
import type { TokenEntity } from '../types';

/** A token the players' picture shows, as a roll may name it: plain data read from the map. */
export interface ShownRollToken {
  readonly name: string | null;
  /** The token's own Show nameplate, and the scene's: whether the GM's map names it (`nameplateShownToPlayers`). */
  readonly showNameplate?: boolean;
  readonly mapShowsNameplates: boolean;
  readonly imagePath: string | undefined;
  readonly showRing: boolean;
  readonly ringColor: string | undefined;
}

/** What a token shows of itself wherever it is named: its name, artwork and ring. */
export type TokenFace = Pick<ShownRollToken, 'name' | 'imagePath' | 'showRing' | 'ringColor'>;

/** A token's face, read from the token as the scene holds it. */
export function tokenFace(token: TokenEntity): TokenFace {
  return { name: tokenDisplayName(token), imagePath: token.imagePath || undefined, showRing: token.showRing !== false, ringColor: token.ringColor };
}

/** The scene a player window shows, as rolls ask it which tokens it shows. */
export interface PlayerRollSources {
  readonly viewId: string;
  readonly mapPath: string;
  /**
   * The shown tokens among `tokenIds` (every shown token without), read from the scene as
   * it is now. Empty once the view no longer holds `mapPath` loaded.
   */
  shownTokens(tokenIds?: readonly string[]): ReadonlyMap<string, ShownRollToken>;
}

/** Answers whether the shown scene shows the token a roll came from. */
export interface RollSceneLookup {
  shownToken(origin: DiceRollOrigin): ShownRollToken | null;
}

/** How the player window shows names and pictures. */
export interface PlayerRollView {
  /** Whether players see token names (the player view's nameplate setting): then those the GM's map shows, a placeholder for the rest. */
  showNames: boolean;
  /** A displayable address of a vault image, or null when it cannot be shown. */
  imageSrc(path: string): string | null;
  /**
   * What other plugins draw on the token (`portraitLookOf`), where this view can show their pictures: the window
   * beside the GM's can, a device cannot. Fixed with the roll, as its portrait is.
   */
  look?(token: { id: string; imagePath: string; ringColor: string | undefined; showRing: boolean }): PortraitLook | undefined;
}

/**
 * A roll as the player window shows it. It names its token, with the token's name and
 * picture on the map and the ability rolled, only when its origin names that token and
 * the shown scene shows it. Otherwise players see the dice and the total and nothing of
 * who rolled, nor what for unless its roller wrote that for the table (a toolbar roll's name). The roll itself is never changed: the GM's window and the log
 * keep it whole.
 */
export function rollForPlayers(
  result: DiceRollResult,
  origin: DiceRollOrigin | undefined,
  scene: RollSceneLookup | null,
  view: PlayerRollView,
): PreparedDiceRoll {
  const source = result.source;
  if (!source) return { result, sourcePresentation: null };
  const shown = origin && source.tokenId && origin.tokenId === source.tokenId ? scene?.shownToken(origin) ?? null : null;
  // A toolbar roll's name is what its roller wrote for the table (a player's "Longsword"), never a statblock's ability.
  const ability = shown || source.type === 'toolbar' ? source.abilityName : undefined;
  return {
    result: { ...result, source: ability ? { type: source.type, abilityName: ability } : { type: source.type } },
    sourcePresentation: shown && source.tokenId ? presentationOf(shown, source.tokenId, view) : null,
  };
}

function presentationOf(shown: ShownRollToken, tokenId: string, view: PlayerRollView): RollSourcePresentation {
  const src = shown.imagePath ? view.imageSrc(shown.imagePath) : null;
  const look = shown.imagePath ? view.look?.({ id: tokenId, imagePath: shown.imagePath, ringColor: shown.ringColor, showRing: shown.showRing }) : undefined;
  return {
    name: nameShownToPlayers(shown.name, shown, shown.mapShowsNameplates, view.showNames),
    avatar: src ? { src, showRing: shown.showRing, ringColor: shown.ringColor, ...(look ? { look } : {}) } : null,
  };
}
