import type { TokenForCreator, TokenMadeByGm } from './apiLibraryTypes';

/** A tab of the asset manager that `assetManager.open` can open on. */
export type AssetManagerTabId = 'scenes' | 'maps' | 'encounters' | 'tokens' | 'party' | 'books';

/** What `assetManager.open` shows as the manager opens, over the place it was left at. */
export interface AssetManagerShow {
  /**
   * Library assets (tokens, maps, encounters, scenes) by id: the manager shows the collection that holds the first one it
   * knows, with those of them in that collection selected and scrolled to, and no search or tag filter hiding them.
   * Ids it does not know are left out; with none it knows, it opens as without them.
   */
  readonly ids?: readonly string[];
  /** Text for the search field, as the GM would type it. */
  readonly search?: string;
}

/** How the token editor of `assetManager.editTokens` closed. */
export interface EditedTokens {
  /** Whether the GM saved: at least one of the tokens was stored. */
  readonly saved: boolean;
}

/** Atlas's asset manager, its token creator and its token editor. */
export interface AssetManagerApi {
  /**
   * Opens the asset manager over the window on `tab`, or where it was left.
   * `show` names assets to show selected, or text for its search field.
   */
  readonly open: (tab?: AssetManagerTabId, show?: AssetManagerShow) => void;
  /**
   * Since API 0.5. Opens Atlas's token creator with a card for each of `tokens`, all selected, where the GM chooses ring,
   * background, depth, name, tags and collection and takes out what they do not want. Nothing is stored until they press
   * Create, and nothing at all where they close it instead; cards left in the asset manager's own creator are not
   * touched. `collectionId` is the collection it opens with; left out, Atlas's default. It lies over everything in
   * Atlas's window, plugins' panels included. Resolves once it has closed, with what became of each token, in the order
   * given: null for one that was not made. One is named also where the vault could not say whether it was stored, so look
   * it up (`libraryTokens.list`) before you count on it. While a creator or editor of these calls is open already, nothing opens and
   * all are null. Rejects, before anything opens, for a token `libraryTokens.create` would refuse, and for an unknown
   * collection.
   */
  readonly createTokens: (tokens: readonly TokenForCreator[], collectionId?: string) => Promise<readonly (TokenMadeByGm | null)[]>;
  /**
   * Since API 0.5. Opens Atlas's token editor on the library tokens `ids` names, in that order and all selected, so a
   * ring, background or depth chosen there goes to all of them. It lies over everything in Atlas's window, plugins'
   * panels included, without the asset manager, and closing it leaves the GM where they were. Resolves once it has
   * closed. Ids that name no token are left out; with none left, or while such an editor is open already, nothing opens
   * and it resolves with `saved` false. Rejects what is no list of ids.
   */
  readonly editTokens: (ids: readonly string[]) => Promise<EditedTokens>;
  /** Closes the asset manager where it is open. */
  readonly close: () => void;
}
