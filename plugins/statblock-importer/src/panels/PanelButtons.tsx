import React from 'react';
import { ExternalLink, Maximize2, Minimize2, Minus } from 'lucide-react';
import { t } from '../i18n';
import { Button, CloseButton, LabelTooltip } from '../ui/common/primitives';
import { keyCapOf } from '../ui/read/bookKeys';
import { barMark } from './zenBars';
import type { PanelMode, PlaceEvent } from './panelPlace';

/** The group of a panel's own buttons, which are its page's too: the page's keys reach them. */
export const PANEL_CONTROLS = '.asi-panel__buttons';

interface PanelButtonsProps {
  readonly mode: PanelMode;
  /** The panel's page holds it: none of them takes a press or a key. */
  readonly disabled: boolean;
  readonly onPlace: (event: PlaceEvent) => void;
  /** Moves the book into a window of its own; absent where it cannot have one. */
  readonly onWindow?: () => void;
}

/** One of the group's buttons besides close: the same control, its tooltip naming what a click does. */
export function PanelButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }): React.JSX.Element {
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-panel__button" aria-label={label} disabled={disabled} onClick={onClick}>
        {children}
      </Button>
    </LabelTooltip>
  );
}

/** The buttons at a panel's top right: into a window of its own, into the stash, between floating and full, and close. */
export function PanelButtons({ mode, disabled, onPlace, onWindow }: PanelButtonsProps): React.JSX.Element {
  const fullLabel = mode === 'full' ? t('panel.float') : t('panel.full');
  return (
    <div className="asi-panel__buttons" {...barMark('header')}>
      {onWindow && (
        <PanelButton label={t('panel.window')} disabled={disabled} onClick={onWindow}>
          <ExternalLink />
        </PanelButton>
      )}
      <PanelButton label={t('panel.stashKey', { key: keyCapOf('stash') })} disabled={disabled} onClick={() => onPlace('stash')}>
        <Minus />
      </PanelButton>
      <PanelButton label={fullLabel} disabled={disabled} onClick={() => onPlace('toggleMode')}>
        {mode === 'full' ? <Minimize2 /> : <Maximize2 />}
      </PanelButton>
      <CloseButton className="asi-panel__close" aria-label={t('panel.closeKey', { key: keyCapOf('close') })} disabled={disabled} onClick={() => onPlace('close')} />
    </div>
  );
}
