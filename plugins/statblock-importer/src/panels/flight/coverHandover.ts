import { shareOf, type Active } from './activeFlight';
import { CLOSED, handCover, onTwoPages, SHUT } from './coverOpen';
import { SHOW_SHARE } from './flightFrames';
import { boxOf, poseAt } from './flightPath';

/**
 * The share of an open's flight at which two pages take its cover and turn it open: the cover is still settling then,
 * a few pixels off its page, so the turn begins as it comes down and the open takes hardly longer than a landing.
 */
export const HAND_OVER = 0.7;

/**
 * While `active` brings the cover `picture` down onto the pages in `frame`, the book comes in closed: no page of a
 * spread of two shows. At `HAND_OVER` of the flight, and else as it lands, the cover is handed to two pages to turn
 * open, and `handed` follows. Where none take it (one page, a first or last page alone, a reader not laid out by
 * then) the flight lands as it does on one page, its pages showing as the cover gives way.
 */
export function openOnPages(active: Active, frame: HTMLElement, picture: HTMLImageElement, handed: () => void): void {
  frame.dataset[SHUT] = '';
  // Timed by an animation, so the hand-over keeps to the flight's own clock wherever that is.
  const timer = active.view.element.animate(null, { duration: active.duration * HAND_OVER });
  active.stops.push(() => {
    delete frame.dataset[SHUT];
    timer.cancel();
  });
  active.handOver = (): boolean => {
    const at = shareOf(active);
    if (!handCover(frame, { picture, from: boxOf(poseAt(active.flight, at)), settleMs: active.duration * (1 - at) })) return false;
    handed();
    return true;
  };
  timer.finished.then(() => active.handOver?.(), () => undefined);
}

/**
 * While `active` takes a book's cover off the pages in `frame` into the stash, no page shows beside it, however its
 * panel fades meanwhile: the cover of two pages is there at once on the right one and the book is closed, none of
 * its pages showing; one page lies under the cover as it shows and is gone as the cover sets out.
 */
export function closeOnPages(active: Active, frame: HTMLElement): void {
  active.stops.push(() => {
    delete frame.dataset[CLOSED];
  });
  if (onTwoPages(frame)) {
    frame.dataset[CLOSED] = '';
    active.view.showAtOnce();
    return;
  }
  const timer = active.view.element.animate(null, { duration: active.duration * SHOW_SHARE });
  active.stops.push(() => timer.cancel());
  timer.finished.then(() => {
    frame.dataset[CLOSED] = '';
  }, () => undefined);
}
