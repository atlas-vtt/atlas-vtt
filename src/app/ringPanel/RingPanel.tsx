import React, { useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { Search } from 'lucide-react';
import { Button } from '../packages/components/primitives/button';
import type { LibraryRing } from '../services/rings/RingLibrary';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { PortraitLook } from '../tokenLooks/portraitLayout';
import { t } from '../i18n';
import { TOP_ARC } from '../tokenLooks/overArc';
import { AdjustOpening } from './AdjustOpening';
import { AdjustOver } from './AdjustOver';
import { ArtRow, BackgroundRow, ColourRow } from './LookOptions';
import { ringMenuEntries } from './ringMenu';
import { ringMatches, shared, shownRingId, type PanelChange, type PanelPart, type PanelValue } from './ringPanelModel';
import { RingTileMenu, type OpenTileMenu } from './RingTileMenu';
import { NO_RING_KEY, RingTiles, type TileRing } from './RingTiles';
import { useRingImport } from './useRingImport';
import { useRingLibrary, useDefaultRing } from './useRingLibrary';
import { backgroundPictureEntries } from './backgroundPicture';
import { useArtReadings } from './vellum/artReadings';
import { noVellumOf, type VellumArt } from './vellum/vellumArt';
import { remakeOpeningVellums } from './vellum/openingVellums';
import { runInBackground } from '../utils/backgroundTask';
import './ring-panel.scss';

export interface RingPanelProps {
  app: App;
  /** One value per token the panel is open for; where they differ the panel says "mixed" and changes only what is touched. */
  values: readonly PanelValue[];
  /** The first token's look and its art's address, which every tile shows with its own ring. */
  look: PortraitLook;
  art: string | null;
  onChange: (change: PanelChange) => void;
  /** `rings` shows only search, import and the rings: the default ring of Appearance. */
  part?: PanelPart;
  /** The whole picture of the art is there, so it can rise over the ring. */
  wholeArt?: boolean;
  /** Called where "Over the ring" needs the picture chosen again. */
  onWholeArtNeeded?: (() => void) | undefined;
  /** The host saves later: a picture from the computer is held until then (`heldPictures.ts`), not stored at once. */
  holdPictures?: boolean;
  /** The art of each token the panel is open for, read for what it shows vellum through; none offers no vellum. */
  vellumArt?: VellumArt;
  /** Where the art comes over the ring is chosen on the tokens' cards, not in the panel. */
  arcOnCards?: boolean;
  /** Tiles in a row. */
  columns?: number;
  /** Goes up to focus the chosen tile. A panel that opens focuses it at once, so keys reach the panel and not what opened it; 0 leaves focus alone. */
  focus?: number;
  /** Stands over the search, a part of the panel: what is dropped on it is dropped on the panel. */
  title?: React.ReactNode;
}

const keyOf = (id: string | null): string => id ?? NO_RING_KEY;

/**
 * The ring panel: search, Import, "No ring" and every ring as a tile showing this token's own art
 * wearing it, then the token's colour, background and art. A click shows at
 * once; the host applies each change to every token it is open for.
 */
export type { VellumArt };

export function RingPanel({ app, values, look, art, onChange, part = 'all', wholeArt = true, onWholeArtNeeded, holdPictures = false, vellumArt, arcOnCards = false, columns = 4, focus = 1, title }: RingPanelProps): React.JSX.Element {
  const rings = useRingLibrary(app);
  const defaultRing = useDefaultRing(app);
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<OpenTileMenu | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<LibraryRing | 'over' | null>(null);
  const [asked, setAsked] = useState(0);
  // A search that hides the ring to focus gives way to it.
  const [lastFocus, setLastFocus] = useState(focus);
  if (focus !== lastFocus) {
    setLastFocus(focus);
    setQuery('');
  }
  const importer = useRingImport(app);
  const readings = useArtReadings(part === 'all' ? vellumArt?.tokens.map((token) => token.source) ?? [] : []);

  const tiles = useMemo((): TileRing[] => {
    const all: TileRing[] = [null, ...rings];
    return query.trim() ? all.filter((ring) => ringMatches(query, ring ? ring.ring.name : t('ringPanel.noRing'), ring?.ring.tags)) : all;
  }, [rings, query]);

  const shownIds = values.map((value) => shownRingId(value, defaultRing.id));
  const chosen = shownIds.length > 0 && shownIds.every((id) => id === shownIds[0]) ? keyOf(shownIds[0]!) : null;
  const ring = shared(values, 'ring');
  const noToken = values.length === 0 ? t('ringPanel.selectTokenFirst') : null;
  const noRing = noToken ?? (chosen === NO_RING_KEY || ring === null ? t('ringPanel.noRingSelected') : null);

  const openMenu = (ringOfTile: TileRing, at: { x: number; y: number }, tile: HTMLElement): void => {
    setMenu({
      at, tile,
      entries: ringMenuEntries(app, ringOfTile, {
        useForNew: (chosenRing) => defaultRing.set(chosenRing?.ring.id ?? null),
        rename: (target) => setRenaming(target.ring.id),
        adjustOpening: (target) => setAdjusting(target),
      }),
    });
  };

  /** Changes an own ring that is still there: sync, a plugin or another window may delete it while the GM names or adjusts it. */
  const changeRing = (id: string, change: Parameters<RingLibrary['update']>[1]): boolean => {
    const library = RingLibrary.forApp(app);
    if (library.get(id)?.readOnly !== false) return false;
    library.update(id, change);
    return true;
  };

  const renamed = (name: string | null): void => {
    if (name && renaming) changeRing(renaming, { name });
    setRenaming(null);
  };

  /** Back among the rings, where the keys were. */
  const adjusted = (): void => {
    setAdjusting(null);
    setAsked((request) => request + 1);
  };

  const panelClass = `atlas-ring-panel${importer.dragging ? ' atlas-ring-panel--dropping' : ''}`;
  const dropHint = importer.dragging && <div className="atlas-ring-panel__drop">{t('ringPanel.drop')}</div>;

  if (adjusting) {
    return (
      <div className={panelClass} {...importer.dropHandlers}>
        {title}
        {adjusting === 'over' ? (
          <AdjustOver look={look} art={art} arc={look.shown.over?.kind === 'arc' ? look.shown.over.arc : TOP_ARC} onDone={(arc) => {
            if (arc) onChange({ arc });
            adjusted();
          }} />
        ) : (
          <AdjustOpening ring={adjusting} art={art} onDone={(change) => {
            // The vellums of the library tokens wearing it were laid out for the old opening.
            if (change && changeRing(adjusting.ring.id, change)) runInBackground(remakeOpeningVellums(app, adjusting.ring.id), 'Making vellums anew for a ring\'s opening');
            adjusted();
          }} />
        )}
        {dropHint}
      </div>
    );
  }

  return (
    <div className={panelClass} {...importer.dropHandlers}>
      {title}
      <div className="atlas-ring-panel__search">
        <Search className="atlas-ring-panel__search-icon" aria-hidden />
        <input
          type="search"
          value={query}
          placeholder={t('ringPanel.search')}
          aria-label={t('ringPanel.search')}
          spellCheck={false}
          data-filled={query ? '' : undefined}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && query) {
              event.preventDefault();
              setQuery('');
            }
            if (event.key !== 'ArrowDown') return;
            event.preventDefault();
            setAsked((request) => request + 1);
          }}
        />
        <Button
          variant="outline"
          size="sm"
          className="atlas-ring-panel__import"
          disabled={importer.busy}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setMenu({ at: { x: box.left, y: box.bottom }, tile: event.currentTarget, entries: importer.menuEntries() });
          }}
        >
          {importer.busy ? t('ringPanel.importing', { done: importer.done, total: importer.total }) : t('ringPanel.import')}
        </Button>
      </div>
      <RingTiles
        tiles={tiles}
        columns={columns}
        off={noToken}
        chosen={chosen}
        defaultKey={keyOf(defaultRing.id)}
        look={look}
        art={art}
        onChoose={(choice) => onChange({ ring: choice?.ring.id ?? null })}
        onMenu={openMenu}
        renaming={renaming}
        onRenamed={renamed}
        focusChosen={focus}
        focusRequest={asked}
      />
      {tiles.length === 0 && <p className="atlas-ring-panel__empty">{t('ringPanel.noMatch')}</p>}
      {part === 'all' && (
        <div className="atlas-ring-panel__options">
          <ColourRow value={shared(values, 'colour')} onChange={onChange} off={noRing} />
          <BackgroundRow
            value={shared(values, 'background')}
            onChange={onChange}
            noVellum={noVellumOf(readings, vellumArt)}
            off={noToken}
            onPicture={(anchor) => {
              const box = anchor.getBoundingClientRect();
              setMenu({ at: { x: box.left, y: box.bottom }, tile: anchor, entries: backgroundPictureEntries(app, (picture) => onChange({ background: { picture } }), holdPictures) });
            }}
          />
          <ArtRow value={shared(values, 'over')} onChange={onChange} wholeArt={wholeArt} onWholeArtNeeded={onWholeArtNeeded} off={noRing} onAdjust={arcOnCards ? undefined : () => setAdjusting('over')} />
        </div>
      )}
      {dropHint}
      <RingTileMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  );
}

