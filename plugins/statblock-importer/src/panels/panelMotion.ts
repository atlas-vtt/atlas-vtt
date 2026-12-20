import type { Variants } from 'framer-motion';
import { EASE_OUT_CONTROL_POINTS, PANEL_ENTER_FROM, PANEL_ENTER_MS, PANEL_EXIT_MS, PANEL_EXIT_TO } from '../ui/common/primitives';

const EASE_OUT = [...EASE_OUT_CONTROL_POINTS] as [number, number, number, number];
const ENTER = { duration: PANEL_ENTER_MS / 1000, ease: EASE_OUT };
const EXIT = { duration: PANEL_EXIT_MS / 1000, ease: EASE_OUT };

/**
 * A stashed panel stays mounted, so the page keeps its state; it fades out, and takes no presses meanwhile. That it takes
 * no focus or reader's attention is its frame's `inert`, which goes in the same render that shows it again: the
 * visibility an animation sets would come a frame later, and the panel shown could not take the focus at once.
 */
const STASHED = { opacity: 0, pointerEvents: 'none', transition: EXIT } as const;

/**
 * A panel rises and grows in as Atlas's dialogs do, fades into the stash a little lower and smaller, and lets presses
 * through at once as it leaves; reduced motion only fades. Full transform strings keep it on the compositor thread.
 */
export function frameVariants(reduced: boolean, flown = false, shaped = false): Variants {
  const exit = { opacity: 0, pointerEvents: 'none', transition: EXIT } as const;
  // Shown in its page's shape, the frame is its page: only the page's parts and the panel's controls take presses, and
  // where the page has none, the map does.
  const shown = { pointerEvents: shaped ? 'none' : 'auto' } as const;
  if (flown && !reduced) return flownVariants(exit, shown);
  if (reduced) return { hidden: { opacity: 0 }, visible: { ...shown, opacity: 1, transition: ENTER }, stashed: STASHED, exit };
  return {
    hidden: { opacity: 0, transform: PANEL_ENTER_FROM },
    visible: { ...shown, opacity: 1, transform: 'translateY(0px) scale(1)', transition: ENTER },
    stashed: { ...STASHED, transform: 'translateY(8px) scale(0.96)' },
    exit: { ...exit, transform: PANEL_EXIT_TO },
  };
}

/** Under a flight's cover, the frame comes in around it as the cover grows into it, and is fully there before it lands. */
const FLOWN_IN = { duration: 0.2, delay: 0.17, ease: EASE_OUT };
/** A frame going into the stash gives way to its cover at once: gone before the cover sets out (`flightFrames.ts`). */
const FLOWN_OUT = { duration: 0.06, ease: EASE_OUT };
const STILL = 'translateY(0px) scale(1)';

/**
 * A book's flight (`flight/`) moves the frame with its cover (`translate`, `rotate`, `scale`), so its own motion only
 * fades it, and keeps its `transform` still. A frame closed mid-flight fades out from where the flight has it.
 */
function flownVariants(exit: { readonly opacity: 0; readonly pointerEvents: 'none' }, shown: { readonly pointerEvents: 'none' | 'auto' }): Variants {
  return {
    hidden: { opacity: 0, transform: STILL },
    visible: { ...shown, opacity: 1, transform: STILL, transition: FLOWN_IN },
    stashed: { ...STASHED, transform: STILL, transition: FLOWN_OUT },
    exit: { ...exit, transition: EXIT },
  };
}
