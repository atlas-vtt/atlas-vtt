import { App as ObsidianApp, Modal } from 'obsidian';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { CollectionMetadata, EncounterAsset as StoredEncounterAsset } from '../../../services/AssetService';
import type { ExternalImport } from '../../../services/collectionBundle/externalImport';
import { ATLAS_NATIVE_MODAL_CLASSES } from '../../../ui/nativeModal';
import { t } from '../../../i18n';
import { createAtlasButton } from '../../../ui/atlasButton';
import type { MapPick } from './mapPick';
import type { AssetManagerShow, BookStatus } from '../../../api/apiTypes';
import type { CoverShape } from './utils/coverFormats';
import type { LookSubject } from '../../../tokenLooks/lookSource';
import type { TokenLook } from '../../../tokenLooks/lookTypes';

// ─── Tab / View Constants ───────────────────────────────────────────

export const tabs = ['scenes', 'maps', 'encounters', 'tokens', 'party', 'books'] as const;
export type Tab = (typeof tabs)[number];

const tabDisplayNames: Record<Tab, string> = {
  scenes: t('am.tab.scenes'),
  maps: t('am.tab.maps'),
  encounters: t('am.tab.encounters'),
  tokens: t('am.tab.tokens'),
  party: t('am.tab.party'),
  books: t('am.tab.books'),
};

export const getTabDisplayName = (tab: Tab): string => tabDisplayNames[tab];

export const sortOptions = ['name', 'date', 'type', 'rating'] as const;
export type SortOption = (typeof sortOptions)[number];
export type SortOrder = 'asc' | 'desc';

/** A sort the user chose: what orders the assets, and which way. */
export interface SortChoice {
  readonly sortBy: SortOption;
  readonly sortOrder: SortOrder;
}

/** The sorts the manager keeps: one the asset tabs share, and the Books tab's own. */
export interface TabSorts {
  readonly assets: SortChoice;
  readonly books: SortChoice;
}

// ─── Asset Types ────────────────────────────────────────────────────
//
// View models of the records stored by AssetService (the source of truth),
// produced by `formatServiceAsset`: `type` is the tab the asset is shown on
// (tokens are `tokens` on the Player characters tab too) and the `*Url` fields
// are resolved vault resource URLs.

export interface Asset {
  id: string;
  name: string;
  type: Tab;
  thumbnailUrl?: string;
  /** The card's art is being made: it shows a placeholder until `thumbnailUrl` arrives. */
  thumbnailPending?: boolean;
  filePath?: string;
  folderId?: string | null;
  tags?: string[];
  /** Epoch milliseconds of the last change to the stored record. */
  modifiedAt: number;
  /** The key of its cell in the grid where it is not the id: a card that took another's place keeps that card's cell. */
  cellKey?: string;
}

export interface TokenAsset extends Asset {
  /** False preserves the whole artwork without an Atlas frame. Defaults to true. */
  showRing?: boolean;
  look?: TokenLook | undefined;
  type: 'tokens';
  imageUrl: string;
  imagePath?: string;
  size?: number;
  statblockPath?: string;
  /** One of the players' characters, listed on the Player characters tab (`characters/playerCharacters.ts`). */
  playerCharacter?: true;
}

export interface MapAsset extends Asset {
  type: 'maps';
  imageUrl: string;
  /** Vault path of the map image. */
  mapFilePath: string;
  /** An animated map: its video plays over its first frame, which its card shows. */
  animated?: true;
}

export interface SceneAsset extends Asset {
  type: 'scenes';
  /** Vault path of the scene's .atlasmap file. */
  scenePath?: string;
}

export interface EncounterTokenPreview {
  url: string;
  /** What its look is resolved from (`lookSource`): the token as saved, or by its art the library token it is placed from. */
  token: LookSubject;
}

export interface EncounterAsset extends Asset {
  type: 'encounters';
  description?: string;
  tokens: StoredEncounterAsset['tokens'];
  /** Previews of the first tokens: thumbnails where they exist, framed like the spawned token. */
  tokenPreviews: EncounterTokenPreview[];
  /** Grid the token layout was captured on. Absent for encounters saved without positions. */
  formation?: StoredEncounterAsset['formation'];
  difficulty?: StoredEncounterAsset['difficulty'];
}

/** A PDF book another plugin reads (`books/bookTypes.ts`); `thumbnailUrl` is its cover. */
export interface BookAsset extends Asset {
  type: 'books';
  /** What the book's provider says of it, with how far a reading is; null where it says nothing. */
  status: BookStatus | null;
  /** The shape its cover is shown in (`coverFormats.ts`). */
  cover: CoverShape;
  /**
   * The height of the tallest cover among the collection's books, as a share of a cover's width: every book card
   * stands in a cell this tall, its cover at the foot, so the grid's rows keep one height.
   */
  shelf: number;
  /**
   * A book its provider is still adding (`PendingBook`), with how far the add has come: its card takes no press, has
   * no menu and cannot be selected. Absent for a book of the library.
   */
  adding?: { readonly progress: number | null };
}

export type AnyAsset = TokenAsset | MapAsset | SceneAsset | EncounterAsset | BookAsset;

// ─── Folder ─────────────────────────────────────────────────────────

export interface Folder {
  id: string;
  name: string;
  type: Tab;
  parentId?: string | null;
  path: string;
}

// ─── Tag ────────────────────────────────────────────────────────────

/** A collection as the asset manager lists it: selected by id, shown by name, followed across folder renames by uid. */
export type CollectionOption = Pick<CollectionMetadata, 'id' | 'uid' | 'name'> & {
  /** The collection new content goes to when none is chosen; it cannot be deleted. */
  isDefault?: boolean;
};

export interface Tag {
  id: string;
  name: string;
}

// ─── Constants ──────────────────────────────────────────────────────

export const ATLAS_VTT_DIR = 'atlas-vtt';

// ─── Selection ──────────────────────────────────────────────────────

/** The click or key press that selects an item; only modifier keys and the target are read. */
export type SelectionEvent = MouseEvent | KeyboardEvent;

// ─── Input Modal State ──────────────────────────────────────────────

export interface InputModalState {
  isOpen: boolean;
  title: string;
  placeholder?: string;
  defaultValue?: string;
  onConfirm: (value: string) => void;
  validation?: (value: string) => string | null;
  /** Confirms an empty value too (`InputModal`). */
  allowEmpty?: boolean;
}

// ─── Component Props ────────────────────────────────────────────────

export interface AssetManagerProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: Tab;
  /** Called once the closing animation has finished. */
  onExitComplete?: () => void;
  /** A bundle handed over from outside (an Armarium install), reviewed once the window is open. */
  pendingImport?: ExternalImport;
  /** Raised by every request to show the Armarium; above 0, the window opens on it and shows it again when raised. */
  armariumRequest?: number;
  /** The Armarium page a request opens (a listing a share just published); the store's front without one. */
  armariumPage?: string;
  /** Opens the window to choose one map instead of the library (`MapPick`). */
  pick?: MapPick;
  /** What a plugin asked to be shown as the window opens (`useShowOnOpen`). */
  show?: AssetManagerShow;
}

// ─── Helpers ────────────────────────────────────────────────────────

export async function showConfirmationModal(
  app: ObsidianApp,
  title: string,
  message: string
): Promise<boolean> {
  return new Promise((resolve) => {
    const modal = new (class extends Modal {
      onOpen(): void {
        const { contentEl } = this;
        this.modalEl.addClass(...ATLAS_NATIVE_MODAL_CLASSES);
        contentEl.createEl('h2', { text: title });
        contentEl.createEl('p', { text: message });

        const buttonContainer = contentEl.createDiv('modal-button-container');

        createAtlasButton(buttonContainer, {
          text: t('common.continue'),
          size: 'sm',
          onClick: () => {
            resolve(true);
            this.close();
          },
        });
        createAtlasButton(buttonContainer, {
          text: t('common.cancel'),
          variant: 'outline',
          size: 'sm',
          onClick: () => {
            resolve(false);
            this.close();
          },
        });
      }

      onClose(): void {
        resolve(false);
      }
    })(app);

    modal.open();
  });
}
