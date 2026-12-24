import React, { useLayoutEffect, useRef } from 'react';
import { BookOpen, Minus } from 'lucide-react';
import { t } from '../i18n';
import { LabelTooltip, TooltipProvider } from '../packages/components/primitives/tooltip';
import { showPinState } from './previewWindowControls';

export interface BookPagePreviewControlsProps {
  readonly pinned: boolean;
  readonly canOpen: boolean;
  readonly canStash: boolean;
  readonly onTogglePin: () => void;
  readonly onOpen: () => void;
  readonly onStash: () => void;
}

/**
 * Quiet top-right controls of a book page preview: Open in book (only while a provider can open it), Stash (once
 * pinned and while a provider offers a book stash), and Pin/Unpin. No close button: unpinning dismisses the preview
 * unless Mod is held. All buttons share one TooltipProvider.
 */
export function BookPagePreviewControls({ pinned, canOpen, canStash, onTogglePin, onOpen, onStash }: BookPagePreviewControlsProps): React.ReactElement {
  const pinRef = useRef<HTMLButtonElement | null>(null);
  const pinLabel = pinned ? t('preview.unpinPage') : t('preview.pinPage');
  const stashLabel = t('preview.stashKey', { key: 'M' });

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
        {pinned && canStash && (
          <LabelTooltip label={stashLabel}>
            <button
              type="button"
              className="atlas-page-preview__btn atlas-page-preview__stash-btn"
              aria-label={stashLabel}
              onClick={onStash}
            >
              <Minus aria-hidden="true" />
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
