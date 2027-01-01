import { createContext, useContext } from 'react';
import type { ArtChoice } from '../../../api/apiTypes';

/** The art a plugin's sheet shows in its Image block, and where the token panel's choice goes (`statblocks.sheet`'s `art`). */
export interface HostArt {
  readonly src: string | null;
  /** The vault file the art is; null for art of none. A library token's is drawn with that token's look. */
  readonly imagePath: string | null;
  /** The collection whose tokens the panel lists; null for Atlas's default collection. */
  readonly collectionId: string | null;
  /** The plugin's own way to art; null for none. Its call never throws. */
  readonly pick: { readonly label: string; readonly run: () => void } | null;
  /** Never throws: what the plugin throws stays out of Atlas's editing. */
  readonly onChoose: (choice: ArtChoice) => void;
}

const HostArtContext = createContext<HostArt | null>(null);

export const HostArtProvider = HostArtContext.Provider;

/** The host plugin's art for the sheet being drawn; null beside a note and in the template editor. */
export function useHostArt(): HostArt | null {
  return useContext(HostArtContext);
}
