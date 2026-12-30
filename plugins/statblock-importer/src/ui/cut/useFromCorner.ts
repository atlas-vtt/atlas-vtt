import { useCallback, useEffect, useState } from 'react';
import type React from 'react';

/** Whether the square being drawn has a corner where the drag began, not its middle: while Alt is held. */
export interface FromCorner {
  readonly held: boolean;
  /** Alt as it is at a move of the pointer. */
  readonly follow: (event: React.PointerEvent) => void;
}

/** While a square is drawn over `layer` (`drawing`), Alt changes it at once, also where the pointer rests. */
export function useFromCorner(layer: React.RefObject<HTMLElement | null>, drawing: boolean): FromCorner {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const doc = layer.current?.ownerDocument;
    const win = doc?.defaultView;
    if (!drawing || !doc || !win) return undefined;
    const down = (event: KeyboardEvent): void => {
      if (event.key !== 'Alt') return;
      // Alt alone would open the window's menu.
      event.preventDefault();
      setHeld(true);
    };
    const up = (event: KeyboardEvent): void => {
      if (event.key === 'Alt') setHeld(false);
    };
    const away = (): void => setHeld(false);
    doc.addEventListener('keydown', down, true);
    doc.addEventListener('keyup', up, true);
    win.addEventListener('blur', away);
    return () => {
      doc.removeEventListener('keydown', down, true);
      doc.removeEventListener('keyup', up, true);
      win.removeEventListener('blur', away);
    };
  }, [layer, drawing]);
  const follow = useCallback((event: React.PointerEvent): void => setHeld(event.altKey), []);
  return { held, follow };
}
