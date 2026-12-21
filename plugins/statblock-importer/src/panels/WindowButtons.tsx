import React, { useRef, useSyncExternalStore } from 'react';
import { SquareArrowDownLeft } from 'lucide-react';
import { t } from '../i18n';
import { PanelButton } from './PanelButtons';
import { useWindowControlsRoom } from './useWindowControlsRoom';

/** Whether the page holds its window now, as the window tells it. */
export interface HeldState {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => boolean;
}

/**
 * The buttons at a book's window's top right, where a panel's stand: one, bringing the book back over the Atlas view.
 * Shifts left clear of frameless window controls (Windows/Linux, including hover-only controls with Atlas Sidebar)
 * via `useWindowControlsRoom`, moving the Cheat Sheet button beside it via `--atlas-overlay-close-room`.
 */
export function WindowButtons({ frame = null, held, onBack }: { frame?: HTMLElement | null; held: HeldState; onBack: () => void }): React.JSX.Element {
  const busy = useSyncExternalStore(held.subscribe, held.getSnapshot);
  const frameRef = useRef<HTMLElement | null>(frame);
  frameRef.current = frame;
  useWindowControlsRoom(frameRef, 'window');
  return (
    <div className="asi-panel__buttons asi-book-window__buttons">
      <PanelButton label={t('panel.back')} disabled={busy} onClick={onBack}>
        <SquareArrowDownLeft />
      </PanelButton>
    </div>
  );
}
