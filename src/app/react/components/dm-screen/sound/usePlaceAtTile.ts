import { useLayoutEffect, useState, type RefObject } from 'react';
import { observeResize } from '../../../../utils/observeResize';
import { visibleViewport } from '../../../../host/visibleViewport';
import { placeUnderTile, type PopoverPlace } from './moodPopoverPlacement';

export interface PlaceAtTileOptions {
  /** What opened the popover, where that is not its tile: a press on it is the opener's own, not one elsewhere. */
  opener?: HTMLElement;
  /** What scrolls within the popover: given one, the popover is cut to the room on its side and this takes the rest. */
  scroller?: RefObject<HTMLElement | null>;
  /** The popover's left edge stands at its tile's, where it would else be centred on it. */
  fromStart?: boolean;
}

/**
 * Keeps the popover at its tile while the page scrolls, the window changes size or the popover's own content does
 * (one standing above its anchor must grow upwards), and closes it on a press elsewhere.
 */
export function usePlaceAtTile(ref: RefObject<HTMLDivElement | null>, anchor: HTMLElement, onClose: () => void, { opener = anchor, scroller, fromStart = false }: PlaceAtTileOptions = {}): PopoverPlace | null {
  const [place, setPlace] = useState<PopoverPlace | null>(null);
  useLayoutEffect(() => {
    const doc = anchor.ownerDocument;
    const win = doc.defaultView ?? window;
    const measure = (): void => {
      const box = ref.current;
      if (!box) return;
      const tile = anchor.getBoundingClientRect();
      const seen = visibleViewport(win);
      // A popover cut short is as tall as its content would make it, the part its scroller hides included.
      const inner = scroller?.current;
      const height = box.offsetHeight + (inner ? inner.scrollHeight - inner.clientHeight : 0);
      setPlace(placeUnderTile(tile, { width: box.offsetWidth, height }, { width: seen.right, height: seen.bottom }, scroller !== undefined, fromStart));
    };
    const press = (event: Event): void => {
      const target = event.target as Node | null;
      if (target && (ref.current?.contains(target) || opener.contains(target))) return;
      // A picker or another Obsidian modal opened from the popover stands outside it; its presses keep the popover open.
      const element = target as Element | null;
      if (element && typeof element.closest === 'function' && element.closest('.modal-container')) return;
      onClose();
    };
    measure();
    const unobserve = ref.current ? observeResize([ref.current], measure) : () => undefined;
    win.addEventListener('resize', measure);
    doc.addEventListener('scroll', measure, true);
    doc.addEventListener('pointerdown', press, true);
    return () => {
      unobserve();
      win.removeEventListener('resize', measure);
      doc.removeEventListener('scroll', measure, true);
      doc.removeEventListener('pointerdown', press, true);
    };
  }, [anchor, onClose, opener, ref, scroller, fromStart]);
  return place;
}
