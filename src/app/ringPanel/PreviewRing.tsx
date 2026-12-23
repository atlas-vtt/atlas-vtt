import React, { createContext, useContext, useEffect, useState } from 'react';
import type { App } from 'obsidian';
import { AtlasUIContext } from '../react/root/AtlasUIContext';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import type { ShownLook } from '../tokenLooks/shownLook';
import { t } from '../i18n';
import { cardArt } from './cardArt';
import { cropReset } from '../packages/components/asset-manager/token-creator/cropMath';
import { previewPanelValue } from './creatorLook';
import type { FigureArt } from './LookFigure';
import { MIXED, shownRingId, type PanelChange, type RingPanelEntry, type Shared } from './ringPanelModel';
import { RingButton } from './RingButton';
import { RingPanel } from './RingPanel';
import { RingPopover } from './RingPopover';
import { useDefaultRing, useRingLibrary } from './useRingLibrary';
import { useShownLook } from './useShownLook';

/** What the creator lends its cards' panels: plugins' entries for the cards a panel is open for, and the way to choose an edited token's picture again. */
export interface CreatorRingHost {
  readonly entriesFor?: (previews: readonly TokenPreview[]) => readonly RingPanelEntry[];
  readonly chooseArt?: (() => void) | undefined;
}

export const CreatorRingContext = createContext<CreatorRingHost>({});

/** The natural size of the picture at `url`, once it has loaded. */
export function useImageSize(url: string): { width: number; height: number } | null {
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
export function keepsStoredArt(preview: TokenPreview): boolean {
  if (!preview.storedArt || preview.file) return false;
  const { imageScale, imagePosition } = cropReset(preview);
  return preview.imageScale === imageScale && preview.imagePosition.x === imagePosition.x && preview.imagePosition.y === imagePosition.y;
}

/**
 * A card's art as the figures draw it: its picture, and the look with the art the card's zoom and drag make (or the
 * stored whole art). `known` is the picture's size where the card has it already, so it is not loaded twice.
 */
export function useCardFigure(app: App, preview: TokenPreview, known?: { width: number; height: number }): { look: ShownLook; art: FigureArt | null } {
  const shown = useShownLook(app, preview);
  const stored = keepsStoredArt(preview) ? preview.storedArt! : null;
  const loaded = useImageSize(stored || !known ? stored?.url ?? preview.previewUrl : '');
  const size = stored || !known ? loaded : known;
  if (stored) return size ? { look: { ...shown, art: { ...shown.art, picture: { kind: 'vault', path: stored.art.picture }, scale: stored.art.scale, x: stored.art.x, y: stored.art.y } }, art: { url: stored.url, ...size } } : { look: shown, art: null };
  if (!size || !preview.previewUrl) return { look: shown, art: null };
  const art = cardArt(preview.previewUrl, preview.imageScale, preview.imagePosition, size, preview.showRing !== false);
  return {
    look: { ...shown, art: { picture: { kind: 'vault', path: preview.previewUrl }, scale: art.scale, x: art.x, y: art.y } },
    art: { url: preview.previewUrl, ...size },
  };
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
  const wholeArt = previews.every((preview) => preview.file !== null || keepsStoredArt(preview));
  return (
    <RingPopover anchor={anchor} onClose={onClose} label={t('ringPanel.title')}>
      <RingPanel
        app={app}
        values={previews.map(previewPanelValue)}
        look={figure.look}
        art={figure.art}
        onChange={onChange}
        {...(host.entriesFor && { entries: host.entriesFor(previews) })}
        wholeArt={wholeArt}
        onWholeArtNeeded={host.chooseArt}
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
