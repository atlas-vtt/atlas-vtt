import React, { useMemo, useState } from 'react';
import { setIcon, type App } from 'obsidian';
import { Search } from 'lucide-react';
import { Button } from '../packages/components/primitives/button';
import type { LibraryRing } from '../services/rings/RingLibrary';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { PortraitLook } from '../tokenLooks/portraitLayout';
import { t } from '../i18n';
import { AdjustOpening } from './AdjustOpening';
import { ArtRow, BackgroundRow, ColourRow } from './LookOptions';
import { ringMenuEntries } from './ringMenu';
import { ringMatches, shared, shownRingId, type PanelChange, type PanelPart, type PanelValue, type RingPanelEntry } from './ringPanelModel';
import { RingTileMenu, type OpenTileMenu } from './RingTileMenu';
import { NO_RING_KEY, RingTiles, type TileRing } from './RingTiles';
import { useRingImport } from './useRingImport';
import { useRingLibrary, useDefaultRing } from './useRingLibrary';
import { backgroundPictureEntries } from './backgroundPicture';
import { useArtReadings, type ArtReading, type ArtSource } from './vellum/artReadings';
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
  /** What plugins add; nothing is shown while it is empty. */
  entries?: readonly RingPanelEntry[];
  /** The whole picture of the art is there, so it can rise over the ring. */
  wholeArt?: boolean;
  /** Called where "Over the top" needs the picture chosen again. */
  onWholeArtNeeded?: (() => void) | undefined;
  /** The host saves later: a picture from the computer is held until then (`heldPictures.ts`), not stored at once. */
  holdPictures?: boolean;
  /** The art of each token the panel is open for, read for what it shows vellum through; none offers no vellum. */
  vellumArt?: VellumArt;
}

/** The tokens' art as vellum reads it, and whether art on paper can be cut out of it here (only where the art may change). */
export interface VellumArt {
  readonly sources: readonly ArtSource[];
  readonly cutsPaper: boolean;
}

/** Why none of the tokens can show vellum, once all their art is read; null while one can, or may. */
function noVellumOf(readings: readonly (ArtReading | undefined)[], art: VellumArt | undefined): string | null {
  if (!art || art.sources.length === 0) return t('ringPanel.noVellum.opaque');
  if (readings.some((reading) => reading === undefined)) return null;
  const shows = readings.some((reading) => reading?.surface === 'see-through' || (reading?.surface === 'paper' && art.cutsPaper));
  if (shows) return null;
  return art.cutsPaper ? t('ringPanel.noVellum.fills') : t('ringPanel.noVellum.opaque');
}

const keyOf = (id: string | null): string => id ?? NO_RING_KEY;

/**
 * The ring panel: search, Import…, "No ring" and every ring as a tile showing this token's own art
 * wearing it, then the token's colour, background and art, then what plugins add. A click shows at
 * once; the host applies each change to every token it is open for.
 */
export function RingPanel({ app, values, look, art, onChange, part = 'all', entries = [], wholeArt = true, onWholeArtNeeded, holdPictures = false, vellumArt }: RingPanelProps): React.JSX.Element {
  const rings = useRingLibrary(app);
  const defaultRing = useDefaultRing(app);
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<OpenTileMenu | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<LibraryRing | null>(null);
  // The chosen tile takes focus as the panel opens, so keys reach the panel and not what opened it.
  const [focusRequest, setFocusRequest] = useState(1);
  const importer = useRingImport(app);
  const readings = useArtReadings(part === 'all' ? vellumArt?.sources ?? [] : []);

  const tiles = useMemo((): TileRing[] => {
    const all: TileRing[] = [null, ...rings];
    return query.trim() ? all.filter((ring) => ringMatches(query, ring ? ring.ring.name : t('ringPanel.noRing'), ring?.ring.tags)) : all;
  }, [rings, query]);

  const shownIds = values.map((value) => shownRingId(value, defaultRing.id));
  const chosen = shownIds.length > 0 && shownIds.every((id) => id === shownIds[0]) ? keyOf(shownIds[0]!) : null;
  const ring = shared(values, 'ring');
  const wearsRing = chosen !== NO_RING_KEY && !(ring === null);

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
  const changeRing = (id: string, change: Parameters<RingLibrary['update']>[1]): void => {
    const library = RingLibrary.forApp(app);
    if (library.get(id)?.readOnly === false) library.update(id, change);
  };

  const renamed = (name: string | null): void => {
    if (name && renaming) changeRing(renaming, { name });
    setRenaming(null);
  };

  if (adjusting) {
    return (
      <div className="atlas-ring-panel">
        <AdjustOpening ring={adjusting} art={art} onDone={(change) => {
          if (change) changeRing(adjusting.ring.id, change);
          setAdjusting(null);
        }} />
      </div>
    );
  }

  return (
    <div className={`atlas-ring-panel${importer.dragging ? ' atlas-ring-panel--dropping' : ''}`} {...importer.dropHandlers}>
      <div className="atlas-ring-panel__search">
        <Search className="atlas-ring-panel__search-icon" aria-hidden />
        <input
          type="search"
          value={query}
          placeholder={t('ringPanel.search')}
          aria-label={t('ringPanel.search')}
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown') return;
            event.preventDefault();
            setFocusRequest((request) => request + 1);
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
        chosen={chosen}
        defaultKey={keyOf(defaultRing.id)}
        look={look}
        art={art}
        onChoose={(choice) => onChange({ ring: choice?.ring.id ?? null })}
        onMenu={openMenu}
        renaming={renaming}
        onRenamed={renamed}
        focusRequest={focusRequest}
      />
      {tiles.length === 0 && <p className="atlas-ring-panel__empty">{t('ringPanel.noMatch')}</p>}
      {part === 'all' && (
        <div className="atlas-ring-panel__options">
          {wearsRing && <ColourRow value={shared(values, 'colour')} onChange={onChange} />}
          <BackgroundRow
            value={shared(values, 'background')}
            onChange={onChange}
            noVellum={noVellumOf(readings, vellumArt)}
            onPicture={(anchor) => {
              const box = anchor.getBoundingClientRect();
              setMenu({ at: { x: box.left, y: box.bottom }, tile: anchor, entries: backgroundPictureEntries(app, (picture) => onChange({ background: { picture } }), holdPictures) });
            }}
          />
          {wearsRing && <ArtRow value={shared(values, 'over')} onChange={onChange} wholeArt={wholeArt} onWholeArtNeeded={onWholeArtNeeded} />}
        </div>
      )}
      {part === 'all' && entries.length > 0 && (
        <div className="atlas-ring-panel__entries">
          {entries.map((entry) => (
            <Button key={entry.id} variant="outline" size="sm" className="atlas-ring-panel__entry" onClick={() => entry.open()}>
              {entry.icon && <span className="atlas-ring-panel__entry-icon" aria-hidden ref={(el) => { if (el) setIcon(el, entry.icon!); }} />}
              {entry.title}
            </Button>
          ))}
        </div>
      )}
      <RingTileMenu menu={menu} onClose={() => setMenu(null)} />
    </div>
  );
}

