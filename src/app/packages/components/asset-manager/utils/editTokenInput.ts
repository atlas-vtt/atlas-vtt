import type { App } from 'obsidian';
import type { EditTokenInput } from '../token-creator/types';
import type { TokenAsset } from '../types';
import { resourceUrl } from './assetFormatters';

/** A token of the asset manager as the token creator opens it to edit. */
export function editTokenInput(app: App, token: TokenAsset): EditTokenInput {
  return {
    id: token.id,
    name: token.name,
    imageUrl: token.imageUrl,
    imagePath: token.imagePath,
    tags: token.tags || [],
    showRing: token.showRing ?? true,
    look: token.look,
    wholeArtUrl: resourceUrl(app, token.look?.art?.picture),
    size: token.size,
  };
}
