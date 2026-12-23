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
import { cropReset } from '../packages/components/asset-manager/token-creator/cropMath';
import { previewPanelValue } from './creatorLook';
import { MIXED, shownRingId, type PanelChange, type RingPanelEntry, type Shared } from './ringPanelModel';
import { RingButton } from './RingButton';
import { RingPanel } from './RingPanel';
import { RingPopover } from './RingPopover';
import { useDefaultRing, useRingLibrary } from './useRingLibrary';
import { useShownLook } from './useShownLook';
import { cardVellumChoice, useCardVellum, type CardLook } from './vellum/cardVellum';
import { cardArtSource } from './vellum/artSources';
import { useArtReadings } from './vellum/artReadings';
import { cardFramed, ringDefaultsOf, type RingDefaults } from './cardFrame';

/** What the creator lends its cards' panels: plugins' entries for the cards a panel is open for, and the way to choose an edited token's picture again. */
export interface CreatorRingHost {
  readonly entriesFor?: (previews: readonly TokenPreview[]) => readonly RingPanelEntry[];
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

/** Whether an edited token's whole art is what its card draws: it has one, and neither its picture nor its crop was changed. */
export function keepsStoredArt(preview: TokenPreview, defaults: RingDefaults): boolean {
  if (!preview.storedArt || preview.file) return false;
  const { imageScale, imagePosition } = cropReset(preview, cardFramed(preview, defaults));
  return preview.imageScale === imageScale && preview.imagePosition.x === imagePosition.x && preview.imagePosition.y === imagePosition.y;
}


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
  const { file, storedArt: storedWhole, artPath } = preview;
  const source = useMemo(() => (figure.art ? cardArtSource(app, { file, storedArt: storedWhole, artPath }, figure.art) : null), [app, figure.art, file, storedWhole, artPath]);
  const choice = cardVellumChoice(preview, framed);
  return useCardVellum(figure, useMemo(() => choice, [choice?.vellum, choice?.auto]), preview.name, source);
}

interface PreviewRingProps {
  app: App;
  /** The cards the button changes: one card's own, or the selected ones. */
  previews: readonly TokenPreview[];
  label: string;
  onChange: (change: PanelChange) => void;
  /** Said in place of the ring where no card is chosen. */
  emptyText?: string;
}

function PreviewRingPanel({ app, previews, anchor, onChange, onClose }: Pick<PreviewRingProps, 'app' | 'previews' | 'onChange'> & { anchor: HTMLElement; onClose: () => void }): React.JSX.Element {
  const host = useContext(CreatorRingContext);
  const first = previews[0]!;
  const figure = useCardFigure(app, first);
  const defaults = useCardRingDefaults(app);
  const wholeArt = previews.every((preview) => preview.file !== null || keepsStoredArt(preview, defaults));
  const sources = useMemo(() => previews.flatMap((preview) => {
    const url = keepsStoredArt(preview, defaults) ? preview.storedArt!.url : preview.previewUrl;
    const source = url ? cardArtSource(app, preview, url) : null;
    return source ? [source] : [];
  }), [app, previews, defaults]);
  const readings = useArtReadings(sources);
  // Vellum that comes by itself is what the card shows, so the panel marks it, once the art is read as see-through.
  const values = previews.map((preview, index) => {
    const auto = cardVellumChoice(preview, cardFramed(preview, defaults))?.auto === true && readings[index]?.surface === 'see-through';
    return previewPanelValue(preview, auto);
  });
  return (
    <RingPopover anchor={anchor} onClose={onClose} label={t('ringPanel.title')}>
      <RingPanel
        app={app}
        values={values}
        vellumArt={{ sources, cutsPaper: true }}
        look={figure.look}
        art={figure.art}
        onChange={onChange}
        {...(host.entriesFor && { entries: host.entriesFor(previews) })}
        wholeArt={wholeArt}
        onWholeArtNeeded={host.chooseArt}
        holdPictures
      />
    </RingPopover>
  );
}

/** The ring of one card or of the selected cards: a button with the ring's picture and name that opens the ring panel beside it. */
export function PreviewRing({ app, previews, label, onChange, emptyText }: PreviewRingProps): React.JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const rings = useRingLibrary(app);
  const defaultRing = useDefaultRing(app).id;
  const ids = previews.map((preview) => shownRingId(previewPanelValue(preview), defaultRing));
  const same = ids.length > 0 && ids.every((id) => id === ids[0]);
  const ring: Shared<ReturnType<RingLibrary['get']>> = !same ? MIXED : ids[0] ? RingLibrary.forApp(app).get(ids[0]) ?? rings[0] ?? null : null;
  const colours = previews.map((preview) => previewPanelValue(preview).colour);
  const colour = colours.every((value) => value === colours[0]) ? colours[0] : null;
  const empty = previews.length === 0;
  return (
    <>
      <RingButton
        ring={ring}
        colour={colour ?? null}
        label={label}
        disabled={empty}
        {...(empty && emptyText !== undefined && { emptyText })}
        open={anchor !== null}
        onClick={(button) => setAnchor((open) => (open ? null : button))}
      />
      {anchor && !empty && <PreviewRingPanel app={app} previews={previews} anchor={anchor} onChange={onChange} onClose={() => setAnchor(null)} />}
    </>
  );
}

/** The app a ring button opens its panel with: the view's, where the creator stands in one. */
export const useOptionalApp = (): App | null => useContext(AtlasUIContext)?.app ?? null;
