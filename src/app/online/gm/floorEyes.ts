import { everyLevelObjects, levelObjects } from '../../levels/levelObjects';
import { tokenVisionOn } from '../../lighting/sceneLightingOptions';
import { mapTokens, type TokenHolder } from '../../tokens/offMap';
import type { TokenEntity } from '../../types';
import type { SightRules } from '../../vision/sightRules';
import { PLAYER_SIGHT_POLICY, sceneHasVision, sightPolicyFor } from '../../vision/tokenSightPolicy';
import { isLit } from './atlasLighting.ts';
import type { SceneState } from './atlasView.ts';
import { hiddenFromPlayers } from '../../perception/framePerception';

/**
 * Whose sight a player sees a floor through: the whole party's, or only that of `tokens`, their own characters
 * there that see and those of the players the GM lets them see together with. A player whose `tokens` are none sees nothing live, as Foundry shows a user without a vision
 * source nothing: only what they remember. `owns` are all their tokens there that are not hidden, seeing or not,
 * which their picture always shows, as an owner always sees their own token, and those they see through, as the
 * party's picture shows its own.
 */
export type Eyes = { readonly kind: 'party' } | { readonly kind: 'player'; readonly player: string; readonly tokens: readonly string[]; readonly owns: readonly string[] };

export const PARTY_EYES: Eyes = Object.freeze({ kind: 'party' });

/** The key of a player's own eyes among a floor's pictures. */
export const playerEyesKey = (player: string): string => `player:${player}`;

/** The key of a set of eyes among a floor's pictures. */
export const eyesKey = (eyes: Eyes): string => (eyes.kind === 'party' ? '' : playerEyesKey(eyes.player));

export interface EyesInputs {
  /** The floor's state: the shared scene with this floor shown. */
  readonly state: SceneState;
  /** Whether every player sees through every player character's sight (the GM's Shared vision). */
  readonly sharedVision: boolean;
  /** The map's sight rules, which tell a defeated token; undefined while they cannot be read. */
  readonly rules: SightRules | undefined;
  ownerOf(tokenId: string, token: TokenEntity): string | undefined;
  /** The group a player sees together with (the GM's choice); undefined for one who sees alone. */
  sightGroupOf?(player: string): number | undefined;
}

/** What sight on a scene is decided from: its lighting and its tokens, on every level. */
export type SightScene = Pick<SceneState, 'lighting'> & { readonly objects: TokenHolder<TokenEntity> };

/** Whether sight hides anything of the floor: not in an unlit scene, one without token vision or one where no token has vision at all. */
export const sightHides = (state: SightScene): boolean => isLit(state) && tokenVisionOn(state.lighting) && sceneHasVision(mapTokens(everyLevelObjects(state)));

/**
 * Whose sight each of `players` sees the floor through. Without Shared vision every player sees through their
 * own tokens on the floor that give sight (`sightPolicyFor`: not hidden, not defeated, vision on), and one
 * with none there (a spectator, a fallen character) through none; the players of a group see through each other's
 * too, one who is away through theirs all the same. Where sight hides nothing (`sightHides`)
 * all of its players share the party's picture.
 */
export function floorEyes(inputs: EyesInputs, players: readonly string[]): Map<string, Eyes> {
  const { state } = inputs;
  if (inputs.sharedVision || !sightHides(state)) return new Map(players.map((player) => [player, PARTY_EYES]));
  const { givesSight } = sightPolicyFor(PLAYER_SIGHT_POLICY, inputs.rules);
  const seeing = new Map<string, string[]>();
  const owning = new Map<string, string[]>();
  for (const [id, token] of Object.entries(mapTokens(levelObjects(state)))) {
    const owner = hiddenFromPlayers(token) ? undefined : inputs.ownerOf(id, token);
    if (owner === undefined) continue;
    owning.set(owner, [...(owning.get(owner) ?? []), id]);
    if (givesSight(token)) seeing.set(owner, [...(seeing.get(owner) ?? []), id]);
  }
  const inGroup = new Map<number, string[]>();
  for (const [owner, tokens] of seeing) {
    const group = inputs.sightGroupOf?.(owner);
    if (group !== undefined) inGroup.set(group, [...(inGroup.get(group) ?? []), ...tokens]);
  }
  const seenBy = (player: string): string[] => {
    const group = inputs.sightGroupOf?.(player);
    return (group === undefined ? seeing.get(player) : inGroup.get(group)) ?? [];
  };
  return new Map(players.map((player) => {
    const tokens = seenBy(player);
    return [player, { kind: 'player', player, tokens, owns: [...new Set([...(owning.get(player) ?? []), ...tokens])] }];
  }));
}
