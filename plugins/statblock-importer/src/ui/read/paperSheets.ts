import type { Box } from './leafPlan';

/**
 * Plain paper over the pages of a book just opened whose renders are still on their way, in the paper's tone: a book's
 * first open shows paper where its pages will be, not the theme's ground, and each page comes in as its sheet fades
 * once it is drawn. They lie in the leaf's layer, under a leaf turning there.
 */

/** A sheet's fade as its page comes in. */
const FADE_MS = 180;
/** A page drawn when its canvas holds its render (`BitmapCanvas`). */
const DRAWN = 'canvas[data-drawn]';

export interface PaperSheet {
  /** Where the page stands in the layer. */
  readonly box: Box;
  /** The slot the page is drawn in, and its side of the spine. */
  readonly slot: Element;
  readonly side: 'left' | 'right';
}

/** Lays `sheets` of `tone` into `layer`; what it returns takes away those still there, at once. */
export function paperOver(layer: HTMLElement, sheets: readonly PaperSheet[], tone: string): () => void {
  const stops: (() => void)[] = [];
  for (const { box, slot, side } of sheets) {
    if (slot.querySelector(DRAWN)) continue;
    const sheet = layer.createDiv({ cls: 'asi-page-turn__sheet' });
    sheet.dataset.side = side;
    Object.assign(sheet.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, backgroundColor: tone });
    layer.prepend(sheet);
    // A page drawn while a leaf still hides its sheet comes in once the leaf has gone, not while nothing shows it.
    const hidden = (): boolean => layer.dataset.hides === side || layer.dataset.settling !== undefined;
    const Watch = layer.ownerDocument.defaultView?.MutationObserver;
    const watch = Watch && new Watch(() => {
      if (!slot.querySelector(DRAWN) || hidden()) return;
      watch?.disconnect();
      const fading = sheet.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' });
      fading.finished.then(() => sheet.remove(), () => undefined);
    });
    watch?.observe(slot, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-drawn'] });
    watch?.observe(layer, { attributes: true, attributeFilter: ['data-hides', 'data-settling'] });
    stops.push(() => {
      watch?.disconnect();
      sheet.remove();
    });
  }
  return () => {
    for (const stop of stops.splice(0)) stop();
  };
}
