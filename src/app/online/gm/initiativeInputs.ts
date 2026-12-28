import { MAX_COMBATANTS, MAX_INSTANCE_NUMBER, MAX_NAME, type AssetRef, type SharedCombatant, type SharedInitiative, type SharedSide, type SharedSideTurn } from '../protocol/index.ts';
import { isBuiltInSide } from '../../gameSystems/initiativeSideRules';
import type { RulesLookup } from '../../gameSystems/mapRules';
import { initiativeForPlayers, playerSegments, type PlayerInitiativeList } from '../../services/playerInitiativeList';
import { sharedConditions } from './tokenUI.ts';
import type { TokenEntity } from '../../types';
import type { SystemPreset } from '../../types/systemPresetTypes';
import type { ViewState } from '../../types/viewState';
import { ringColour } from './scenePicture.ts';
import { cardArtOf } from '../../initiative/art/cardArt';
import { lookSource } from '../../tokenLooks/lookSource';
import type { ShownLook } from '../../tokenLooks/shownLook';
import { hasInitiative } from '../../initiative/awaitingInitiative';
import { nameplateShownToPlayers } from '../../pixi/token-renderer/nameplateVisibility';

/** What the players' initiative list is made of. */
export interface InitiativeInputs {
  readonly state: Partial<Pick<ViewState, 'initiative' | 'initiativeTrackerOpen' | 'tokenSettings'>> & { readonly mapPath: string | null; readonly objects: { readonly tokens: Readonly<Record<string, TokenEntity>> } };
  /** The player view's initiative switch (`showInitiative`). */
  readonly shown: boolean;
  /** The player view's switch for the initiative numbers: without it none leaves the GM. Off unless said. */
  readonly showNumbers?: boolean;
  /** The player view's nameplate switch: without it no name is sent, with it the names the GM's map shows (`nameplateShownToPlayers`). */
  readonly showNames: boolean;
  /** The GM's choice that the lists start at the turn during a fight; off unless said. */
  readonly fromTurn?: boolean;
  /** The GM switched the turn banner off; on unless said. */
  readonly bannerOff?: boolean;
  /** Players move tokens that fight only on their turn; off unless said. */
  readonly movesOnTurn?: boolean;
  /** The edge the GM docked the lists at; the right one unless said. */
  readonly dock?: 'left' | 'right';
  /** The number a combatant's look-alike badge shows the players, or null without one; none are sent without it. */
  badge?(tokenId: string): number | null;
  /** The id players know a token by while it is in their token list (`TokenShare.listedAlias`); none for any other. */
  tokenAlias?(tokenId: string): string | undefined;
  /** The id players know a combatant beside the map by (`TokenShare.besideAlias`), so its owner finds it among their own; none for any other. */
  besideAlias?(tokenId: string): string | undefined;
  /** Where the map's rules are looked up; without it the default rules and no hit points. */
  readonly rules: RulesLookup | null;
  /** The game system presets the map's rules may name (`systemPresetsOf`), the user's among them, as the player window reads them. */
  readonly presets: readonly SystemPreset[];
  /** A portrait's artwork as players are sent it, by vault path; null while unknown. */
  art(path: string): AssetRef | null;
  /** What is told of the cards, each in its last art while the next is read (`LastTold`), so a card without art has none; without it each is told as far as it is read. */
  keep?(cards: readonly InitiativeCard[]): SharedCombatant[];
}

/** A combatant's card as it is told now. */
export interface InitiativeCard {
  readonly entryId: string;
  readonly tokenId: string | undefined;
  /** The vault path of the art it shows; empty for none. */
  readonly art: string;
  readonly told: SharedCombatant;
}

/** A number players are sent: finite and within the protocol's bound. */
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e9;

/** A look-alike number as players are sent it: a whole number within the protocol's bound, else none. */
function instanceOf(badge: number | null): { instance?: number } {
  return badge !== null && Number.isInteger(badge) && badge >= 1 && badge <= MAX_INSTANCE_NUMBER ? { instance: badge } : {};
}

/** The vault path of the bare art a combatant's card shows, as Atlas's player window shows it (`cardArtOf`): its token's look's whole picture, else the entry's art; empty for none. */
function artPathOf(look: ShownLook | null, imagePath: unknown): string {
  const own = typeof imagePath === 'string' ? imagePath : '';
  return look === null ? own : cardArtOf(look, own).path;
}

/** The token a card brings into view, where the players know it. */
function aliasOf(alias: string | undefined): { token?: string } {
  return alias === undefined ? {} : { token: alias };
}

/** The token of a combatant beside the map, where the players know it. */
function besideOf(alias: string | undefined): { beside?: string } {
  return alias === undefined ? {} : { beside: alias };
}

/** The side older pages group a combatant under: the players', or the opponents' for every other side. */
const legacySide = (side: string): SharedSide => (side === 'players' ? 'players' : 'opponents');

/** The sides as the players' list heads its groups, in the order they act this round. */
function sharedSides(list: PlayerInitiativeList, showNumbers: boolean): SharedSideTurn[] {
  return list.sides.map((side) => ({
    id: side.id,
    name: side.name.slice(0, MAX_NAME),
    roll: showNumbers && finite(side.roll) ? side.roll : null,
    turn: list.isActive && side.active,
  }));
}

/** The side with the turn as older pages read it: one of the built-in two, else none. */
function legacyActiveSide(list: PlayerInitiativeList): SharedSide | null {
  if (!list.bySides || !list.isActive) return null;
  const active = list.sides.find((side) => side.active && isBuiltInSide(side.id));
  return active ? legacySide(active.id) : null;
}

/**
 * The players' initiative list (`initiativeForPlayers`) as online players are sent it: also before a fight starts,
 * while the GM's tracker is open and the player view shows it; names only where players see the nameplate. Nothing of
 * a hidden token's entry is read.
 */
export function sharedInitiative(inputs: InitiativeInputs): SharedInitiative | null {
  const { state } = inputs;
  const list = initiativeForPlayers(state, { lookup: inputs.rules, presets: inputs.presets }, { showInitiative: inputs.shown, beforeFight: true });
  if (list === null) return null;
  const showNumbers = inputs.showNumbers === true;
  const shownNumber = (entry: (typeof list.combatants)[number]['entry']): number => {
    if (!showNumbers) return 0;
    // A dealt card stands where the number does
    const value = list.byCards ? entry.card ?? 0 : entry.initiative;
    return finite(value) ? value : 0;
  };
  // Who acts in the next round, where the list starts at the turn
  const fromTurn = inputs.fromTurn === true;
  const nextRound = new Set(playerSegments(list, fromTurn).flatMap((segment) => (segment.kind === 'group' && segment.key === 'next' ? segment.items : [])));
  const mapShowsNameplates = state.tokenSettings?.showNameplates ?? false;
  const cards = list.combatants.slice(0, MAX_COMBATANTS).map((combatant): InitiativeCard => {
    const { entry, token } = combatant;
    const placed = entry.tokenId === undefined ? undefined : state.objects.tokens[entry.tokenId];
    const look = placed === undefined ? null : lookSource.shownLook(placed);
    const art = artPathOf(look, entry.imagePath);
    const told: SharedCombatant = {
      initiative: shownNumber(entry),
      name: nameplateShownToPlayers(token, mapShowsNameplates, inputs.showNames) && typeof entry.name === 'string' ? entry.name.slice(0, MAX_NAME) : null,
      turn: entry.order === list.turnOrder,
      sitsOut: entry.sitsOut === true,
      ...(entry.delayed === true ? { delayed: true } : {}),
      ...(token.defeated ? { defeated: true } : {}),
      // In a fight by cards a combatant is numbered once it holds a card
      ...(!showNumbers || (list.byCards ? entry.card !== undefined : hasInitiative(entry)) ? {} : { unnumbered: true }),
      art: art === '' ? null : inputs.art(art),
      ring: (look === null ? token.showRing : look.ring !== null) ? { colour: token.ringColor ? ringColour(token.ringColor) : null } : null,
      side: legacySide(token.side),
      ...(isBuiltInSide(token.side) ? {} : { sideId: token.side }),
      hp: token.hp !== null && finite(token.hp.current) && finite(token.hp.max) ? { current: token.hp.current, max: token.hp.max } : null,
      ...(nextRound.has(combatant) ? { nextRound: true } : {}),
      ...(token.conditions?.length ? { conditions: sharedConditions(token.conditions) } : {}),
      // A player at the table has no token: no badge, no alias
      ...instanceOf(entry.tokenId === undefined ? null : inputs.badge?.(entry.tokenId) ?? null),
      ...aliasOf(entry.tokenId === undefined ? undefined : inputs.tokenAlias?.(entry.tokenId)),
      ...besideOf(entry.tokenId === undefined ? undefined : inputs.besideAlias?.(entry.tokenId)),
    };
    return { entryId: entry.id, tokenId: entry.tokenId, art, told };
  });
  return {
    isActive: list.isActive,
    round: finite(list.round) ? list.round : 0,
    bySides: list.bySides,
    firstSide: list.firstSide,
    activeSide: legacyActiveSide(list),
    ...(list.bySides ? { sides: sharedSides(list, showNumbers) } : {}),
    ...(list.byCards ? { byCards: true as const } : {}),
    ...(showNumbers ? { numbers: true as const } : {}),
    combatants: inputs.keep?.(cards) ?? cards.map(({ told }) => told),
    ...(inputs.keep ? { keeps: true as const } : {}),
    ...(fromTurn ? { fromTurn: true } : {}),
    ...(inputs.bannerOff === true ? { bannerOff: true } : {}),
    ...(inputs.movesOnTurn === true ? { movesOnTurn: true } : {}),
    ...(inputs.dock === 'left' ? { dock: 'left' as const } : {}),
  };
}
