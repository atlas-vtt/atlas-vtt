import React, { useLayoutEffect, useRef } from 'react';
import { BookOpen } from 'lucide-react';
import { t } from '../i18n';
import { LabelTooltip, TooltipProvider } from '../packages/components/primitives/tooltip';
import { showPinState } from './previewWindowControls';

export interface BookPagePreviewControlsProps {
  readonly pinned: boolean;
  readonly canOpen: boolean;
  readonly onTogglePin: () => void;
  readonly onOpen: () => void;
}

/**
 * Quiet top-right controls of a book page preview: Open in book (only while a provider can open it) and Pin/Unpin.
 * No close button: unpinning dismisses the preview unless Mod is held. Both buttons share one TooltipProvider.
 */
export function BookPagePreviewControls({ pinned, canOpen, onTogglePin, onOpen }: BookPagePreviewControlsProps): React.ReactElement {
  const pinRef = useRef<HTMLButtonElement | null>(null);
  const pinLabel = pinned ? t('preview.unpinPage') : t('preview.pinPage');

  useLayoutEffect(() => {
    if (pinRef.current) showPinState(pinRef.current, pinned, pinLabel);
  }, [pinned, pinLabel]);

  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={600}>
      <div className="atlas-page-preview__controls">
        {canOpen && (
          <LabelTooltip label={t('preview.openInBook')}>
            <button
              type="button"
              className="atlas-page-preview__btn atlas-page-preview__open-btn"
              aria-label={t('preview.openInBook')}
              onClick={onOpen}
            >
              <BookOpen aria-hidden="true" />
            </button>
          </LabelTooltip>
        )}
        <LabelTooltip label={pinLabel}>
          <button
            ref={pinRef}
            type="button"
            className="atlas-page-preview__btn atlas-page-preview__pin-btn"
            onClick={onTogglePin}
          />
        </LabelTooltip>
      </div>
    </TooltipProvider>
  );
}
