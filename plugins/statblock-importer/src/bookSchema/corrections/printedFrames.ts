import type { SchemaRead } from '../bookSchema';
import type { FrameCorrection, TokenRole, TokenValue, TokenValues } from '../schemaTypes';
import { LISTED } from '../tokenValues';

/**
 * Stretches set as printed change the statblock they were said of and nothing else: every other statblock, and what a
 * token takes from this one, is as it was read without them.
 */

const PRINTED_LIST = 'as printed';

/** What the token takes, though its line may now be part of a stretch: then it is a number out of a list, which the sheet shows as the line it is. */
function keptTokens(before: TokenValues, now: TokenValues): TokenValues {
  return Object.fromEntries(Object.entries(before).map(([role, token]): [string, TokenValue] => {
    const own = now[role as TokenRole];
    if (own && own.value === token.value && own.property === token.property) return [role, own];
    return [role, token.value === null ? token : { ...token, property: `${PRINTED_LIST}${LISTED}${role}` }];
  }));
}

/** The book read by `read` with all corrections, the stretches as printed laid over what the others make of it. */
export function withPrinted(corrections: readonly FrameCorrection[], read: (corrections: readonly FrameCorrection[]) => SchemaRead): SchemaRead {
  const frames = new Set(corrections.flatMap(({ frame, correction }) => (correction.kind === 'printed' ? [frame] : [])));
  const plain = read(corrections.filter(({ correction }) => correction.kind !== 'printed'));
  if (frames.size === 0) return plain;
  const laid = read(corrections);
  return {
    blocks: plain.blocks.map((block, at) => (frames.has(at) ? laid.blocks[at] ?? block : block)),
    tokens: plain.tokens.map((own, at) => (frames.has(at) ? keptTokens(own, laid.tokens[at] ?? {}) : own)),
    changed: corrections.map(({ correction }, at) => (correction.kind === 'printed' ? laid.changed[at] : plain.changed[corrections.slice(0, at).filter((each) => each.correction.kind !== 'printed').length]) ?? []),
  };
}
