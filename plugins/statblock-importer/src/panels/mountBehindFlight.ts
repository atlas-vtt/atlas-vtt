import { startTransition } from 'react';
import type { LayerPanel } from './LayerPanel';

/**
 * Mounts `panel`'s page once the frame its book's flight sets out in is drawn, and renders it as a transition from
 * there: begun in the press's task or in any task before that frame, its first render would run first, and the cover
 * would lift off its card only after it. React's scheduler does not wait for that frame: shared by Atlas and the
 * importer, it may still be running other work as the press comes, and takes the page's render into that run.
 * Nothing mounts once `live` says the panel has gone; `failed` hears what the mount threw.
 */
export function mountBehindFlight(panel: LayerPanel, win: Window, live: () => boolean, failed: (error: unknown) => void): void {
  win.requestAnimationFrame(() => {
    win.setTimeout(() => {
      if (!live()) return;
      startTransition(() => {
        try {
          panel.mount();
        } catch (error) {
          failed(error);
        }
      });
    }, 0);
  });
}
