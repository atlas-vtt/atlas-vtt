import type { ScaleDown } from '../../../../imageProcessing/imageJob';
import type { LookArt, TokenLook } from '../../../../tokenLooks/lookTypes';
import type { TokenAsset } from '../../../../services/AssetService';
import type { OverArc } from '../../../../tokenLooks/overArc';

export type CreatorMode = 'token' | 'map';

export interface EditTokenInput {
  showRing?: boolean;
  size?: number | undefined;
  id: string;
  name: string;
  imageUrl: string;
  imagePath?: string | undefined;
  tags: string[];
  /** The token's look as stored; the panel changes it, the art in it is kept unless the image changes. */
  look?: TokenLook | undefined;
  /** Where the whole art its look names (`look.art`) loads from. */
  wholeArtUrl?: string | undefined;
}

/** Offset of the image centre from the well centre, as a fraction of the well width. */
export interface ImagePosition {
  x: number;
  y: number;
}

/** How an image lies in the ring as it comes to the creator, and its proportions. */
export interface CardFraming {
  /** Whether the card shows a ring then: `crop` is one for that. */
  readonly framed: boolean;
  readonly crop: { readonly imageScale: number; readonly imagePosition: ImagePosition };
  readonly size: { readonly width: number; readonly height: number };
}

export interface PreviewImage {
  file: File;
  /** Left out, the image fills the card. */
  framing?: CardFraming;
  /** A card's id: an image with the id of a card there gives that card new art in place. */
  id?: string;
  /** The look the card it replaces has (`id`). */
  look?: TokenLook | undefined;
  tags?: string[];
  showRing?: boolean;
  size?: number | undefined;
  name?: string;
  statblockPath?: string;
  /** What the plugin that handed it knows it by (`TokenAsset.key`). */
  key?: string;
  /** The plugin that handed it says it is a player character. */
  playerCharacter?: true;
  /** The vault image the preview was read from. */
  vaultPath?: string;
}

/** Cards a plugin hands the creator to make tokens of, instead of the draft the GM left in it. */
export interface HandedCards {
  /** Whose cards in doubt they are (`DraftOwner`): never the draft's of the asset manager's own creator. */
  readonly owner: symbol;
  /** Each with an id of its own. */
  readonly images: readonly PreviewImage[];
  /** Called with the tokens a save made of them, each with its card's id. */
  readonly onCreated: (created: readonly CreatedCard[]) => void;
  /** Called with each save as it starts; it settles once the save ended, also after the creator is gone. */
  readonly onSaving: (save: Promise<unknown>) => void;
}

export interface CreatedCard {
  readonly id: string;
  readonly token: TokenAsset;
}

/** Where the creator takes images from: uploads, statblock art or images already in the vault. */
export type CreatorSource = 'images' | 'statblocks' | 'vault';

export interface TokenPreview {
  tags?: string[];
  statblockPath?: string;
  /** What the plugin that handed it knows it by (`TokenAsset.key`). */
  key?: string;
  /** The plugin that handed it says it is a player character. */
  playerCharacter?: true;
  /** The vault image the preview was read from. */
  vaultPath?: string;
  showRing?: boolean;
  /** Ring, colour, background and art over the ring as the ring panel set them; the art itself is the card's crop. */
  look?: TokenLook | undefined;
  /** Where its art last came over the ring, for when it does again: Inside takes it off the look. */
  lastArc?: OverArc;
  /**
   * An edited token's whole art as its look holds it. With its `size` known the card zooms and moves that art itself, so
   * a token can be laid out anew however often, nothing of it lost; until then it is drawn while the crop is left as it was.
   */
  storedArt?: { readonly art: LookArt; readonly url: string; readonly size?: { readonly width: number; readonly height: number } } | undefined;
  /** The ring the edited asset's image was stored with; stored without one, it is the whole artwork. */
  storedRing?: boolean;
  /** The edited token's picture in the vault, which its card shows where it keeps no whole art. */
  artPath?: string;
  /** Whether the edited token, as it was opened, wore a ring vellum comes by itself with (`takesAutoVellum`): it comes only with one put on, never to a token only opened. */
  hadVellumRing?: boolean;
  /** Default footprint saved on the asset; undefined keeps 1×1. */
  size?: number | undefined;
  id: string;
  /** Original upload; null when editing an existing asset without replacing its image. */
  file: File | null;
  /** How a card a plugin handed over was laid in its ring, which resetting its crop goes back to. */
  framing?: CardFraming | undefined;
  /** Pixels the conversion took from an upload larger than Atlas keeps. */
  scaledDown?: ScaleDown | undefined;
  previewUrl: string;
  name: string;
  imageScale: number;
  imagePosition: ImagePosition;
  isSelected: boolean;
  isOptimizing: boolean;
  /** Why the upload cannot be converted (too large, or a huge image in a form Atlas cannot read); the card shows it instead of the upload. */
  refused?: string | undefined;
}

export type TokenPreviewPatch = Partial<Pick<TokenPreview, 'name' | 'imageScale' | 'imagePosition' | 'showRing' | 'size' | 'tags' | 'look' | 'lastArc' | 'storedArt' | 'previewUrl'>>;

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
export const ZOOM_STEP = 0.1;

