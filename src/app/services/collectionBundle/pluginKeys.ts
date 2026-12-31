import type { Asset } from '../AssetService';

/**
 * The key a plugin gave a token (`TokenAsset.key`) says which token of this vault that plugin had made. It stays in this
 * vault: a bundle carries none, and an update leaves a token here the one it has.
 */
export function withoutPluginKey(asset: Asset): Asset {
  if (asset.type !== 'token' || asset.key === undefined) return asset;
  const { key: _key, ...rest } = asset;
  return rest;
}

/** `asset` with the plugin key of `local`, the record it takes the place of. */
export const withPluginKeyOf = (asset: Asset, local: Asset | null): Asset =>
  (asset.type === 'token' && local?.type === 'token' && local.key !== undefined ? { ...asset, key: local.key } : asset);
