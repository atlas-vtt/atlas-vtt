import React from 'react';
import { cn } from '../../../../../utils/cn';
import { LabelTooltip } from '../../primitives/tooltip';
import { CollectionSelect } from './CollectionSelect';
import { CreatorSources } from './CreatorSources';
import { SelectedCrop } from './SelectedCrop';
import { StatblockRoleSelect } from './StatblockRoleSelect';
import { TagPicker } from './TagPicker';
import type { StatblockRow } from './useStatblockRow';
import type { CollectionMetadata } from '../../../../services/AssetService';
import type { CreatorFormats } from './creatorFormats';
import type { CreatorMode, CreatorSource, TokenPreview } from './types';
import type { TokenPreviewsApi } from './useTokenPreviews';
import { t } from '../../../../i18n';

interface TokenCreatorRailProps {
  mode: CreatorMode;
  source: CreatorSource;
  onSourceChange: (source: CreatorSource) => void;
  sourceDisabled: boolean;
  /** The library's tokens are edited, one alone or several; null while creating. */
  editing: 'one' | 'several' | null;
  /** The cards are a plugin's: no others are added to them. */
  handed: boolean;
  /** It is clear which edited token a new picture would be for. */
  replaceable: boolean;
  previews: TokenPreviewsApi;
  /** The previews its lower half changes: the selected ones, none while they are out of view or not known yet. */
  chosen: readonly TokenPreview[];
  onFiles: (files: File[]) => void;
  formats: CreatorFormats;
  collection: string;
  collections: CollectionMetadata[];
  onCollectionChange: (collection: string) => void;
  availableTags: string[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  onCreateTag: (tag: string) => Promise<string>;
  tagsDisabled: boolean;
  /** The Statblocks row; offered only while creating tokens with the statblock editor on. */
  statblocks?: StatblockRow | undefined;
}

/**
 * Left column of the creator, in groups named by what they change: the images to add, what holds for all of them, and
 * what the selected ones get. Every group stands there from the start, greyed out where it does not apply, so nothing
 * in the column comes and goes.
 */
export function TokenCreatorRail(props: TokenCreatorRailProps): React.JSX.Element {
  const { mode, editing, previews, chosen } = props;
  const off = chosen.length === 0;
  const one = editing === 'one';
  const sources = (
    <CreatorSources
      mode={mode}
      isEditing={editing !== null}
      off={editing !== null && !off && !props.replaceable ? t('creator.token.selectOne') : undefined}
      source={props.source}
      onSourceChange={props.onSourceChange}
      disabled={props.sourceDisabled || (editing === 'several' && off)}
      formats={props.formats}
      onFiles={props.onFiles}
    />
  );
  return (
    // A plain group, not a landmark: the window behind already has the page's one sidebar (axe landmark-unique).
    <div className={cn('atlas-token-creator__rail', one && 'atlas-token-creator__rail--edit')} inert={props.sourceDisabled}>
      {editing !== 'several' && !props.handed && (
        <section className="atlas-token-creator__group">
          {!one && <div className="atlas-token-creator__group-title">{t('creator.addImages')}</div>}
          {sources}
        </section>
      )}

      <section className="atlas-token-creator__group">
        {!one && <div className="atlas-token-creator__group-title">{t(`creator.${mode}.groupAll`)}</div>}
        <div className="atlas-token-creator__field">
          <div className="atlas-token-creator__label">{t('creator.collection')}</div>
          <CollectionSelect value={props.collection} options={props.collections} onChange={props.onCollectionChange} />
        </div>
        {props.statblocks?.offered && <StatblockRoleSelect row={props.statblocks} />}
      </section>

      <LabelTooltip label={t(`creator.${mode}.selectFirst`)} describe suppressed={!off} side="right">
        <section className={cn('atlas-token-creator__group', off && 'atlas-token-creator__group--off')} aria-disabled={off || undefined}>
          {!one && <div className="atlas-token-creator__group-title">{t(`creator.${mode}.groupSelected`)}</div>}
          {editing === 'several' && sources}
          {mode === 'token' && <SelectedCrop chosen={chosen} previews={previews} />}
          <TagPicker available={props.availableTags} selected={off ? [] : props.selectedTags} onToggle={props.onToggleTag} onCreate={props.onCreateTag} disabled={off || props.tagsDisabled} />
        </section>
      </LabelTooltip>
    </div>
  );
}
