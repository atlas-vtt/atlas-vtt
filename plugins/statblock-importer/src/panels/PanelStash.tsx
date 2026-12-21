import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, type MotionStyle } from 'framer-motion';
import { usePrefersReducedMotion } from '../ui/common/usePrefersReducedMotion';
import { t } from '../i18n';
import type { PanelActions } from './PanelLayerView';
import type { PanelRecord } from './panelPlace';
import { HEAP, stashTargets, type StashState } from './stashFan';
import { StashCard } from './StashCard';

const STASH_STYLE: MotionStyle = { width: HEAP.width, height: HEAP.height };

interface PanelStashProps {
  /** The stashed panels, newest first: the newest lies in front. */
  readonly cards: readonly PanelRecord[];
  /** Its depth among the layer's panels (`layerDepths`). */
  readonly depth: number;
  readonly actions: Pick<PanelActions, 'place' | 'stashOpened'>;
}

/** The view's edge spacing, which the stash keeps from the view's left edge and the open column from its top. */
function stashEdge(element: HTMLElement): number {
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return parseFloat(style?.getPropertyValue('--asi-stash-edge') ?? '') || 0;
}

/** The room the open columns have, from the heap's bottom-left corner. */
interface OpenRoom {
  /** Up to the layer's top, less the view's edge spacing. */
  readonly up: number;
  /** To the layer's right edge, less the view's edge spacing. */
  readonly across: number;
}

function openRoom(heap: HTMLElement): OpenRoom {
  const frame = heap.closest('.asi-panels')?.getBoundingClientRect();
  const box = heap.getBoundingClientRect();
  const edge = stashEdge(heap);
  return frame ? { up: box.bottom - frame.top - edge, across: frame.right - box.left - edge } : { up: 0, across: 0 };
}

/** Escape or a press outside closes the open column; the press still does what it does there. */
function useCloseOutside(open: boolean, stash: React.RefObject<HTMLDivElement | null>, close: () => void): void {
  useEffect(() => {
    const element = stash.current;
    if (!open || !element) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      // The column's own key: it closes the column, never a full panel or the map's selection behind it.
      event.stopPropagation();
      close();
    };
    const doc = element.ownerDocument;
    const win = doc.defaultView;
    if (!win) return undefined;
    const onPress = (event: PointerEvent): void => {
      if (!(event.target instanceof win.Node) || !element.contains(event.target)) close();
    };
    win.addEventListener('keydown', onKey, true);
    doc.addEventListener('pointerdown', onPress, true);
    return () => {
      win.removeEventListener('keydown', onKey, true);
      doc.removeEventListener('pointerdown', onPress, true);
    };
  }, [open, stash, close]);
}

/** On Atlas's host while a menu of Atlas's own controls at the view's corner is open; the stash hides then. */
const CORNER_BUSY = 'data-atlas-corner-busy';

/**
 * Closes the open column when a menu of Atlas's corner controls opens (online play's), so the hidden column neither
 * keeps Escape from that menu nor springs open again after it. The layer is the host's child, as the stylesheet's rule.
 */
function useCloseWhenCornerBusy(open: boolean, stash: React.RefObject<HTMLDivElement | null>, close: () => void): void {
  useEffect(() => {
    const host = stash.current?.closest('.asi-panel-layer')?.parentElement;
    const Watch = host?.ownerDocument.defaultView?.MutationObserver;
    if (!open || !host || !Watch) return undefined;
    const follow = (): void => {
      if (host.hasAttribute(CORNER_BUSY)) close();
    };
    const watch = new Watch(follow);
    watch.observe(host, { attributes: true, attributeFilter: [CORNER_BUSY] });
    follow();
    return () => watch.disconnect();
  }, [open, stash, close]);
}

/**
 * Whether the pointer has moved since the column opened. The opening column slides cards under a pointer that stands
 * still, and the browser takes that for hovering them: a card's name and close button would show unasked.
 */
function usePointerMovedSince(open: boolean, stash: React.RefObject<HTMLDivElement | null>): boolean {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    const doc = stash.current?.ownerDocument;
    if (!open || !doc) return undefined;
    const onMove = (): void => setMoved(true);
    doc.addEventListener('pointermove', onMove, { capture: true, once: true });
    return () => {
      doc.removeEventListener('pointermove', onMove, { capture: true });
      setMoved(false);
    };
  }, [open, stash]);
  return moved;
}

/**
 * The stash of a view's panels: a heap of their books at the view's left edge, above Atlas's own controls there, the
 * book stashed last in front. Hovered, the books under it pop up behind it. Pressed, a single book shows its panel
 * again; several stand in a column going up, over all of the map's interface, and a book shows its panel.
 */
export function PanelStash({ cards, depth, actions }: PanelStashProps): React.JSX.Element | null {
  const reduced = usePrefersReducedMotion();
  // A stash that comes with a book's flight stands still: the flight brings its first book.
  const [flownIn] = useState(() => cards[0]?.flight === 'landing');
  const stash = useRef<HTMLDivElement>(null);
  const heap = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);
  const [opened, setOpen] = useState(false);
  const [room, setRoom] = useState<OpenRoom>({ up: 0, across: 0 });
  const [edge, setEdge] = useState(0);
  const count = cards.length;
  const open = opened && count > 1;
  const close = useCallback(() => setOpen(false), []);
  useCloseOutside(open, stash, close);
  useCloseWhenCornerBusy(open, stash, close);
  const armed = usePointerMovedSince(open, stash);
  useLayoutEffect(() => {
    if (!open || !heap.current) return;
    const next = openRoom(heap.current);
    setRoom((previous) => (previous.up === next.up && previous.across === next.across ? previous : next));
  }, [open, count]);
  useLayoutEffect(() => {
    if (hovered && stash.current) setEdge(stashEdge(stash.current));
  }, [hovered]);
  useLayoutEffect(() => {
    if (stash.current) setEdge(stashEdge(stash.current));
  }, []);
  // A column left with one book is no column: the next book stashed finds the heap closed.
  useEffect(() => {
    if (count < 2) close();
  }, [count, close]);

  const state: StashState = open ? 'open' : hovered ? 'peeking' : 'closed';
  const targets = useMemo(() => stashTargets(count, state, room.up, edge, room.across), [count, state, room.up, edge, room.across]);
  const [front] = cards;
  if (!front) return null;
  const show = (panel: PanelRecord): void => {
    setOpen(false);
    actions.place(panel.id, 'show');
  };
  const press = (): void => {
    if (count === 1) {
      show(front);
      return;
    }
    // Opening ends the hover: the column closed again under the pointer lies in the heap until the pointer comes back.
    setHovered(false);
    setOpen(!open);
    if (!open) actions.stashOpened();
  };
  return (
    <motion.div
      ref={stash}
      className="asi-stash"
      role="group"
      aria-label={t('panel.stashed')}
      initial={flownIn ? false : { opacity: 0, scale: reduced ? 1 : 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      variants={{ gone: (flownOut: boolean) => (flownOut ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: reduced ? 1 : 0.9 }) }}
      exit="gone"
      style={{ ...STASH_STYLE, zIndex: depth }}
      onPointerEnter={() => {
        if (!open) setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
    >
      <button
        ref={heap}
        type="button"
        className="asi-stash__heap"
        data-state={state}
        aria-expanded={count > 1 ? open : undefined}
        aria-label={count > 1 ? t('panel.stashCount', { count }) : front.label}
        aria-description={count > 1 ? undefined : t('panel.showStashed')}
        onClick={press}
      />
      <div className="asi-stash__cards" data-open={open || undefined} data-armed={armed || undefined}>
        {cards.map((panel, index) => (
          <StashCard
            key={panel.id}
            panel={panel}
            target={targets[index]!}
            peeking={state === 'peeking'}
            interactive={open}
            arriving={index === 0 && count > 1 && !reduced}
            reduced={reduced}
            depth={count - index}
            onShow={() => show(panel)}
            onClose={() => actions.place(panel.id, 'close')}
          />
        ))}
      </div>
    </motion.div>
  );
}
