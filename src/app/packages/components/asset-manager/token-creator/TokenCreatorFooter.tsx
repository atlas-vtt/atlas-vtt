import React from 'react';
import { Loader2, Save } from 'lucide-react';
import { Platform } from 'obsidian';
import { Button } from '../../primitives/button';
import { ProgressStatus } from '../../primitives/ProgressStatus';
import { useProgressOf, type FrameProgress } from '../../primitives/frameProgress';
import { Skeleton } from '../../primitives/Skeleton';
import type { ProgressCount, ProgressTask } from '../../primitives/useLingeringTask';
import type { CreatorMode } from './types';
import { t } from '../../../../i18n';

interface TokenCreatorFooterProps {
  mode: CreatorMode;
  isEditing: boolean;
  count: number;
  /** How many of the previews are still to be saved is not known yet. */
  settling: boolean;
  saveError: string;
  /** The last save stored fewer previews than it was given. */
  saveFailed: boolean;
  /** Conversion of the images added last, while it runs. */
  optimization: ProgressCount | null;
  saving: boolean;
  /** How far saving is, once it has reported. */
  progress: FrameProgress;
  canSubmit: boolean;
  /** The secondary action drops the images held here (a draft that closing would keep), so it reads Discard. */
  discards: boolean;
  onCancel: () => void;
  onSubmit: () => void;
}

function savingLabel(mode: CreatorMode, isEditing: boolean, count: number): string {
  if (isEditing) return mode === 'map' ? t('creator.saving.updateMap') : t(count > 1 ? 'creator.saving.updateTokens' : 'creator.saving.updateToken');
  return mode === 'map' ? t('creator.saving.addMaps') : t('creator.saving.createTokens');
}

/** Status, progress and actions of the token creator. */
export function TokenCreatorFooter({ mode, isEditing, count, settling, saveError, saveFailed, optimization, saving, progress, canSubmit, discards, onCancel, onSubmit }: TokenCreatorFooterProps): React.JSX.Element {
  const steps = useProgressOf(progress);
  const task: ProgressTask | null = saving
    ? { label: savingLabel(mode, isEditing, count), ...(steps ?? { done: 0, total: count }) }
    : optimization ? { label: t('creator.optimizingImages'), ...optimization } : null;
  return (
    <footer className="atlas-token-creator__footer">
      <span className="atlas-token-creator__status">
        <ProgressStatus task={task} failed={saveFailed || Boolean(saveError)}>
          {saveError || (settling ? <Skeleton shape="text" width="8em" live /> : count === 0 ? t(`creator.${mode}.noneToCreate`) : t(`creator.${mode}.ready`, { count }))}
        </ProgressStatus>
      </span>
      <div className="atlas-token-creator__actions">
        <Button variant="outline" size="sm" onClick={() => { if (!saving) onCancel(); }}>{t(discards ? 'creator.discard' : 'common.cancel')}</Button>
        <Button variant="default" size="sm" onClick={onSubmit} disabled={!canSubmit}>
          {saving ? <Loader2 className="atlas-spin" /> : <Save />}
          <span>{saving ? t(isEditing ? 'creator.updating' : 'creator.creating') : t(isEditing ? 'creator.update' : 'creator.create')}</span>
          {!saving && <kbd className="atlas-token-creator__kbd"><span>{Platform.isMacOS ? '⌘' : 'Ctrl'}</span><span>↵</span></kbd>}
        </Button>
      </div>
    </footer>
  );
}
