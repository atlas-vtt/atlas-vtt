import type { LookInput, LookSummary } from './apiLookTypes';
import type { Remove } from './apiTypes';

/** The most cards one `tokenEditor.create` opens, and the most bytes the art of one may have. */
export const CARD_LIMITS = { cards: 500, artBytes: 64 * 1024 * 1024 } as const;

/** What `TokenEdit.set` changes; a field left out stays. */
export interface TokenEditChange {
  /** Laid over the card's look as `LookInput` says. Its `art` is ignored: the card's zoom and drag place the art. */
  readonly look?: LookInput;
  /** New art (PNG, JPEG, WebP, GIF, BMP, WebM), as if the GM had dropped it on the card; the card keeps its look. */
  readonly art?: ArrayBuffer;
  readonly name?: string;
  /** Replace the card's tags; a tag the collection has not is made in it, as the creator's tag field makes one. */
  readonly tags?: readonly string[];
}

/**
 * One card of Create tokens or Edit token, handed to a plugin's entry. Whatever it changes shows on the card at once and
 * is stored only when the GM saves; when they do not, nothing of it stays, no file either.
 */
export interface TokenEdit {
  /** The library token being edited; null for a card Create tokens has not saved yet. A plugin keeps what it knows of a token (a recipe) under this id. */
  readonly id: string | null;
  /** As the card shows it now. */
  readonly name: string;
  /** The token's footprint as Atlas stores it: 0.75 tiny, 0.875 small, 1 medium, 1.5 large, 2 huge, 2.5 gargantuan. */
  readonly size: number;
  /** The card's look now. */
  readonly look: LookSummary;
  /** The picture the token was made from, whole where Atlas has it; null where there is none (gone from the vault). */
  art(): Promise<{ readonly data: ArrayBuffer; readonly mime: string } | null>;
  /** Changes the card. Rejects what is no change, as the calls of `libraryTokens` do; does nothing once `signal` is aborted. */
  set(change: TokenEditChange): Promise<void>;
  /** Resolves with the library token's id once the GM saved the card, or with null once it went unsaved. */
  readonly saved: Promise<string | null>;
  /** Aborted when the card, the creator or Atlas goes, or the card was saved. */
  readonly signal: AbortSignal;
}

/** An entry a plugin adds at the end of the ring panel of Create tokens and Edit token. */
export interface TokenEditorEntry {
  /** In the user's language, at most 60 characters. */
  readonly title: string;
  /** An icon's id, as Obsidian's `setIcon` takes one. */
  readonly icon?: string;
  /**
   * Called when the GM chooses the entry, with the card the panel was opened on or, from the column beside the cards,
   * the selected ones. An error it throws is reported and harms nothing else.
   */
  readonly open: (edits: readonly TokenEdit[]) => void;
}

/** A card `tokenEditor.create` opens. */
export interface NewTokenCard {
  /** The art's bytes (PNG, JPEG, WebP, GIF, BMP, WebM), at most `CARD_LIMITS.artBytes`. */
  readonly art: ArrayBuffer;
  readonly name: string;
  /** As `TokenEditChange.tags`. */
  readonly tags?: readonly string[];
  /** As `TokenEdit.set` lays it over the card; pictures stay in memory until the GM saves. */
  readonly look?: LookInput;
}

/** Atlas's own token editor, where the GM makes and changes library tokens. */
export interface TokenEditorApi {
  /** Adds `entry` to the ring panel of Create tokens and Edit token; the map's own ring panel does not show it (see `tokens.addMenuItem`). */
  readonly addEntry: (entry: TokenEditorEntry) => Remove;
  /**
   * Opens Create tokens with a card for each of `cards` (at most `CARD_LIMITS.cards`), in the collection `collectionId`
   * names, else the one it was left on. Resolves once the cards are there, for the GM to look over and save; rejects
   * input that is no card and a collection the library does not hold.
   */
  readonly create: (cards: readonly NewTokenCard[], collectionId?: string) => Promise<void>;
}
