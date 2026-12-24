import React, { useEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { App } from 'obsidian';
import type { StoreApi } from 'zustand';
import { getDomHost } from '../host/dom';
import { portalHost } from '../host/portalHost';
import type { ViewAtlasState } from '../storeFactory';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';
import { lookSource } from '../tokenLooks/lookSource';
import type { ShownLook } from '../tokenLooks/shownLook';
import type { TokenEntity } from '../types';
import { t } from '../i18n';
import { portraitPictureUrl } from '../tokenLooks/portraitLook';
import { artSrc } from '../services/artStills';
import { normalizeImagePath } from '../utils/pathUtils';
import { placedBackground, placedLibraryToken, placedPanelValue } from './placedLook';
import { vaultArtSource } from './vellum/artSources';
import type { VellumArtToken } from './vellum/vellumArt';
import { changePlacedLooks } from './vellum/placedVellum';
import { RingPanel } from './RingPanel';
import { RingPopover } from './RingPopover';

/** An address the art names itself by, which no file of the vault stands behind. */
const ADDRESS = /^(https?|data|blob):/i;

/**
 * Where a token's art loads from: its whole art where its look keeps one, else its picture, as the map finds it
 * (`normalizeImagePath`), a moving one by its still.
 */
export function tokenArtUrl(app: App, token: Pick<TokenEntity, 'imagePath'>, whole: string | null): string | null {
  const path = whole ?? token.imagePath;
  if (ADDRESS.test(path)) return path;
  const file = app.vault.getFileByPath(normalizeImagePath(path));
  return file ? artSrc(app, file) : null;
}

/** The art a placed token shows: its whole art where its look keeps one, else its picture. */
export const shownArtPath = (shown: ShownLook, token: Pick<TokenEntity, 'imagePath'>): string =>
  (shown.art.picture?.kind === 'vault' ? shown.art.picture.path : token.imagePath);

/** A placed token's art as vellum reads it, in the look it shows. */
export const vellumArtOf = (app: App, token: Pick<TokenEntity, 'imagePath'>, shown: ShownLook): VellumArtToken =>
  ({ source: vaultArtSource(app, shownArtPath(shown, token)), shown: () => shown });

interface MapRingPanelProps {
  app: App;
  store: StoreApi<ViewAtlasState>;
  ids: readonly string[];
  at: { x: number; y: number; doc: Document };
  onClose: () => void;
}

/** A count that goes up whenever the looks change: a ring deleted or renamed, the default ring, a library token's look. */
const looksChanged = (listener: () => void): (() => void) => lookSource.onChange(() => { looksRevision++; listener(); });
let looksRevision = 0;

function MapRingPanel({ app, store, ids, at, onClose }: MapRingPanelProps): React.JSX.Element | null {
  const tokens = useSyncExternalStore(store.subscribe, () => mapTokens(levelObjects(store.getState())));
  useSyncExternalStore(looksChanged, () => looksRevision);
  const chosen = ids.flatMap((id) => tokens[id] ?? []);
  const first = chosen[0];
  const look = first ? lookSource.shownLook(first) : null;
  const whole = look?.art.picture?.kind === 'vault' ? look.art.picture.path : null;
  const art = first ? tokenArtUrl(app, first, whole) : null;
  // Its tokens went (deleted, undone, another floor): the panel goes with them.
  useEffect(() => { if (!first) onClose(); }, [first, onClose]);
  if (!first || !look) return null;
  return (
    <RingPopover anchor={at} onClose={onClose} label={t('ringPanel.title')}>
      <RingPanel
        app={app}
        values={chosen.map((token) => placedPanelValue(lookSource.shownLook(token), placedBackground(token, placedLibraryToken(app, token)?.look)))}
        look={{ shown: look, pictureUrl: portraitPictureUrl }}
        art={art}
        vellumArt={{ tokens: chosen.map((token) => vellumArtOf(app, token, lookSource.shownLook(token))), cutsPaper: false }}
        wholeArt={whole !== null}
        onChange={(change) => changePlacedLooks(app, store, ids, change)}
      />
    </RingPopover>
  );
}

/** Opens the ring panel for placed tokens beside a point of the window; each change is one undo step for all of them. */
export function openMapRingPanel(app: App, store: StoreApi<ViewAtlasState>, ids: readonly string[], at: { x: number; y: number }, doc: Document = activeDocument): void {
  const container = getDomHost().createDiv(portalHost(doc), 'atlas-ring-panel-root');
  const root = createRoot(container);
  const close = (): void => {
    root.unmount();
    container.remove();
  };
  root.render(<MapRingPanel app={app} store={store} ids={ids} at={{ ...at, doc }} onClose={close} />);
}
