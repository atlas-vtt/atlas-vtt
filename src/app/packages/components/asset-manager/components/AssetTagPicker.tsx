import React, { useRef } from 'react';
import { hasAssetTag } from '../../../../services/tagGroups';
import type { AnyAsset } from '../types';
import { toggleAssetTag } from '../utils/assetTags';
import { useAssetTagMenuActions } from './assetTagMenuContext';
import { TagOptionList } from './TagOptionList';
import { t } from '../../../../i18n';

/** The tags of a card's tag menu: toggles them on the asset and creates new ones. */
export function AssetTagPicker({ asset }: { asset: AnyAsset }): React.ReactElement {
  const { tags, setAssetTags, createTag } = useAssetTagMenuActions();
  // Creating waits for the service; the tags assigned meanwhile must not be lost.
  const latestAsset = useRef(asset);
  latestAsset.current = asset;

  const create = async (name: string): Promise<boolean> => {
    const tag = await createTag(name);
    if (!tag) return false;
    const current = latestAsset.current;
    if (!hasAssetTag(current.tags, tag)) await setAssetTags(current, [...(current.tags ?? []), tag.name]);
    return true;
  };

  return (
    <TagOptionList
      tags={tags}
      isChosen={(tag) => hasAssetTag(asset.tags, tag)}
      onToggle={(tag) => { void setAssetTags(asset, toggleAssetTag(asset.tags, tag)); }}
      onCreate={create}
      listLabel={t('assetGrid.tagsOf', { name: asset.name })}
    />
  );
}
