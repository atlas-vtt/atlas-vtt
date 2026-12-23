import { COLOUR_PATTERN, MAX_COORDINATE, MAX_NAME, MAX_TOKEN_CELLS, MAX_TOKEN_SIZE, MAX_TOKENS, type AssetRef, type Claim, type SharedToken, type SharedTokenMove, type SnapGrid } from '../protocol/index.ts';
import { hiddenFromPlayers } from '../../perception/framePerception';
import { getTokenRingOuterDiameter } from '../../pixi/token-renderer/tokenRingMetrics';
import { nameplateShownToPlayers } from '../../pixi/token-renderer/nameplateVisibility';
import { computeTokenPixelSize, computeTokenStrokeWidth } from '../../pixi/token-renderer/tokenSizing';
import type { ShownRollToken } from '../../services/playerRollSource';
import type { ShownLook } from '../../tokenLooks/shownLook';
import type { TokenEntity } from '../../types';
import type { GridState } from '../../types/gridTypes';
import { tokenUIOf, type TokenRules } from './tokenUI.ts';

/** What the players' token list is made of. */
export interface PictureInputs {
  readonly tokens: Readonly<Record<string, TokenEntity>>;
  /** The scene's tokens on every level, among which one may follow another; those of `tokens` without. */
  readonly everyLevel?: Readonly<Record<string, TokenEntity>>;
  /** The tokens the players' frame shows (`playerRollTokens`): only these are sent. */
  readonly shown: ReadonlyMap<string, ShownRollToken>;
  /** The grid's cell size in world pixels, by which tokens are sized. */
  readonly gridSize: number;
  /** Whether players see token names (Atlas's nameplate setting for the player view); without, only player tokens' names are sent. */
  readonly showNames: boolean;
  /** The scene's Show nameplates: with `showNames`, players see the names the GM's map shows (`nameplateShownToPlayers`). */
  readonly mapShowsNameplates: boolean;
  /** What players may know of a token: a player token, or the GM's. */
  claimOf(tokenId: string, token: TokenEntity): Claim;
  /** The artwork at a vault path as players are sent it, or null while it is unknown or cannot be sent. */
  art(path: string): AssetRef | null;
  /** The video the art at a vault path is, as players are sent it; null for art that is no video and while it is unknown or cannot be sent. Without it none goes. */
  video?(path: string): AssetRef | null;
  /** The random id players know a token by. */
  alias(tokenId: string): string;
  /** The map's resource and condition definitions, by which bars and condition badges are drawn. */
  readonly rules: TokenRules;
  /** The GM's number on a token's instance badge, or null where players are shown none. */
  badge(tokenId: string): number | null;
  /** The tokens players are told hold the turn (`sharedTurnTokens`); none without. */
  readonly turn?: ReadonlySet<string>;
  /** The tokens that fight and may not move now, for they do not hold the turn (`movesOutOfTurn`); none without. */
  readonly held?: ReadonlySet<string>;
  /** A token's speed and what it moved this turn (`sharedTokenMove`), or null for a token that tells none; without it none does. */
  move?(token: TokenEntity): SharedTokenMove | null;
  /**
   * The look a token wears and its name in the table that goes with the list (`LookTable`), undefined where it wears
   * none players are sent; without it every token shows Atlas's ring or none, as its switch says.
   */
  look?(token: TokenEntity): { readonly shown: ShownLook; readonly name: string | undefined };
}

const WHITE = '#ffffff';

/** A colour as players are sent it: `#rrggbb` (a `#rgb` written out), or null for none or anything else. */
export function hexColour(colour: string | undefined): string | null {
  const value = (colour ?? '').trim().toLowerCase();
  const full = /^#[0-9a-f]{3}$/.test(value) ? `#${[...value.slice(1)].map((digit) => digit + digit).join('')}` : value;
  return COLOUR_PATTERN.test(full) ? full : null;
}

/** A ring colour as players are sent it: `#rrggbb`, white where the token names none or something else. */
export function ringColour(colour: string | undefined): string {
  return hexColour(colour) ?? WHITE;
}

/**
 * The colour a token sends beside its look (`SharedToken.lookColour`): where it wears no ring, whose colour would carry
 * it, and its look dyes something; none otherwise.
 */
export function lookColourOf(look: ShownLook): Pick<SharedToken, 'lookColour'> {
  const colour = look.ring === null && look.effects.some(({ tinted }) => tinted) ? hexColour(look.colour ?? undefined) : null;
  return colour === null ? {} : { lookColour: colour };
}

/**
 * Whether players are sent a token's name: always for a player token or a token a player has (they pick
 * theirs by name), else only while Atlas shows players its nameplate.
 */
export const nameSent = (claim: Claim, nameplate: boolean): boolean => claim !== null || nameplate;

/** A place as players are sent it: to a hundredth of a world pixel, finer than any screen shows; more digits only cost bytes. */
export const roundPlace = (value: number): number => Math.round(value * 100) / 100;

const finiteOr = (value: number | undefined, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
/** A token's rotation as players are sent it: degrees in [0, 360), 0 for none. */
export const sharedRotation = (rotation: number | undefined): number => ((finiteOr(rotation, 0) % 360) + 360) % 360;
const onMap = (value: number): boolean => Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE;

/**
 * Whom a player token follows, as players are told it: the token itself where they see it, that there
 * is one where they do not (whoever plays the follower may let it go all the same), and nothing of a
 * token hidden from them, behind which it goes nowhere they see.
 */
function sharedFollows(inputs: PictureInputs, { follows }: TokenEntity): Pick<SharedToken, 'follows'> {
  if (follows === undefined) return {};
  if (inputs.shown.has(follows)) return { follows: inputs.alias(follows) };
  const leader = (inputs.everyLevel ?? inputs.tokens)[follows];
  return leader === undefined || hiddenFromPlayers(leader) ? {} : { follows: true };
}

/**
 * The tokens the players see, as the GM's map draws them: centre, artwork diameter, rotation,
 * artwork, name, ring, claim, instance badge and what Atlas's player window draws around a creature
 * (`tokenUIOf`), in drawing order (`layer`, the last on top; the topmost `MAX_TOKENS`). Nothing of a token the
 * players' frame does not show is read.
 */
export function sharedTokens(inputs: PictureInputs): SharedToken[] {
  const stroke = computeTokenStrokeWidth(inputs.gridSize);
  const shared: { readonly layer: number; readonly token: SharedToken }[] = [];
  for (const [id, shown] of inputs.shown) {
    const token = inputs.tokens[id];
    if (token === undefined || !onMap(token.x) || !onMap(token.y)) continue;
    const cells = finiteOr(token.size, 1) || 1;
    const size = computeTokenPixelSize(inputs.gridSize, cells);
    if (!(size > 0 && size <= MAX_TOKEN_SIZE && cells > 0 && cells <= MAX_TOKEN_CELLS)) continue;
    const claim = inputs.claimOf(id, token);
    const nameplate = nameplateShownToPlayers(token, inputs.mapShowsNameplates, inputs.showNames);
    const name = shown.name === null || !nameSent(claim, nameplate) ? null : shown.name.slice(0, MAX_NAME);
    const move = inputs.move?.(token);
    const video = shown.imagePath === undefined ? null : inputs.video?.(shown.imagePath);
    const look = inputs.look?.(token);
    // An older page draws Atlas's own ring wherever the look has any, in the token's colour.
    const ringed = look === undefined ? shown.showRing : look.shown.ring !== null;
    shared.push({
      layer: finiteOr(token.layer, 0),
      token: {
        id: inputs.alias(id),
        x: roundPlace(token.x),
        y: roundPlace(token.y),
        size,
        cells,
        rotation: sharedRotation(token.rotation),
        art: shown.imagePath === undefined ? null : inputs.art(shown.imagePath),
        ...(video && { video }),
        name,
        ring: ringed ? { colour: ringColour(look?.shown.colour ?? shown.ringColor), size: getTokenRingOuterDiameter(size, stroke) } : null,
        claim,
        badge: inputs.badge(id),
        // Atlas's player window shows the nameplates the GM's map shows while its own setting is on, player tokens included.
        ui: tokenUIOf(token, inputs.rules, nameplate && name !== null),
        ...(inputs.turn?.has(id) ? { turn: true as const } : {}),
        ...(inputs.held?.has(id) ? { held: true as const } : {}),
        ...(move ? { move } : {}),
        ...(claim === null ? {} : sharedFollows(inputs, token)),
        ...(look?.name !== undefined && { look: look.name, ...lookColourOf(look.shown) }),
      },
    });
  }
  return shared.sort((a, b) => a.layer - b.layer).slice(-MAX_TOKENS).map(({ token }) => token);
}

/** The grid players' tokens snap to as Atlas's drop snaps them (`snapToGrid`, on unless switched off), or null. */
export function snapGridOf(grid: Pick<GridState, 'type' | 'size' | 'offsetX' | 'offsetY' | 'snapToGrid'> | null): SnapGrid | null {
  if (grid === null || !(grid.snapToGrid ?? true) || !onMap(grid.size) || !(grid.size > 0)) return null;
  const offsetX = finiteOr(grid.offsetX, 0);
  const offsetY = finiteOr(grid.offsetY, 0);
  if (!onMap(offsetX) || !onMap(offsetY)) return null;
  return { type: grid.type ?? 'square', size: grid.size, offsetX, offsetY };
}
