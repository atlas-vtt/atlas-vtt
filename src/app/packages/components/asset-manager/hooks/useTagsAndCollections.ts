import type * as React from 'react';
import { useState, useCallback } from 'react';
import type { App } from 'obsidian';
import { bookIdsIn, forgetBooks, retagCollectionBooks, setTagsOfBooks } from '../../../../books/libraryBooks';
import { areBooks } from '../utils/bookActions';
import { bookProvider } from '../../../../books/bookProvider';
import type { AnyAsset, Tag } from '../types';
import type { AssetService } from '../../../../services/AssetService';
import { carryOutCollectionDelete, planCollectionDelete } from '../../../../services/assetDelete';
import { confirmAction } from '../../../../ui/confirmDialog';
import type { ManagedItem } from '../components/ManagedItemRow';
import { hasAssetTag, type TagGroup } from '../../../../services/tagGroups';
import { showAtlasToast } from '../../../../react/components/AtlasToast';
import { tagGroupOfTab, type AssetTagChange, type TagsByGroup } from '../utils/assetTags';
import { collectionDeleteConfirmation } from '../utils/deleteConfirmation';
import { t } from '../../../../i18n';

export interface TagsAndCollectionsState {
  // Tag manager modal
  isTagManagerOpen: boolean;
  setIsTagManagerOpen: (open: boolean) => void;
  // Tag CRUD within one tag group of the selected collection
  handleCreateTag: (group: TagGroup, tag: string) => Promise<Tag | null>;
  handleUpdateTag: (group: TagGroup, tagId: string, name: string) => Promise<void>;
  handleDeleteTag: (group: TagGroup, tagId: string) => Promise<void>;
  /** Replaces the tags of several assets in one save: shown at once, restored if saving fails. */
  setTagsOfAssets: (changes: AssetTagChange[]) => Promise<void>;
  /** Replaces an asset's tags, as `setTagsOfAssets` does. */
  setAssetTags: (asset: AnyAsset, tags: string[]) => Promise<void>;
  // Collection CRUD
  handleUpdateCollection: (collectionId: string, name: string) => Promise<void>;
  /** Deletes `collections` once the GM confirmed it, with what goes outside them; false when nothing was confirmed. */
  handleDeleteCollections: (collections: readonly ManagedItem[]) => Promise<boolean>;
}

export function useTagsAndCollections(
  app: App,
  assetService: AssetService | null,
  collection: string,
  tagsByGroup: TagsByGroup,
  setAssets: React.Dispatch<React.SetStateAction<AnyAsset[]>>,
  reloadCollections: () => Promise<void>,
  reloadGlobalTags: () => Promise<void>
): TagsAndCollectionsState {
  const [isTagManagerOpen, setIsTagManagerOpen] = useState(false);

  /** Rewrites the tags of the loaded assets that belong to `group`. */
  const retagAssets = useCallback((group: TagGroup, retag: (tags: string[]) => string[]): void => {
    setAssets(prev => prev.map(asset =>
      tagGroupOfTab(asset.type) === group ? { ...asset, tags: retag(asset.tags ?? []) } : asset));
  }, [setAssets]);

  const handleCreateTag = useCallback(async (group: TagGroup, tag: string): Promise<Tag | null> => {
    if (!assetService) return null;
    try {
      const { id, name } = await assetService.createTag(collection, group, tag);
      await reloadGlobalTags();
      return { id, name };
    } catch (error) {
      console.error('[AssetManager] Failed to create tag:', error);
      showAtlasToast(t('am.tag.createFailed'));
      return null;
    }
  }, [assetService, collection, reloadGlobalTags]);

  const handleUpdateTag = useCallback(async (group: TagGroup, tagId: string, name: string): Promise<void> => {
    if (!assetService) return;
    const previous = tagsByGroup[group].find(t => t.id === tagId);
    try {
      const renamed = await assetService.renameTag(collection, group, tagId, name);
      const rename = (tags: readonly string[]): string[] => tags.map(value =>
        value === tagId ? renamed.id : value === previous?.name ? renamed.name : value);
      retagAssets(group, rename);
      if (group === 'books') await retagCollectionBooks(app, collection, rename);
      await reloadGlobalTags();
    } catch (error) {
      console.error('[AssetManager] Failed to rename tag:', error);
      showAtlasToast(t('am.tag.renameFailed'));
    }
  }, [app, assetService, collection, tagsByGroup, retagAssets, reloadGlobalTags]);

  const handleDeleteTag = useCallback(async (group: TagGroup, tagId: string): Promise<void> => {
    if (!assetService) return;
    const tag = tagsByGroup[group].find(t => t.id === tagId) ?? { id: tagId, name: tagId };
    try {
      await assetService.deleteTag(collection, group, tagId);
      const untag = (tags: readonly string[]): string[] => tags.filter(value => !hasAssetTag([value], tag));
      retagAssets(group, untag);
      if (group === 'books') await retagCollectionBooks(app, collection, untag);
      await reloadGlobalTags();
    } catch (error) {
      console.error('[AssetManager] Failed to delete tag:', error);
      showAtlasToast(t('am.tag.deleteFailed'));
    }
  }, [app, assetService, collection, tagsByGroup, retagAssets, reloadGlobalTags]);

  const setTagsOfAssets = useCallback(async (changes: AssetTagChange[]): Promise<void> => {
    if (!assetService || changes.length === 0) return;
    if (areBooks(changes.map((change) => change.asset))) {
      await setTagsOfBooks(app, changes.map(({ asset, tags }) => ({ id: asset.id, tags }))).catch((error: unknown) => {
        console.error('[AssetManager] Failed to update book tags:', error);
        showAtlasToast(t('am.tag.saveFailed'));
      });
      return;
    }
    const changeOf = new Map(changes.map((change) => [change.asset.id, change]));
    setAssets(prev => prev.map(a => {
      const change = changeOf.get(a.id);
      return change ? { ...a, tags: change.tags } : a;
    }));
    try {
      await assetService.updateTagsOfAssets(changes.map(({ asset, tags }) => ({ id: asset.id, tags })));
    } catch (error) {
      console.error('[AssetManager] Failed to update asset tags:', error);
      // Restore the previous tags unless a later edit replaced these meanwhile.
      setAssets(prev => prev.map(a => {
        const change = changeOf.get(a.id);
        return change && a.tags === change.tags ? { ...a, tags: change.asset.tags ?? [] } : a;
      }));
      showAtlasToast(t('am.tag.saveFailed'));
    }
  }, [app, assetService, setAssets]);

  const setAssetTags = useCallback(
    (asset: AnyAsset, tags: string[]): Promise<void> => setTagsOfAssets([{ asset, tags }]),
    [setTagsOfAssets],
  );

  const handleUpdateCollection = useCallback(async (collectionId: string, name: string): Promise<void> => {
    if (!assetService) return;
    try {
      await assetService.renameCollection(collectionId, name);
      await reloadCollections();
    } catch (error) {
      console.error('[AssetManager] Failed to rename collection:', error);
      showAtlasToast(error instanceof Error ? error.message : t('am.collection.renameFailed'));
    }
  }, [assetService, reloadCollections]);

  const handleDeleteCollections = useCallback(async (collections: readonly ManagedItem[]): Promise<boolean> => {
    if (!assetService) return false;
    const defaultId = assetService.getDefaultCollectionId();
    if (collections.some((collection) => collection.id === defaultId)) showAtlasToast(t('am.collection.defaultUndeletable'));
    const deletable = collections.filter((collection) => collection.id !== defaultId);
    if (deletable.length === 0) return false;
    const ids = deletable.map((collection) => collection.id);
    try {
      const plan = await planCollectionDelete(app, assetService, ids);
      if (!(await confirmAction(collectionDeleteConfirmation(deletable, plan)))) return false;
      // Without a provider books are left unread: when one comes, these are placed in the default collection.
      const books = bookProvider.get() ? await bookIdsIn(app, ids) : [];
      await carryOutCollectionDelete(app, assetService, ids, plan).finally(reloadCollections);
      if (books.length > 0) await forgetBooks(app, books).catch((error: unknown) => console.error('[AssetManager] Failed to forget the books of deleted collections:', error));
    } catch (error) {
      console.error('[AssetManager] Failed to delete collection:', error);
      showAtlasToast(t('am.collection.deleteFailed', { count: deletable.length }));
    }
    return true;
  }, [app, assetService, reloadCollections]);

  return {
    isTagManagerOpen, setIsTagManagerOpen,
    handleCreateTag, handleUpdateTag, handleDeleteTag, setTagsOfAssets, setAssetTags,
    handleUpdateCollection, handleDeleteCollections,
  };
}
