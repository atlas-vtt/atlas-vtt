import React, { useSyncExternalStore } from 'react';
import { SquareArrowDownLeft } from 'lucide-react';
import { t } from '../i18n';
import { PanelButton } from './PanelButtons';

/** Whether the page holds its window now, as the window tells it. */
export interface HeldState {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => boolean;
}

/**
 * The buttons at a book's window's top right, where a panel's stand: one, bringing the book back over the Atlas view.
 * The window's own close closes the book, and the system minimises it.
 */
export function WindowButtons({ held, onBack }: { held: HeldState; onBack: () => void }): React.JSX.Element {
  const busy = useSyncExternalStore(held.subscribe, held.getSnapshot);
  return (
    <div className="asi-panel__buttons asi-book-window__buttons">
      <PanelButton label={t('panel.back')} disabled={busy} onClick={onBack}>
        <SquareArrowDownLeft />
      </PanelButton>
    </div>
  );
}
