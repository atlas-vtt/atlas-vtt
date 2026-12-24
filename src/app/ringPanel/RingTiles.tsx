import React, { useEffect, useRef, useState } from 'react';
import type { LibraryRing } from '../services/rings/RingLibrary';
import { TokenPortrait } from '../packages/components/shared/TokenPortrait';
import type { PortraitLook } from '../tokenLooks/portraitLayout';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import { t } from '../i18n';

/** A tile: a ring of the library, or `null` for no ring. */
export type TileRing = LibraryRing | null;

export const NO_RING_KEY = '';
export const tileKey = (ring: TileRing): string => ring?.ring.id ?? NO_RING_KEY;

interface RingTilesProps {
  tiles: readonly TileRing[];
  /** Tiles in a row; the arrow keys up and down move by it. */
  columns: number;
  /** Why no ring can be chosen (no token is there to wear it); null where one can. The tiles stay, their menus too. */
  off: string | null;
  /** The key of the chosen tile, or null where the tokens differ or none is chosen. */
  chosen: string | null;
  /** The default ring's key (`tileKey`): its tile carries a dot. */
  defaultKey: string;
  /** The token as the tiles show it: its look, the ring of each tile put in, and its art's address (null: none). */
  look: PortraitLook;
  art: string | null;
  onChoose: (ring: TileRing) => void;
  onMenu: (ring: TileRing, at: { x: number; y: number }, tile: HTMLElement) => void;
  /** The tile whose name is being renamed in place, and what ends that. */
  renaming: string | null;
  onRenamed: (name: string | null) => void;
  /** Goes up to focus the chosen tile; 0 leaves focus alone. */
  focusChosen: number;
  /** Goes up to focus the tile focus was last on (else the chosen one, or the first): the search field passed focus down. */
  focusRequest: number;
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const finish = (value: string | null): void => {
    if (done.current) return;
    done.current = true;
    onDone(value);
  };
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);
  return (
    <input
      ref={input}
      className="atlas-ring-tile__rename"
      defaultValue={name}
      aria-label={t('ringPanel.rename')}
      spellCheck={false}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') finish(event.currentTarget.value.trim() || null);
        if (event.key === 'Escape') finish(null);
      }}
      onBlur={(event) => finish(event.currentTarget.value.trim() || null)}
    />
  );
}

/**
 * The rings as tiles, each showing the token wearing it: "No ring" first. One tab stop, the chosen
 * tile; the arrow keys, Home and End move among them and Enter or Space chooses. Tiles out of
 * sight are skipped by layout and paint (`content-visibility`), so hundreds scroll smoothly.
 */
export function RingTiles({ tiles, columns, off, chosen, defaultKey, look, art, onChoose, onMenu, renaming, onRenamed, focusChosen, focusRequest }: RingTilesProps): React.JSX.Element {
  const grid = useRef<HTMLDivElement>(null);
  const keys = tiles.map(tileKey);
  const [focused, setFocused] = useState<string | null>(null);
  const stop = keys.includes(focused ?? '\0') ? focused : chosen !== null && keys.includes(chosen) ? chosen : keys[0] ?? null;

  /** Focuses a tile; its `onFocus` makes it the tab stop. */
  const focusTile = (key: string): void => {
    [...(grid.current?.querySelectorAll<HTMLElement>('[data-ring-key]') ?? [])].find((tile) => tile.dataset.ringKey === key)?.focus({ preventScroll: false });
  };

  useEffect(() => {
    if (focusRequest > 0 && stop !== null) focusTile(stop);
    // Only a new request moves focus; a change of the list while the field is focused does not.
  }, [focusRequest]);
  useEffect(() => {
    // The one that had focus last may be another token's.
    const target = chosen !== null && keys.includes(chosen) ? chosen : stop;
    if (focusChosen > 0 && target !== null) focusTile(target);
  }, [focusChosen]);

  const onKeyDown = (event: React.KeyboardEvent, index: number): void => {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? keys.length - 1 : steps[event.key] !== undefined ? index + steps[event.key]! : null;
    if (target === null) return;
    event.preventDefault();
    const key = keys[Math.max(0, Math.min(keys.length - 1, target))];
    if (key !== undefined) focusTile(key);
  };

  const radios = (
    <div
      ref={grid}
      className={`atlas-ring-tiles${off !== null ? ' atlas-ring-tiles--off' : ''}`}
      style={{ '--atlas-ring-columns': columns } as React.CSSProperties}
      role="radiogroup"
      aria-label={t('ringPanel.rings')}
      aria-disabled={off !== null || undefined}
    >
      {tiles.map((ring, index) => {
        const key = keys[index]!;
        const name = ring ? ring.ring.name : t('ringPanel.noRing');
        const renamingThis = renaming === key && ring !== null;
        return (
          <div key={key} className={`atlas-ring-tile${key === chosen ? ' atlas-ring-tile--chosen' : ''}`}>
            <button
              type="button"
              role="radio"
              aria-checked={key === chosen}
              aria-label={name}
              data-ring-key={key}
              tabIndex={key === stop ? 0 : -1}
              className="atlas-ring-tile__choose"
              onClick={() => { if (off === null) onChoose(ring); }}
              onFocus={() => setFocused(key)}
              onKeyDown={(event) => onKeyDown(event, index)}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onMenu(ring, { x: event.clientX, y: event.clientY }, event.currentTarget);
              }}
            >
              <span className="atlas-ring-tile__figure">
                {/* Without art, "No ring" would be empty: it shows the crossed circle of the ring button. */}
                {ring === null && art === null
                  ? <span className="atlas-ring-button__none" aria-hidden />
                  : <TokenPortrait src={art} look={{ ...look, shown: { ...look.shown, ring: ring?.shown ?? null } }} alt="" moving />}
              </span>
              <span className="atlas-ring-tile__name" hidden={renamingThis}>{name}</span>
              {key === defaultKey && <span className="atlas-ring-tile__default" role="img" aria-label={t('ringPanel.usedForNew')} />}
            </button>
            {renamingThis && <RenameField name={ring.ring.name} onDone={onRenamed} />}
          </div>
        );
      })}
    </div>
  );
  return <LabelTooltip label={off ?? ''} describe suppressed={off === null}>{radios}</LabelTooltip>;
}
