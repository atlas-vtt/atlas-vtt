/**
 * What of a level's lights players get. A hidden token is unknown to them, and so is all it carries: its own light
 * (or darkness) and the aura around it. Whatever is worked out for players from a level's lights (what they see, what they
 * remember, which walls and lights they are sent) starts from these tokens and measurements. An area grouped with a
 * hidden token is not carried: it is a mark of the map with an audience of its own, and players see it burn.
 */

import { isAura } from '../measure/keptMeasures';
import { measureLightKey } from '../measure/measureLights';
import type { KeptMeasure } from '../measure/measureTypes';
import type { TokenEntity } from '../types';

type Tokens = Record<string, TokenEntity>;

const isHidden = (token: TokenEntity | undefined): boolean => token?.isHidden === true;

/** Each hidden token that carries a light, without it: the same object for the same token. */
const unlit = new WeakMap<TokenEntity, TokenEntity>();

function withoutLight(token: TokenEntity): TokenEntity {
  let without = unlit.get(token);
  if (without === undefined) {
    const { light: _carried, ...rest } = token;
    unlit.set(token, (without = rest as TokenEntity));
  }
  return without;
}

const carries = (token: TokenEntity): boolean => isHidden(token) && token.light !== undefined;

/** `tokens` with no light on a hidden one; the record itself where none has any. */
export function playersLightTokens(tokens: Tokens): Tokens {
  if (!Object.values(tokens).some(carries)) return tokens;
  return Object.fromEntries(Object.entries(tokens).map(([id, token]) => [id, carries(token) ? withoutLight(token) : token]));
}

/** `measures` without the auras of hidden tokens; the list itself where there are none. */
export function playersLightMeasures(measures: readonly KeptMeasure[], tokens: Tokens): readonly KeptMeasure[] {
  const hidden = (measure: KeptMeasure): boolean => isAura(measure) && isHidden(tokens[measure.follows]);
  return measures.some(hidden) ? measures.filter((measure) => !hidden(measure)) : measures;
}

/**
 * Whether a drawn picture counts a light (or darkness) players know nothing of: one that a token hidden now carries or
 * an aura around it gives, or one of a token or aura that is gone, which may have been hidden. `keys` names the picture's
 * lights (`ActiveLight.key`), which may be drawn from a scene a moment older than `tokens` and `measures`.
 */
export function countsUnknownLight(keys: readonly string[], tokens: Tokens, measures: readonly KeptMeasure[]): boolean {
  const unknown = (tokenId: string): boolean => tokens[tokenId] === undefined || isHidden(tokens[tokenId]);
  return keys.some((key) => {
    if (key.startsWith('token:')) return unknown(key.slice('token:'.length));
    if (!key.startsWith('measure:')) return false;
    const measure = measures.find(({ id }) => measureLightKey(id) === key);
    return measure === undefined || (isAura(measure) && unknown(measure.follows));
  });
}
