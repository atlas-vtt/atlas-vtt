import { useEffect, useRef, useState } from 'react';

/** Sustained scrolling faster than this moves cards past the viewport before thumbnails can decode. */
const FAST_SCROLL_PX_PER_SEC = 3000;
const FAST_SCROLL_WINDOW_MS = 100;
const FAST_SCROLL_MIN_STEP_PX = 60;

/**
 * Tracks scroll direction and whether the user is flinging past cards faster than thumbnails can finish.
 * Requires two consecutive fast scroll steps so a single instant jump starts loading at once,
 * and resumes on the first animation frame after `scrollTop` has been still for `FAST_SCROLL_WINDOW_MS`.
 */
export function useScrollMotion(scrollElement: HTMLElement | null): { fastScrolling: boolean; direction: 1 | -1 } {
  const [fastScrolling, setFastScrolling] = useState(false);
  const directionRef = useRef<1 | -1>(1);
  const fastRef = useRef(false);

  useEffect(() => {
    if (!scrollElement) return;
    // The window the list stands in, which may be a popout: another's frames stand still while it is out of sight.
    const view = scrollElement.ownerDocument.defaultView ?? window;
    let lastTop = scrollElement.scrollTop;
    let lastTime = -1;
    let fastStreak = 0;
    let frameId: number | null = null;
    let checkedTop = lastTop;

    const cancelWatch = (): void => {
      if (frameId !== null) { view.cancelAnimationFrame(frameId); frameId = null; }
    };
    const stopFast = (): void => {
      cancelWatch();
      fastStreak = 0;
      if (fastRef.current) {
        fastRef.current = false;
        setFastScrolling(false);
      }
    };
    const watchStop = (): void => {
      if (frameId !== null) return;
      checkedTop = scrollElement.scrollTop;
      const tick = (): void => {
        frameId = null;
        if (!fastRef.current) return;
        const currentTop = scrollElement.scrollTop;
        // Same-frame and high-refresh rAF ticks fire between fast scroll events; wait a full fast-scroll window of stillness before resuming.
        if (currentTop === checkedTop && performance.now() - lastTime >= FAST_SCROLL_WINDOW_MS) {
          stopFast();
          return;
        }
        checkedTop = currentTop;
        frameId = view.requestAnimationFrame(tick);
      };
      frameId = view.requestAnimationFrame(tick);
    };

    const onScroll = (): void => {
      const now = performance.now();
      const top = scrollElement.scrollTop;
      const delta = top - lastTop;
      if (delta !== 0) directionRef.current = delta > 0 ? 1 : -1;
      const distance = Math.abs(delta);
      const dt = now - lastTime;

      if (lastTime >= 0 && dt > 0 && dt <= FAST_SCROLL_WINDOW_MS) {
        const speed = (distance / dt) * 1000;
        if (speed >= FAST_SCROLL_PX_PER_SEC) {
          fastStreak += 1;
          if (fastStreak >= 2) {
            if (!fastRef.current) {
              fastRef.current = true;
              setFastScrolling(true);
            }
            watchStop();
          }
        } else {
          stopFast();
        }
      } else {
        fastStreak = distance >= FAST_SCROLL_MIN_STEP_PX ? 1 : 0;
        if (fastRef.current) watchStop();
      }

      lastTop = top;
      lastTime = now;
    };

    scrollElement.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollElement.removeEventListener('scroll', onScroll);
      stopFast();
    };
  }, [scrollElement]);

  return { fastScrolling, direction: directionRef.current };
}
