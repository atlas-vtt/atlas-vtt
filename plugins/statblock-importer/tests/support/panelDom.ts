/**
 * What the book panels read of a window that jsdom does not have: media queries (none match), and pointer events,
 * whose id and position a drag reads.
 */
import './obsidianDom';

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    value: (query: string): Pick<MediaQueryList, 'matches' | 'media' | 'addEventListener' | 'removeEventListener' | 'addListener' | 'removeListener'> => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    }),
  });
}

if (typeof window !== 'undefined' && typeof window.PointerEvent !== 'function') {
  Object.defineProperty(window, 'PointerEvent', {
    value: class extends MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
        this.pointerType = init.pointerType ?? 'mouse';
      }
    },
  });
}

export {};
