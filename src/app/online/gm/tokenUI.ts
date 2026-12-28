import { MAX_CONDITION_NAME, MAX_CONDITION_TEXT, MAX_TOKEN_CONDITIONS, MAX_TOKEN_VALUE, type SharedBar, type SharedCondition, type SharedTokenUI } from '../protocol/index.ts';
import { resolveActiveConditions, type ActiveCondition } from '../../utils/activeConditions';
import { isTokenDowned } from '../../pixi/token-renderer/isTokenDowned';
import type { ResourceDefinition } from '../../resources/resourceTypes';
import { playerAudience } from '../../resources/playerAudience';
import { visibleResources } from '../../resources/visibleResources';
import type { VisibleResource } from '../../resources/resourceTypes';
import type { TokenEntity } from '../../types';
import type { ConditionDefinition } from '../../types/collectionSettingsTypes';
import { instanceBadgeNumbers } from '../../initiative/cardInstanceNumber';

/** The map's resource and condition definitions, as the GM's token renderer reads them for its collection. */
export interface TokenRules {
  readonly resources: readonly ResourceDefinition[];
  readonly conditions: readonly ConditionDefinition[];
}

/** No definitions: what is sent while the GM's cannot be read, so nothing of a resource or condition goes out. */
export const NO_TOKEN_RULES: TokenRules = { resources: [], conditions: [] };

const HEX_COLOUR = /^#[0-9a-f]{6}$/;

const hexColour = (colour: number): string => `#${(colour & 0xffffff).toString(16).padStart(6, '0')}`;
const finiteValue = (value: number): boolean => Number.isFinite(value) && Math.abs(value) <= MAX_TOKEN_VALUE;

/** Resources as players are sent them, each with its socket. */
function sharedBars(resources: readonly VisibleResource[]): SharedBar[] {
  return resources.flatMap(({ definition, value, slot }): SharedBar[] => {
    const colour = definition.color.toLowerCase();
    if (!HEX_COLOUR.test(colour) || !finiteValue(value.current) || !finiteValue(value.max)) return [];
    return [{ colour, direction: definition.direction, defeats: definition.defeatedWhenSpent === true, current: value.current, max: value.max, slot }];
  });
}

/**
 * The resources of the token Atlas's player window draws, bars below it and wheels beside it
 * (`visibleResources` for the viewer `player`). Nothing of a resource players may not see is read.
 */
const barsOf = (token: TokenEntity, rules: TokenRules): SharedBar[] => sharedBars(visibleResources(token, rules.resources, 'player'));

/** The resources a token's own player alone sees on it: those the GM shows each player on their own (`playerAudience`). */
export function ownBarsOf(token: TokenEntity, rules: TokenRules): SharedBar[] {
  if (token.kind !== 'character') return [];
  return sharedBars(visibleResources(token, rules.resources, 'owner').filter(({ definition }) => playerAudience(definition) === 'own'));
}

/**
 * Condition badges as players are sent them, within the protocol's bounds. `names` gives each condition's name by id
 * (its definition's, without the number), for the card beside a hovered token; the initiative cards need none.
 */
export function sharedConditions(conditions: readonly ActiveCondition[], names?: ReadonlyMap<string, string>): SharedCondition[] {
  return conditions.slice(0, MAX_TOKEN_CONDITIONS).map(({ id, color, glyph, value }) => {
    const name = names?.get(id)?.trim().slice(0, MAX_CONDITION_NAME);
    return {
      colour: hexColour(color),
      glyph: glyph.kind === 'icon' ? { kind: 'icon', icon: glyph.icon } : { kind: 'text', text: glyph.text.slice(0, MAX_CONDITION_TEXT) || '?' },
      value: value !== undefined && finiteValue(value) ? value : null,
      ...(name ? { name } : {}),
    };
  });
}

/** The condition badges on a token's ring, as Atlas resolves them (`resolveActiveConditions`): those its collection defines, in order, named. */
function conditionsOf(token: TokenEntity, rules: TokenRules): SharedCondition[] {
  return sharedConditions(resolveActiveConditions(token, rules.conditions), new Map(rules.conditions.map(({ id, name }) => [id, name])));
}

/**
 * What Atlas's player window draws on a creature token besides its artwork (`UIManager.getPlayerViewLayers`):
 * the nameplate while players see names, the bars of resources players may see, the conditions and the
 * downed look. Other tokens have none.
 */
export function tokenUIOf(token: TokenEntity, rules: TokenRules, nameplate: boolean): SharedTokenUI | null {
  if (token.kind !== 'character') return null;
  return { nameplate, downed: isTokenDowned(token, rules.resources), bars: barsOf(token, rules), conditions: conditionsOf(token, rules) };
}

/**
 * The GM's look-alike numbers (`instanceBadgeNumbers`) of the tokens `shown` lets players see, by
 * token id: the number each one's badge shows them, the same on every screen. A token they do not
 * see, or one without a badge (badges off, no look-alike on its level), is not listed.
 */
export function shownBadgeNumbers(tokens: Readonly<Record<string, TokenEntity>>, shown: (id: string) => boolean, badgesOn: boolean): ReadonlyMap<string, number> {
  return new Map([...instanceBadgeNumbers(tokens, badgesOn)].filter(([id]) => shown(id)));
}
