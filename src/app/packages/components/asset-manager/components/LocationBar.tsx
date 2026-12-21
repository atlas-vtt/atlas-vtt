import React from 'react';
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';
import { Button } from '../../primitives/button';
import { LabelTooltip } from '../../primitives/tooltip';
import type { SelectionState } from '../hooks/useSelectionHandlers';
import { Breadcrumb, type BreadcrumbProps } from './Breadcrumb';
import { SortControls, type SortControlsProps } from './SortControls';
import { t } from '../../../../i18n';

export interface LocationBarProps extends BreadcrumbProps {
  /** How the assets are sorted, and the folders opened, which Back and Forward step through. */
  sel: SortControlsProps & Pick<SelectionState, 'navigationHistory' | 'handleNavigateBack' | 'handleNavigateForward'>;
}

interface StepButtonProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
}

/** A step back or forward, named by its tooltip. */
export function StepButton({ label, icon: Icon, onClick, disabled }: StepButtonProps): React.JSX.Element {
  return (
    <LabelTooltip label={label}>
      <Button variant="ghost" size="icon" className="atlas-am-icon-btn" onClick={onClick} disabled={disabled}>
        <Icon />
      </Button>
    </LabelTooltip>
  );
}

/**
 * The row above the content: Back and Forward through the folders opened, beside the path they step through, where
 * the open folder lies, and how its assets are sorted. Back and Forward always stand, so the path never moves.
 */
export function LocationBar({ sel, ...breadcrumb }: LocationBarProps): React.JSX.Element {
  return (
    <div className="atlas-asset-manager-location">
      <StepButton label={t('common.back')} icon={ChevronLeft} onClick={sel.handleNavigateBack} disabled={!sel.navigationHistory.canGoBack()} />
      <StepButton label={t('am.header.forward')} icon={ChevronRight} onClick={sel.handleNavigateForward} disabled={!sel.navigationHistory.canGoForward()} />
      <Breadcrumb {...breadcrumb} />
      <SortControls {...sel} />
    </div>
  );
}
