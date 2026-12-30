import type { App, TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../../services/AssetService';
import type { TemplateField } from '../../model/templateTypes';
import type { PaneEditController } from '../statblock-pane/paneEditContext';
import type { HostArt } from '../values-sheet/sheetArt';
import { artFile, artSrc, isTheArt, linkToken, makeToken, setArt, setLook, shownArt, unlinkToken } from './tokenSocketActions';
import type { PanelChange } from '../../../ringPanel/ringPanelModel';
import type { CardToken } from './useNoteTokens';
import { t } from '../../../i18n';

/**
 * Where the token panel's choices go. Beside a note they are written into the note and its links
 * (`tokenSocketActions`); in another plugin's sheet (`statblocks.sheet`) nothing is written and the
 * plugin is told. The panel is one for both: what only a note has (its linked tokens, the ring of
 * its art's token, a token made of its art) only the note's sink offers.
 */
interface ArtSinkBase {
  /** The address the art shows from; '' for none. */
  readonly src: string;
  /** The collection whose tokens the Tokens tab lists. */
  readonly collectionId: string | null;
  /** The vault image the art is, marked in the Vault images tab; null for none, or art of no vault file. */
  readonly chosenImage: string | null;
  /** The token the art is, whose look it wears; null for art of no token. */
  readonly framed: TokenAsset | null;
  readonly chooseToken: (token: CardToken) => Promise<void>;
  readonly chooseImage: (path: string) => Promise<void>;
}

export interface NoteArtSink extends ArtSinkBase {
  readonly kind: 'note';
  /** The note the tokens are linked to. */
  readonly notePath: string;
  /** The note's art as a vault image, which a token can be made of. */
  readonly artImage: TFile | null;
  /** Whether the note's art is the token's own. */
  readonly isTheArt: (token: CardToken) => boolean;
  readonly useArtOf: (token: CardToken) => Promise<void>;
  readonly unlink: (token: CardToken) => Promise<void>;
  readonly setLook: (token: TokenAsset, change: PanelChange) => Promise<void>;
  readonly makeToken: (collectionId: string) => Promise<void>;
}

export interface HostArtSink extends ArtSinkBase {
  readonly kind: 'host';
  /** The plugin's own way to art, over the panel's choices; null for none. */
  readonly pick: HostArt['pick'];
  /** Takes the art away: the socket's trash. */
  readonly remove: () => void;
}

export type TokenArtSink = NoteArtSink | HostArtSink;

/** The note's sink: choices write its art and links, each one step of its history as any value the pane edits. */
export function noteArtSink(pane: PaneEditController, notePath: string, field: TemplateField): NoteArtSink {
  const { app } = pane;
  const shown = shownArt(pane, field);
  const own = artSrc(pane, field);
  const image = artFile(pane, field);
  return {
    kind: 'note',
    notePath,
    src: shown.src,
    collectionId: pane.collectionId,
    chosenImage: image?.path ?? null,
    framed: shown.token,
    artImage: image,
    chooseToken: async (token) => {
      if (await linkToken(pane, notePath, field, token)) pane.announce(t('statblockEditor.token.linked', { name: token.name }));
    },
    chooseImage: (path) => setArt(pane, field, path),
    isTheArt: (token) => isTheArt(app, token, own),
    useArtOf: async (token) => {
      if (token.imagePath) await setArt(pane, field, token.imagePath);
    },
    unlink: async (token) => {
      if (await unlinkToken(app, token)) pane.announce(t('statblockEditor.token.unlinked', { name: token.name }));
    },
    setLook: (token, change) => setLook(pane, token, change),
    makeToken: async (collectionId) => {
      await makeToken(app, notePath, collectionId);
    },
  };
}

/** A plugin's sink: choices are handed to the plugin, and nothing is written. */
export function hostArtSink(app: App, host: HostArt): HostArtSink {
  const { imagePath } = host;
  return {
    kind: 'host',
    pick: host.pick,
    src: host.src ?? '',
    collectionId: host.collectionId ?? AssetService.getInstance(app).getDefaultCollectionId(),
    chosenImage: imagePath,
    framed: imagePath === null ? null : AssetService.getInstance(app).findTokenAssetByImagePath(imagePath),
    chooseToken: (token) => {
      const { imagePath } = token;
      if (imagePath) host.onChoose({ kind: 'token', tokenId: token.id, imagePath, name: token.name, linkedNote: token.statblockPath ?? null });
      return Promise.resolve();
    },
    chooseImage: (path) => {
      host.onChoose({ kind: 'image', path });
      return Promise.resolve();
    },
    remove: () => host.onChoose({ kind: 'remove' }),
  };
}
