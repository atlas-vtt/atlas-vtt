import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import { useCoarsePointer } from '../../../platform/useCoarsePointer';
import { t } from '../../../i18n';
import { useMoreToScroll } from '../dm-screen/sound/useMoreToScroll';
import type { ItemKind } from './inventoryRows';
import { useStripFit } from './useStripFit';
import './inventory-popover.scss';
import './kind-strip.scss';

/** What a list is narrowed to: a kind of item, and a rarity within it; among notes, a folder. */
export interface KindChoice {
  readonly kind: string | null;
  readonly rarity: string | null;
}
export const EVERYTHING: KindChoice = { kind: null, rarity: null };

/** Rest, not brush past: only where the pointer stays does a chip open its list, and the way there leads over the gap. */
const OPEN_MS = 320;
const CLOSE_MS = 160;
/** How long a finger must stay for a tap to become a hold. */
const HOLD_MS = 450;
const ALL = 'all';
const MORE = 'more';
const idOf = (kind: string): string => `kind:${kind}`;

interface KindStripProps {
  readonly kinds: readonly ItemKind[];
  /** How many there are of every kind together. */
  readonly all: number;
  readonly chosen: KindChoice;
  readonly onChoose: (choice: KindChoice) => void;
  /** What the row is, and what stands behind its "…". */
  readonly label: string;
  readonly more: string;
  readonly glyph: (kind: string) => React.ReactNode;
}

/**
 * The kinds of items or folders of notes there are, as on the players' page: one row that never wraps. What does
 * not fit stands behind "…"; under a finger the row scrolls sideways instead. A kind the pointer rests on, or a finger
 * holds, offers its rarities. A kind the search finds nothing of stays, and says 0.
 */
export function KindStrip({ kinds, all, chosen, onChoose, label, more, glyph }: KindStripProps): React.JSX.Element {
  const coarse = useCoarsePointer();
  const row = useRef<HTMLDivElement>(null);
  const chips = useRef(new Map<string, HTMLElement>());
  const timer = useRef(0);
  const pointed = useRef<string | null>(null);
  const held = useRef(false);
  /** The chip whose list is open, and where that stands. */
  const [open, setOpen] = useState<{ readonly id: string; readonly left: number } | null>(null);
  const visible = useStripFit(row, chips, [ALL, ...kinds.map(({ kind }) => idOf(kind))], MORE, JSON.stringify([all, kinds.map(({ kind, count }) => [kind, count]), chosen.kind]), coarse);
  useMoreToScroll(row);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const hidden = kinds.slice(visible - 1);
  const isHidden = hidden.some(({ kind }) => kind === chosen.kind);

  const show = (id: string): void => {
    const chip = chips.current.get(id);
    if (chip !== undefined) setOpen({ id, left: chip.offsetLeft - (row.current?.scrollLeft ?? 0) });
  };
  const after = (ms: number, then: () => void): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(then, ms);
  };
  const rest = (id: string, opens: boolean): void => after(opens ? OPEN_MS : CLOSE_MS, () => (opens ? show(id) : setOpen(null)));
  const leave = (): void => {
    pointed.current = null;
    if (!coarse) after(CLOSE_MS, () => setOpen(null));
  };
  const choose = (choice: KindChoice): void => {
    window.clearTimeout(timer.current);
    setOpen(null);
    onChoose(choice);
  };

  const chip = (id: string, opens: boolean, isChosen: boolean, onClick: () => void, content: React.ReactNode, isShown = true): React.JSX.Element => (
    <button
      key={id} ref={(element) => void (element === null ? chips.current.delete(id) : chips.current.set(id, element))}
      type="button" className="atlas-inventory-kinds__kind" aria-pressed={isChosen} hidden={!isShown}
      {...(opens && { 'aria-haspopup': 'menu', 'aria-expanded': open?.id === id })} {...(id === MORE && { 'aria-label': more })}
      // A row that came under a resting pointer opens nothing.
      onPointerMove={(event) => {
        if (coarse || pointed.current === id || (event.movementX === 0 && event.movementY === 0)) return;
        pointed.current = id;
        rest(id, opens);
      }}
      onPointerDown={() => {
        held.current = false;
        if (coarse && opens) after(HOLD_MS, () => {
          held.current = true;
          show(id);
        });
      }}
      onPointerUp={() => coarse && window.clearTimeout(timer.current)}
      onPointerCancel={() => window.clearTimeout(timer.current)}
      onClick={() => held.current || onClick()}
    >
      {content}
    </button>
  );
  const entry = (choice: KindChoice, label: string, count: number, glyph?: React.ReactNode): React.JSX.Element => (
    <button key={label} type="button" role="menuitemradio" aria-checked={choice.kind === chosen.kind && choice.rarity === chosen.rarity} className="atlas-inventory-option" onClick={() => choose(choice)}>
      {glyph}
      {label}
      <span className="atlas-inventory-kinds__count">{count}</span>
    </button>
  );
  const opened = kinds.find(({ kind }) => idOf(kind) === open?.id);

  return (
    <div
      className="atlas-inventory-kinds" onPointerLeave={leave}
      onBlur={(event) => event.currentTarget.contains(event.relatedTarget) || setOpen(null)}
      onKeyDown={(event) => {
        const id = [...chips.current].find(([, element]) => element === event.target)?.[0];
        if (event.key === 'Escape' && open !== null) {
          event.stopPropagation();
          setOpen(null);
        } else if (event.key === 'ArrowDown' && id !== undefined && (event.target as HTMLElement).ariaHasPopup !== null) {
          event.preventDefault();
          show(id);
        }
      }}
    >
      <div ref={row} role="group" aria-label={label} className="atlas-inventory-kinds__row" data-scrolls={coarse || undefined}>
        {chip(ALL, false, chosen.kind === null, () => choose(EVERYTHING), <>{t('inventory.all')}<span className="atlas-inventory-kinds__count">{all}</span></>)}
        {kinds.map(({ kind, count, rarities }, index) => chip(idOf(kind), rarities.length > 0, kind === chosen.kind, () => choose({ kind, rarity: null }), (
          <>
            {glyph(kind)}
            {kind}
            <span className="atlas-inventory-kinds__count">{count}</span>
          </>
        ), index < visible - 1))}
        {hidden.length > 0 && chip(MORE, true, isHidden, () => (open?.id === MORE ? setOpen(null) : show(MORE)), <><MoreHorizontal aria-hidden="true" />{isHidden && chosen.kind}</>)}
      </div>
      {open !== null && (open.id === MORE || opened !== undefined) && (
        <div role="menu" aria-label={opened?.kind ?? more} className="atlas-inventory-popover atlas-inventory-kinds__list" style={{ '--atlas-kinds-left': `${open.left}px` } as React.CSSProperties} onPointerEnter={() => window.clearTimeout(timer.current)}>
          {opened !== undefined
            ? opened.rarities.map(({ rarity, count }) => entry({ kind: opened.kind, rarity }, rarity, count))
            : hidden.map(({ kind, count }) => entry({ kind, rarity: null }, kind, count, glyph(kind)))}
        </div>
      )}
      {chosen.rarity !== null && (
        <button type="button" className="atlas-inventory-kinds__cut" aria-label={t('inventory.removeCut', { label: chosen.rarity })} onClick={() => choose({ ...chosen, rarity: null })}>
          {chosen.rarity}
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
