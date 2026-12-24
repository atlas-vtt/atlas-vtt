import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { AtlasUIContext } from '../react/root/AtlasUIContext';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import type { LookArt } from '../tokenLooks/lookTypes';
import type { PortraitLook } from '../tokenLooks/portraitLayout';
import { panelPictureUrl } from './heldPictures';
import type { PictureRef, ShownLook } from '../tokenLooks/shownLook';
import { t } from '../i18n';
import { cardArt } from './cardArt';
import { panelValueOf, shownRingId } from './ringPanelModel';
import { RingButton } from './RingButton';
import { useDefaultRing, useRingLibrary } from './useRingLibrary';
import { useShownLook } from './useShownLook';
import { cardVellumChoice, useCardVellum, type CardLook } from './vellum/cardVellum';
import { cardSource, keepsStoredArt } from './cardShown';
import { cardFramed, cardRing, ringDefaultsOf, type RingDefaults } from './cardFrame';

/** What the creator lends its cards and its ring sidebar: the way to choose an edited token's picture again, and the ring defaults. */
export interface CreatorRingHost {
  readonly chooseArt?: (() => void) | undefined;
  /** The default ring and the rings, followed once for all the creator's cards (`useRingDefaults`). */
  readonly ringDefaults?: RingDefaults;
}

export const CreatorRingContext = createContext<CreatorRingHost>({});

/** The ring defaults a card follows: its creator's; outside one, the vault's as they are now. */
export function useCardRingDefaults(app: App | null): RingDefaults {
  return useContext(CreatorRingContext).ringDefaults ?? ringDefaultsOf(app);
}

/** The natural size of the picture at `url`, once it has loaded. */
function useImageSize(url: string): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let current = true;
    const image = new Image();
    image.onload = () => { if (current) setSize({ width: image.naturalWidth, height: image.naturalHeight }); };
    image.src = url;
    return () => { current = false; };
  }, [url]);
  return size;
}

export { keepsStoredArt };


/**
 * `shown` wearing `art` as its whole picture, loaded from `url`: a card's upload is no file of the vault yet, so the
 * look names it by its address and the portrait loads it from there.
 */
function lookWithArt(shown: ShownLook, art: LookArt, url: string): PortraitLook {
  const picture: PictureRef = { kind: 'vault', path: art.picture };
  return {
    shown: { ...shown, art: { picture, scale: art.scale, x: art.x, y: art.y } },
    pictureUrl: (ref) => (ref.kind === 'vault' && ref.path === art.picture ? url : panelPictureUrl(ref)),
  };
}

/**
 * A card's token as its portrait draws it: the look with the art the card's zoom and drag make (or the stored whole
 * art). `known` is the picture's size where the card has it already, so it is not loaded twice.
 */
export function useCardFigure(app: App, preview: TokenPreview, known?: { width: number; height: number }): CardLook {
  const shown = useShownLook(app, preview);
  const defaults = useCardRingDefaults(app);
  const stored = keepsStoredArt(preview, defaults) ? preview.storedArt! : null;
  const loaded = useImageSize(stored || known ? '' : preview.previewUrl);
  const size = known ?? loaded;
  const { previewUrl, imageScale, imagePosition } = preview;
  const framed = cardFramed(preview, defaults);
  const figure = useMemo((): CardLook => {
    if (stored) return { look: lookWithArt(shown, stored.art, stored.url), art: stored.url };
    if (!size || !previewUrl) return { look: { shown, pictureUrl: panelPictureUrl }, art: null };
    return { look: lookWithArt(shown, cardArt(previewUrl, imageScale, imagePosition, size, framed), previewUrl), art: previewUrl };
  }, [shown, stored, size, previewUrl, imageScale, imagePosition, framed]);
  const source = useMemo(() => (figure.art ? cardSource(app, preview, defaults) : null), [app, figure.art, preview.file, preview.storedArt, preview.artPath, stored]);
  const choice = cardVellumChoice(preview, cardRing(preview, defaults));
  return useCardVellum(figure, useMemo(() => choice, [choice?.vellum, choice?.auto]), preview.name, source);
}

interface PreviewRingProps {
  app: App;
  preview: { readonly name: string; readonly look: TokenPreview['look']; readonly showRing: boolean | undefined };
  /** Turns the creator's ring sidebar to this card alone. */
  onClick: () => void;
}

/** A card's ring: its picture, name and colour as a button that turns the ring sidebar (`RingSidebar`) to this card. */
export function PreviewRing({ app, preview, onClick }: PreviewRingProps): React.JSX.Element {
  const rings = useRingLibrary(app);
  const value = panelValueOf(preview.look, preview.showRing);
  const id = shownRingId(value, useDefaultRing(app).id);
  const ring = id ? RingLibrary.forApp(app).get(id) ?? rings[0] ?? null : null;
  return <RingButton ring={ring} colour={value.colour} label={t('ringPanel.ringOf', { name: preview.name })} onClick={onClick} />;
}

/** The app the creator's rings come from: the view's, where the creator stands in one. */
export const useOptionalApp = (): App | null => useContext(AtlasUIContext)?.app ?? null;
