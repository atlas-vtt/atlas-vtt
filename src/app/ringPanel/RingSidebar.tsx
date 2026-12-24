import React, { memo, useCallback, useContext, useDeferredValue, useMemo, useRef } from 'react';
import type { App } from 'obsidian';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import { t } from '../i18n';
import { cardRing } from './cardFrame';
import { cardShownLook, cardSource, keepsStoredArt } from './cardShown';
import { previewPanelValue } from './creatorLook';
import { CreatorRingContext, useCardFigure, useCardRingDefaults } from './PreviewRing';
import { RingPanel } from './RingPanel';
import type { PanelChange } from './ringPanelModel';
import { useArtReadings } from './vellum/artReadings';
import { cardVellumChoice } from './vellum/cardVellum';
import type { VellumArt } from './vellum/vellumArt';
import { vellumShowsBehind } from './vellum/vellumShows';

/** Tiles in a row: a third of the sidebar each, so a ring's work shows. */
const COLUMNS = 3;
/**
 * How many of the selected cards the sidebar has read for the vellum they show. It stands open all the time, so an
 * import of thousands would be read whole; past this the panel says nothing of a background it has not read.
 */
const READ_AT_MOST = 200;

/** Stands in while the creator holds no card: the rings show themselves, without art. */
const NO_CARD: TokenPreview = {
  id: '', name: '', file: null, previewUrl: '', imageScale: 1, imagePosition: { x: 0, y: 0 }, isSelected: false, isOptimizing: false,
};

interface RingSidebarProps {
  app: App;
  /** The cards it changes: the selected ones. */
  previews: readonly TokenPreview[];
  /** The card whose art the tiles show while none is selected. */
  first: TokenPreview | undefined;
  /** One token is being edited: which one is no question. */
  isEditing: boolean;
  /** Saving: it stays in view and takes no input. */
  inert: boolean;
  /** Goes up to focus the chosen ring; 0 leaves focus alone. */
  focus: number;
  onChange: (change: PanelChange) => void;
}

const SelectionPanel = memo(function SelectionPanel({ app, previews, first, focus, onChange }: Omit<RingSidebarProps, 'isEditing' | 'inert'>): React.JSX.Element {
  const host = useContext(CreatorRingContext);
  const figure = useCardFigure(app, previews[0] ?? first ?? NO_CARD);
  const defaults = useCardRingDefaults(app);
  const wholeArt = previews.every((preview) => preview.file !== null || keepsStoredArt(preview, defaults));
  const vellumArt = useMemo((): VellumArt => ({
    tokens: previews.slice(0, READ_AT_MOST).map((preview) => ({ source: cardSource(app, preview, defaults), shown: (size) => cardShownLook(preview, defaults, size) })),
    cutsPaper: true,
  }), [app, previews, defaults]);
  const readings = useArtReadings(vellumArt.tokens.map((token) => token.source));
  // Vellum that comes by itself is what the card shows where it shows, so the panel marks it then and only then.
  const values = previews.map((preview, index) => {
    const ring = cardRing(preview, defaults);
    const reading = readings[index];
    const auto = cardVellumChoice(preview, ring)?.auto === true && !!reading
      && vellumShowsBehind(reading.masks, cardShownLook(preview, defaults, reading.masks.size), { auto: true, cut: false });
    return previewPanelValue(preview, auto, ring);
  });
  return (
    <RingPanel
      app={app}
      values={values}
      vellumArt={vellumArt}
      look={figure.look}
      art={figure.art}
      onChange={onChange}
      wholeArt={wholeArt}
      onWholeArtNeeded={host.chooseArt}
      holdPictures
      columns={COLUMNS}
      focus={focus}
    />
  );
});

/**
 * The creator's right column: the rings on the selected cards' own art, search and import above them, colour,
 * background and art below. It stands there whatever is selected, so nothing moves; without a selection it is greyed out.
 * The cards' drag and zoom come first: the panel follows them as it finds time (`useDeferredValue`).
 */
export function RingSidebar({ app, previews, first, isEditing, inert, focus, onChange }: RingSidebarProps): React.JSX.Element {
  const latest = useRef(onChange);
  latest.current = onChange;
  const change = useCallback((asked: PanelChange): void => latest.current(asked), []);
  return (
    <div className="atlas-token-creator__rings" role="group" aria-label={t('ringPanel.rings')} inert={inert}>
      <div className="atlas-token-creator__rings-title">
        <h3>{t('ringPanel.rings')}</h3>
        {!isEditing && <span className="atlas-token-creator__count">{previews.length === 0 ? t('ringPanel.noneSelected') : t('creator.selected', { count: previews.length })}</span>}
      </div>
      <SelectionPanel app={app} previews={useDeferredValue(previews)} first={useDeferredValue(first)} focus={focus} onChange={change} />
    </div>
  );
}
