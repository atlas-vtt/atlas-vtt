import React, { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { App } from 'obsidian';
import type { StoreApi } from 'zustand';
import { getDomHost } from '../host/dom';
import { portalHost } from '../host/portalHost';
import type { ViewAtlasState } from '../storeFactory';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';
import { lookSource } from '../tokenLooks/lookSource';
import type { TokenEntity } from '../types';
import { t } from '../i18n';
import type { FigureArt } from './LookFigure';
import { placedChange, placedLibraryToken, placedPanelValue } from './placedLook';
import { RingPanel } from './RingPanel';
import { RingPopover } from './RingPopover';
import { useImageSize } from './PreviewRing';

/** Where a token's art loads from: its whole art where its look keeps one, else its picture. */
export function tokenArtUrl(app: App, token: Pick<TokenEntity, 'imagePath'>, whole: string | null): string | null {
  const file = app.vault.getFileByPath(whole ?? token.imagePath);
  return file ? app.vault.getResourcePath(file) : null;
}

interface MapRingPanelProps {
  app: App;
  store: StoreApi<ViewAtlasState>;
  ids: readonly string[];
  at: { x: number; y: number; doc: Document };
  onClose: () => void;
}

function MapRingPanel({ app, store, ids, at, onClose }: MapRingPanelProps): React.JSX.Element | null {
  const tokens = useSyncExternalStore(store.subscribe, () => mapTokens(levelObjects(store.getState())));
  const chosen = ids.flatMap((id) => tokens[id] ?? []);
  const first = chosen[0];
  const look = first ? lookSource.shownLook(first) : null;
  const whole = look?.art.picture?.kind === 'vault' ? look.art.picture.path : null;
  const url = first ? tokenArtUrl(app, first, whole) : null;
  const size = useImageSize(url ?? '');
  if (!first || !look) return null;
  const art: FigureArt | null = url && size ? { url, ...size } : null;
  return (
    <RingPopover anchor={at} onClose={onClose} label={t('ringPanel.title')}>
      <RingPanel
        app={app}
        values={chosen.map((token) => placedPanelValue(lookSource.shownLook(token)))}
        look={look}
        art={art}
        wholeArt={whole !== null}
        onChange={(change) => {
          const current = mapTokens(levelObjects(store.getState()));
          store.getState().updateTokens(ids.flatMap((id) => {
            const token = current[id];
            return token ? [{ id, changes: placedChange(token, change, placedLibraryToken(app, token)?.look) }] : [];
          }));
        }}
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
