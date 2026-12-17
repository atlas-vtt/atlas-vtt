import { AssetService } from '../../../services/AssetService';
import { useAtlasSettings } from '../../../keyboard/useMapHotkeys';
import { SettingsService } from '../../../services/SettingsService';
import React, { useState, useRef, useMemo, useCallback, useEffect, startTransition } from 'react';
import type { AssetManagerProps, Tab } from './types';

import { Header } from './components/Header';
import type { HeaderMenuHandle } from './components/HeaderMenu';
import { Sidebar } from './components/Sidebar';
import { BestiaryTokensOffer } from './components/BestiaryTokensOffer';
import { useStarterOfferDismissal } from './hooks/useStarterOfferDismissal';
import { EmptyTabAction, type CreatableTab } from './components/EmptyTabAction';
import { Content } from './components/Content';
import { LocationBar } from './components/LocationBar';
import { ModalLayer } from './components/ModalLayer';
import { AssetManagerWindow, useOpenedAfterPress } from './components/AssetManagerWindow';
import { AssetManagerTours } from './components/AssetManagerTours';
import { useAssetData } from './hooks/useAssetData';
import { useSelectionHandlers, type VisibleIds } from './hooks/useSelectionHandlers';
import { useAssetCrud } from './hooks/useAssetCrud';
import { useExternalImport } from './hooks/useExternalImport';
import { useTagsAndCollections } from './hooks/useTagsAndCollections';
import { AssetTagMenuContext, type AssetTagMenuActions } from './components/assetTagMenuContext';
import { tagGroupOfTab } from './utils/assetTags';
import { useContextMenus } from './hooks/useContextMenus';
import { useStatblockLink } from './hooks/useStatblockLink';
import { useAssetManagerEffects } from './hooks/useAssetManagerEffects';
import { useAssetManagerShortcuts } from './hooks/useAssetManagerShortcuts';
import { hasOpenDialog } from './utils/openDialogs';
import { useFollowSelectedCollection } from './hooks/useFollowSelectedCollection';
import { useOverlayBodyClass } from './hooks/useOverlayBodyClass';
import { useSidebarLayout } from './hooks/useSidebarLayout';
import { useRememberedPlace } from './hooks/useRememberedPlace';
import { useLeaveHiddenFolder } from './hooks/useLeaveHiddenFolder';
import { useDisplayedContent } from './hooks/useDisplayedContent';
import { useRevealMoved } from './hooks/useRevealMoved';
import { ActiveFilterBar } from './components/search/ActiveFilterBar';
import { showDungeonGenerator } from '../dungeon-generator/openDungeonGenerator';
import { runInBackground } from '../../../utils/backgroundTask';
import { useArmariumPlace, useStoreOnTop } from './hooks/useArmariumPlace';
import { ArmariumPane } from '../../../armarium/ArmariumPane';
import type { ShareRequest } from '../../../armarium/armariumMessages';
import { pickMusicToShare } from '../../../armarium/share/openMusicShare';
import { isMusicKind } from '../../../services/itemBundle/itemBundleFormat';
import { pickItemToShare } from '../../../armarium/share/openItemShare';
import { useStoreTagFilter, useStoreTags } from '../../../armarium/storeTagFilter';
import { MapPickContext } from './mapPick';
import { useClosesOnRequest, usePluginTabs, useTabStrip } from './hooks/usePluginTabs';
import { PluginTabHost } from './components/PluginTabHost';

/** What a window opened to choose a map does instead of editing: nothing. */
const IGNORE = (): void => {};

export default function AssetManager({ isOpen: isOpenProp, onClose, initialTab, initialPluginTab, onExitComplete, pendingImport, armariumRequest = 0, armariumPage, pick }: AssetManagerProps): React.JSX.Element {
  const isOpen = useOpenedAfterPress(isOpenProp);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<Tab>(pick ? 'maps' : 'tokens');
  const [selectedCollection, setSelectedCollection] = useState(() => AssetService.defaultCollectionId());
  const [collapsedSections, setCollapsedSections] = useState<{ folders: boolean; assets: boolean }>({ folders: false, assets: false });
  const [draggedItems, setDraggedItems] = useState<{ type: 'asset' | 'folder'; ids: string[] } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const overlayRef = useOverlayBodyClass(modalRef);
  const containerRef = useRef<HTMLDivElement>(null);
  const sidebar = useSidebarLayout(containerRef, isOpen);

  const data = useAssetData(activeTab, selectedCollection, isOpen);
  useFollowSelectedCollection(data.collections, selectedCollection, setSelectedCollection);
  const settings = useAtlasSettings(SettingsService.forApp(data.app));
  // A window choosing a map is no host of the store: an install is never reviewed over it.
  const armarium = useArmariumPlace(data.app, isOpen && !pick, armariumRequest, pendingImport, armariumPage);
  const storeTagFilter = useStoreTagFilter();
  const storeTagsState = useStoreTags(storeTagFilter);

  const visibleIds = useRef<VisibleIds>({ assets: [], folders: [] });
  const sel = useSelectionHandlers(visibleIds, data.folders, activeTab, isOpen, modalRef);
  useLeaveHiddenFolder(data, sel);
  const plugins = usePluginTabs(!pick, armarium.shown);
  useClosesOnRequest(data.app, isOpen, onClose);

  // Another tab or collection renders the whole window again: as a transition, in slices between frames. Either leads
  // back from the Armarium to the library, as a tag does, in the same render: the library never shows the place it held
  // before the store.
  const changeTab = useCallback((tab: Tab): void => {
    // Choosing a map keeps to the Maps tab, whatever key or control asks for another.
    if (pick) return;
    if (tab === activeTab) {
      armarium.leave();
      plugins.choose(null);
      return;
    }
    startTransition(() => {
      armarium.leave();
      plugins.choose(null);
      setActiveTab(tab);
      sel.resetForTab();
    });
  }, [activeTab, sel.resetForTab, armarium.leave, plugins.choose, pick]);
  // A plugin's tab lies over the library and the store, and the library's selection is not its own.
  const showPluginTab = useCallback((id: string): void => {
    armarium.leave();
    sel.handleClearSelection();
    plugins.choose(id);
  }, [armarium.leave, sel.handleClearSelection, plugins.choose]);
  const strip = useTabStrip(activeTab, changeTab, plugins, showPluginTab);

  const memory = useRememberedPlace({
    isOpen, initialTab: pick ? 'maps' : initialTab, data, sel, remember: !pick,
    place: { collection: selectedCollection, tab: activeTab, pluginTab: plugins.chosen, search, collapsedSections },
    apply: (place) => {
      setActiveTab(place.tab);
      plugins.choose(initialPluginTab ?? place.pluginTab);
      setSelectedCollection(place.collection);
      setSearch(place.search);
      setCollapsedSections(place.collapsedSections);
    },
  });

  // The open folder, the selection and the tags belong to the collection they were chosen in.
  const changeCollection = (collectionId: string): void => {
    if (collectionId === selectedCollection) {
      armarium.leave();
      return;
    }
    startTransition(() => {
      armarium.leave();
      setSelectedCollection(collectionId);
      sel.resetForTab();
    });
  };

  const { creature, filterSearch, shown, showSkeleton, showTagSkeleton, isFiltering } = useDisplayedContent({
    isOpen, activeTab, selectedCollection, search, setSearch, data, sel, visibleIds,
  });
  const storeOnTop = useStoreOnTop(armarium, shown.tab === activeTab && shown.collection === selectedCollection);

  // Where a move's notice takes the GM: the cards' new place, with them selected (decision #37).
  const reveal = useRevealMoved({ selectedCollection, changeCollection, assets: data.assets, assetsLoading: data.assetsLoading, sel });

  const crud = useAssetCrud(
    data.app, data.assetService, activeTab, selectedCollection,
    sel.selectedFolderId, data.folders, data.collections,
    data.setFolders, data.reloadCollections, setSelectedCollection,
    data.loadFoldersForActiveTab, data.loadAssetsForActiveTab,
    draggedItems, setDraggedItems, setDropTarget, data.setAssets, reveal.inFolder, sel,
  );
  useExternalImport(armarium.pendingImport, isOpen, crud);
  // The Armarium's Share: the selected collection, one of the vault's own items of the kind it names, or music.
  const shareInArmarium = ({ what, listing }: ShareRequest): void => {
    if (what === 'collection') void crud.handleShareCollection();
    else if (isMusicKind(what)) pickMusicToShare(data.app, what, listing);
    else pickItemToShare(data.app, what);
  };
  // The library's selection stays behind: Escape over the store closes the window, never clears what is not shown.
  useEffect(() => {
    if (armarium.shown) sel.handleClearSelection();
  }, [armarium.shown]);

  const tags = useTagsAndCollections(
    data.app, data.assetService, selectedCollection, data.tagsByGroup,
    data.setAssets, data.reloadCollections, data.reloadGlobalTags,
  );
  const tagGroup = tagGroupOfTab(activeTab);
  const tagMenuActions = useMemo((): AssetTagMenuActions => ({
    tags: data.availableTags,
    setAssetTags: tags.setAssetTags,
    createTag: (name) => tags.handleCreateTag(tagGroup, name),
  }), [data.availableTags, tags.setAssetTags, tags.handleCreateTag, tagGroup]);

  const statblock = useStatblockLink(data.app);

  const { handleAssetContextMenu, handleAssetDelete, handleFolderContextMenu, handleContentContextMenu } =
    useContextMenus({ data, sel, crud, tags, statblock, selectedCollection, activeTab, onClose, openCollection: reveal.inCollection });
  // Choosing a map edits nothing: no menus, no moves, no deletes.
  const editing = pick ? null : { handleAssetContextMenu, handleAssetDelete, handleFolderContextMenu, handleContentContextMenu, setDraggedItems };

  useAssetManagerEffects({
    isOpen, onClose,
    modalRef, containerRef,
    strip,
    data, sel, crud, tags, statblock, setSearch,
  });
  const createMenu = useRef<HeaderMenuHandle>(null);
  useAssetManagerShortcuts(data.app, isOpen && !hasOpenDialog(crud, tags, statblock), containerRef, strip, () => createMenu.current?.open());

  const onCreate: Record<CreatableTab, () => void> = {
    tokens: () => crud.setIsTokenCreatorOpen(true),
    maps: crud.handleCreateMap,
    encounters: () => crud.setIsEncounterBuilderOpen(true),
  };
  const starterOffer = useStarterOfferDismissal(data.app, data.collections.find((option) => option.id === selectedCollection)?.uid);

  const emptyAction = pick ? null : (
    <EmptyTabAction tab={shown.tab} app={data.app} assetService={data.assetService} collection={selectedCollection} onCreate={onCreate} onShowMaps={() => changeTab('maps')} />
  );

  return (
    <MapPickContext.Provider value={pick ?? null}>
      <AssetManagerWindow isOpen={isOpen} onClose={onClose} onExitComplete={onExitComplete} overlayRef={overlayRef}>
        <div
          className={`atlas-asset-manager-container ${sidebar.isFloating ? 'atlas-sidebar-floating' : ''} ${plugins.shown ? 'atlas-am-plugin-tab-shown' : ''}`}
          ref={containerRef}
        >
          <Sidebar
            selectedTagIds={sel.selectedTagIds}
            onSelectTag={sel.handleTagSelect}
            onClearTags={() => sel.setSelectedTagIds([])}
            tags={data.availableTags}
            tagsLoading={showTagSkeleton}
            tagsFailed={data.assetsFailed}
            countedAssets={creature.matching}
            collections={data.collections}
            selectedCollection={selectedCollection}
            onSelectCollection={changeCollection}
            {...(!pick && { onManageTags: () => tags.setIsTagManagerOpen(true) })}
            {...(!pick && {
              onEditCollectionSettings: crud.setSettingsModalCollectionId,
              onExportCollection: () => { void crud.handleExportCollection(); },
              onShareCollection: () => { void crud.handleShareCollection(); },
              onImportCollection: crud.handleImportCollection,
            })}
            footer={!pick && !armarium.shown && activeTab === 'tokens' && data.assetService && data.assets.length > 0 ? <BestiaryTokensOffer app={data.app} assets={data.assetService} collection={selectedCollection} variant="sidebar" dismissed={starterOffer.dismissed} {...(starterOffer.dismiss && { onDismiss: starterOffer.dismiss })} /> : null}
            layout={sidebar}
            storeTags={armarium.shown ? { state: storeTagsState, onToggle: (id) => storeTagFilter.toggle(id), onClear: () => storeTagFilter.clear() } : undefined}
          />
          <Header
            app={data.app}
            search={search}
            onSearch={setSearch}
            query={filterSearch}
            activeTab={activeTab}
            onTabChange={changeTab}
            assetCounts={data.assetCounts}
            countsFailed={data.assetsFailed}
            onCreateTokens={() => crud.setIsTokenCreatorOpen(true)}
            onCreateMap={crud.handleCreateMap}
            onGenerateDungeon={() => {
              runInBackground(showDungeonGenerator(data.app, selectedCollection), 'Opening the dungeon generator');
              onClose();
            }}
            onCreateEncounter={() => crud.setIsEncounterBuilderOpen(true)}
            onCreateCollection={crud.handleCreateCollection}
            onCreateFolder={crud.handleCreateFolder}
            createMenu={createMenu}
            sidebarToggleLabel={sidebar.toggleLabel}
            onToggleSidebar={sidebar.toggle}
            sel={sel}
            {...(pick ? { pick } : { onShowArmarium: () => armarium.show() })}
            plugins={{ tabs: plugins.list, shown: plugins.shown?.id ?? null, onShow: showPluginTab }}
            armarium={armarium.shown ? { onBack: armarium.leave, onReload: armarium.reload, page: armarium.page, onShare: (what) => shareInArmarium({ what }) } : undefined}
          />
          <div
            className="atlas-asset-manager-body"
            onDragOver={(e) => { if (!pick && draggedItems && sel.selectedFolderId === null) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
            onDrop={(e) => { if (!pick && draggedItems && sel.selectedFolderId === null) { e.preventDefault(); crud.handleDrop(null); } }}
          >
            {/* The library and the store are layers of the body: the store's frame stays, hidden, once shown, and the
                library stays under the store while the store fades in over it, and the store over the library until it
                shows the place the store was left for. */}
            {armarium.libraryShown && !plugins.shown && (
              <div className="atlas-asset-manager-library" inert={storeOnTop}>
                <ActiveFilterBar groups={filterSearch.chips} onReset={filterSearch.reset} />
                {/* A filtered list holds the matches of every folder, so the location reads as the tab's root while it shows. */}
                <LocationBar
                  activeTab={shown.tab}
                  path={isFiltering ? [] : shown.folderPath}
                  onNavigateToFolder={sel.handleNavigateToFolder}
                  sort={sel}
                />
                <div className="atlas-asset-manager-main">
                  <AssetTagMenuContext.Provider value={tagMenuActions}>
                    <Content
                      collection={shown.collection}
                      collectionName={data.collections.find((option) => option.id === shown.collection)?.name ?? shown.collection}
                      failed={shown.failed}
                      onRetry={data.retryLoad}
                      activeTab={shown.tab}
                      assets={shown.assets}
                      folders={shown.folders}
                      selectedAssetIds={sel.selectedAssetIds}
                      selectedFolderIds={sel.selectedFolderIds}
                      selectedFolderId={shown.folderId}
                      folderDepth={shown.folderPath.length}
                      refinement={shown.refinement}
                      loading={shown.loading}
                      showSkeleton={showSkeleton}
                      assetCount={data.assetCounts?.[shown.tab] ?? null}
                      scrollKey={`${shown.collection ?? 'default'}/${shown.tab}/${shown.folderId ?? ''}?${shown.refinement}`}
                      scrollMemory={memory}
                      onAssetSelect={sel.handleAssetSelect}
                      onAssetContextMenu={editing?.handleAssetContextMenu ?? IGNORE}
                      onAssetDelete={editing?.handleAssetDelete ?? IGNORE}
                      onLinkStatblock={statblock.openStatblockLinkModal}
                      onFolderSelection={sel.handleFolderSelection}
                      onFolderContextMenu={editing?.handleFolderContextMenu ?? IGNORE}
                      onFolderDoubleClick={sel.handleFolderDoubleClick}
                      onContentContextMenu={editing?.handleContentContextMenu ?? IGNORE}
                      onClearSelection={sel.handleClearSelection}
                      onSelectAll={sel.handleSelectAll}
                      onClose={onClose}
                      collapsedSections={collapsedSections}
                      setCollapsedSections={setCollapsedSections}
                      draggedItems={draggedItems}
                      setDraggedItems={editing?.setDraggedItems ?? IGNORE}
                      dropTarget={dropTarget}
                      setDropTarget={setDropTarget}
                      onDrop={crud.handleDrop}
                      view={data.view}
                      app={data.app}
                      emptyAction={emptyAction}
                      assetService={data.assetService}
                      spawnCounts={sel.spawnCounts}
                      onSpawnCountChange={sel.handleSpawnCountChange}
                      reveal={reveal.gridReveal}
                      {...(isFiltering ? { onClearFilters: filterSearch.reset } : {})}
                    />
                  </AssetTagMenuContext.Provider>
                </div>
              </div>
            )}
            {armarium.framed && (
              <ArmariumPane key={armarium.frameKey} app={data.app} url={armarium.page} shown={storeOnTop} onShare={shareInArmarium} tagFilter={storeTagFilter} />
            )}
            {plugins.shown && <PluginTabHost key={plugins.shown.id} tab={plugins.shown} onClose={onClose} />}
          </div>
        </div>
      </AssetManagerWindow>

      {!pick && <AssetManagerTours isOpen={isOpen} settings={settings} crud={crud} tags={tags} statblock={statblock} onShowMaps={() => changeTab('maps')} />}

      {!pick && <ModalLayer
        isOpen={isOpen}
        activeTab={activeTab}
        selectedCollection={selectedCollection}
        onClose={onClose}
        data={data}
        sel={sel}
        crud={crud}
        tags={tags}
        statblock={statblock}
        windowRef={modalRef}
      />}
    </MapPickContext.Provider>
  );
}
