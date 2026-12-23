import { isPersistedMapEnvelope } from '../MapPersistence';
import type { TokenAsset } from '../AssetService';
import { carriedLook, lookLibraryOf } from '../../tokenLooks/resolveLook';
import type { TokenEntity } from '../../types';
import { toBuffer } from './bundleContent';

type Placed = Pick<TokenEntity, 'assetId' | 'imagePath' | 'look' | 'showRing'>;

/** The library tokens of the vault, and which of them travel with a bundle. */
export interface LookCarry {
  readonly tokens: readonly TokenAsset[];
  readonly travels: (id: string) => boolean;
}

const decoder = new TextDecoder();

/** The library token a placed token follows the look of, where that token has a look and stays behind. */
function stayingLibraryOf({ tokens, travels }: LookCarry): (token: Placed) => TokenAsset | null {
  const byId = new Map(tokens.map((token) => [token.id, token]));
  const byArt = new Map<string, TokenAsset>();
  for (const token of tokens) if (!byArt.has(token.imagePath)) byArt.set(token.imagePath, token);
  return (token) => {
    const library = lookLibraryOf(token, (id) => byId.get(id), (art) => byArt.get(art));
    return library?.look !== undefined && !travels(library.id) ? library : null;
  };
}

/**
 * A scene's map or snapshot as a bundle carries it: a placed token whose library token stays behind
 * takes the look it shows along (`carriedLook`), as an encounter saved from a map does, so it shows
 * the same wherever the scene is installed. Library tokens without a look leave their tokens as they
 * are, and a file nothing changes in keeps its bytes.
 */
export function withCarriedLooks(raw: ArrayBuffer, carry: LookCarry): ArrayBuffer {
  if (!carry.tokens.some((token) => token.look !== undefined)) return raw;
  const text = decoder.decode(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return raw;
  }
  const tokens = isPersistedMapEnvelope(parsed) ? parsed.state?.objects?.tokens as Record<string, Placed> | undefined : undefined;
  if (!tokens) return raw;
  const libraryOf = stayingLibraryOf(carry);
  let changed = false;
  for (const [id, token] of Object.entries(tokens)) {
    const library = libraryOf(token);
    if (!library) continue;
    const kept = Object.entries(carriedLook(token, library)).filter(([key, value]) => JSON.stringify(token[key as keyof Placed]) !== JSON.stringify(value));
    if (kept.length === 0) continue;
    tokens[id] = { ...token, ...Object.fromEntries(kept) };
    changed = true;
  }
  if (!changed) return raw;
  const indent = /^[[{]\r?\n([ \t]+)\S/.exec(text)?.[1];
  return toBuffer(JSON.stringify(parsed, null, indent) + (text.endsWith('\n') ? '\n' : ''));
}
