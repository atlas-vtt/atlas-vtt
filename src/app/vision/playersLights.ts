/**
 * What of a level's lights players get. A hidden token is unknown to them, and so is all it carries: its own light
 * (or darkness) and the aura around it. Whatever is worked out for players from a level's lights (what they see, what they
 * remember, which walls and lights they are sent) starts from these tokens and measurements. An area grouped with a
 * hidden token is not carried: it is a mark of the map with an audience of its own, and players see it burn.
 */

import { readEmission } from '../lighting/lightingObjects';
import { isAura } from '../measure/keptMeasures';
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

const shining = new WeakMap<Tokens, { readonly measures: readonly KeptMeasure[]; readonly shine: boolean }>();

/** Whether a hidden token lights (or darkens) the level: a view that shows its light shows more than players get. */
export function hiddenTokensShine(tokens: Tokens, measures: readonly KeptMeasure[]): boolean {
  let known = shining.get(tokens);
  if (known?.measures !== measures) {
    const shine = Object.values(tokens).some((token) => carries(token) && readEmission(token.light) !== null)
      || measures.some((measure) => measure.light !== undefined && isAura(measure) && isHidden(tokens[measure.follows]));
    shining.set(tokens, (known = { measures, shine }));
  }
  return known!.shine;
}
