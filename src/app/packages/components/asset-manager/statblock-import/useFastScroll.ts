import { useEffect, useState } from 'react';

/** Speed (px/ms, i.e. 3000 px/s) above which new portrait loads wait for the fling to slow or stop. */
const FAST_SCROLL_PX_PER_MS = 3;
/** Consecutive fast scroll events before pausing, so a single scrollbar jump never delays portraits. */
const FAST_SCROLL_EVENTS = 2;
/** Idle window after the last fast scroll event before resuming portrait loads. */
const FAST_SCROLL_SETTLE_MS = 35;

/** True while `scrollElement` is being flung fast across many rows, so skipped rows do not read images from disk. */
export function useFastScroll(scrollElement: HTMLElement | null): boolean {
  const [fast, setFast] = useState(false);

  useEffect(() => {
    if (!scrollElement) return;
    let lastTop = scrollElement.scrollTop;
    let lastTime = performance.now();
    let fastStreak = 0;
    let settleTimer: number | null = null;

    const clearSettle = (): void => {
      if (settleTimer === null) return;
      window.clearTimeout(settleTimer);
      settleTimer = null;
    };
    const onScroll = (): void => {
      const now = performance.now();
      const top = scrollElement.scrollTop;
      const dt = now - lastTime;
      const delta = Math.abs(top - lastTop);
      lastTop = top;
      lastTime = now;
      if (dt > 0 && dt < 120 && delta / dt >= FAST_SCROLL_PX_PER_MS) {
        fastStreak += 1;
        if (fastStreak >= FAST_SCROLL_EVENTS) {
          setFast(true);
          clearSettle();
          settleTimer = window.setTimeout(() => {
            settleTimer = null;
            fastStreak = 0;
            setFast(false);
          }, FAST_SCROLL_SETTLE_MS);
        }
      } else {
        fastStreak = 0;
        clearSettle();
        setFast(false);
      }
    };

    scrollElement.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollElement.removeEventListener('scroll', onScroll);
      clearSettle();
      setFast(false);
    };
  }, [scrollElement]);

  return scrollElement !== null && fast;
}
