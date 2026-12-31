import React, { useRef } from 'react';
import { ChevronRight, FolderOpen, ImageUp, ScrollText, Upload } from 'lucide-react';
import { cn } from '../../../../../utils/cn';
import { LabelTooltip } from '../../primitives/tooltip';
import { fileInputAccept } from '../../../../platform/fileInputAccept';
import type { CreatorFormats } from './creatorFormats';
import type { CreatorMode, CreatorSource } from './types';
import { t } from '../../../../i18n';

interface CreatorSourcesProps {
  mode: CreatorMode;
  /** Offers one picture in place of an edited token's, not images to add. */
  isEditing: boolean;
  /** Why no picture can be added now, where one cannot. */
  off?: string | undefined;
  source: CreatorSource;
  onSourceChange: (source: CreatorSource) => void;
  disabled: boolean;
  formats: CreatorFormats;
  onFiles: (files: File[]) => void;
}

/** Where the images come from, a row each: the file picker, or a list that opens in place of the previews. */
export function CreatorSources({ mode, isEditing, off, source, onSourceChange, disabled, formats, onFiles }: CreatorSourcesProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    if (e.target.files?.length) onFiles(Array.from(e.target.files));
    e.target.value = '';
  };

  const list = (of: 'statblocks' | 'vault', Icon: React.ComponentType, label: string): React.JSX.Element => (
    <button type="button" className={cn('atlas-token-creator__source', source === of && 'atlas-open')} aria-pressed={source === of} disabled={disabled} onClick={() => onSourceChange(of)}>
      <Icon />
      <span>{label}</span>
      <ChevronRight className="atlas-token-creator__source-opens" />
    </button>
  );

  return (
    <div className="atlas-token-creator__sources">
      <LabelTooltip label={off ?? formats.label} describe>
        <button type="button" className={cn('atlas-token-creator__source', off && 'atlas-off')} disabled={disabled} aria-disabled={off ? true : undefined} onClick={() => { if (off) return; if (!isEditing) onSourceChange('images'); inputRef.current?.click(); }}>
          {isEditing ? <ImageUp /> : <Upload />}
          <span>{isEditing ? t('creator.replaceImage') : t('creator.fromComputer')}</span>
        </button>
      </LabelTooltip>
      {!isEditing && mode === 'token' && list('statblocks', ScrollText, t('creator.statblockNotes'))}
      {!isEditing && list('vault', FolderOpen, t('vaultImages.list'))}
      <input ref={inputRef} type="file" hidden accept={fileInputAccept(formats.accept)} multiple={!isEditing} onChange={handleChange} />
    </div>
  );
}
