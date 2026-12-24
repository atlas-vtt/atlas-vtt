import { useRef, useState, type PointerEvent } from 'react';
import { pictureAt, type PagePicture } from '../../read/pagePictures';
import type { PagePoint } from '../../read/spreads';

/** A press that moves this many CSS pixels from where it began is a drag that draws a box, not a press on a picture. */
export const DRAG_PX = 8;

interface Held<T extends PagePicture> {
  readonly picture: T;
  readonly x: number;
  readonly y: number;
  readonly at: PagePoint;
}

/** The picture under the pointer and whether it is pressed, with the page's pointer events it takes. */
export interface PicturePress<T extends PagePicture = PagePicture> {
  readonly over: T | null;
  readonly pressed: boolean;
  /** Each tells whether it took the event: a press on a picture, until it is let go or becomes a drag. */
  readonly down: (event: PointerEvent, at: PagePoint) => boolean;
  readonly move: (event: PointerEvent, at: PagePoint) => boolean;
  readonly up: () => boolean;
  readonly leave: () => void;
  /** The press was taken from the page (a touch turned into a scroll): nothing is shown. */
  readonly cancel: () => void;
}

/**
 * A press on a picture of the page, as a screenshot tool takes it: let go where it began, it shows the picture
 * (`onShow`); moved `DRAG_PX` or more, it is a drag that draws a box from where it began (`onDrag`). Only while `free`
 * (no box drawn): with a box on the page every press is the box's, as before.
 */
export function usePicturePress<T extends PagePicture = PagePicture>(pictures: readonly T[], free: boolean, onShow: (picture: T) => void, onDrag: (from: PagePoint, to: PagePoint) => void): PicturePress<T> {
  const [over, setOver] = useState<T | null>(null);
  const [pressed, setPressed] = useState(false);
  const held = useRef<Held<T> | null>(null);
  const release = (): void => {
    held.current = null;
    setPressed(false);
  };
  return {
    over: free ? over : null,
    pressed: free && pressed,
    down: (event, at) => {
      const picture = free ? pictureAt(pictures, at) : null;
      if (!picture) return false;
      held.current = { picture, x: event.clientX, y: event.clientY, at };
      setOver(picture);
      setPressed(true);
      return true;
    },
    move: (event, at) => {
      const press = held.current;
      if (!press) {
        const now = free ? pictureAt(pictures, at) : null;
        if (now !== over) setOver(now);
        return false;
      }
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_PX) return true;
      release();
      setOver(null);
      onDrag(press.at, at);
      return true;
    },
    up: () => {
      const press = held.current;
      if (!press) return false;
      release();
      onShow(press.picture);
      return true;
    },
    leave: () => {
      if (!held.current) setOver(null);
    },
    cancel: () => {
      release();
      setOver(null);
    },
  };
}
