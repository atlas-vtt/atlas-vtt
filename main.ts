import './src/app/plugin/host/initializeHost';
import { normalizePath, Plugin, type Component } from 'obsidian';
// Tailwind first, so the custom SCSS can override it.
import './styles/index.css';
import './styles/main.scss';
import { AtlasView, ATLAS_VIEW_TYPE } from './src/app/atlas-view';
import { LocalPlayerView, LOCAL_PLAYER_VIEW_TYPE } from './src/app/local-player-view';
import { DashboardView, DASHBOARD_VIEW_TYPE } from './src/app/dashboard-view';
import { DungeonGeneratorView, DUNGEON_GENERATOR_VIEW_TYPE } from './src/app/dungeon-generator-view';
import { SoundView, SOUND_VIEW_TYPE } from './src/app/sound-view';
import { initializeAtlasStorage } from './src/app/atlasStorageInit';
import { recoverCutWrites } from './src/app/plugin/cutWrites';
import { t } from './src/app/i18n';
import { CreatureIndex } from './src/app/creatures/CreatureIndex';
import { TemplateLibrary } from './src/app/statblocks/library/TemplateLibrary';
import { registerStatblockFence } from './src/app/statblocks/render/statblockFence';
import { registerStatblockLinkPreview } from './src/app/statblocks/render/statblockLinkPreview';
import { registerNoteStatblockPanels } from './src/app/statblocks/editor/note-panel/noteStatblockPanels';
import { TemplateEditorView } from './src/app/statblocks/editor/TemplateEditorView';
import { TEMPLATE_EDITOR_VIEW_TYPE } from './src/app/statblocks/editor/templateEditorState';
import { openTemplateEditor } from './src/app/statblocks/editor/openTemplateEditor';
import { TEMPLATE_EXTENSION } from './src/app/statblocks/library/templateFiles';
import { appPaneServices } from './src/app/statblocks/editor/paneServices';
import { registerNoteWriterFlush } from './src/app/plugin/noteWriterFlush';
import { registerWidgetTimerQuit } from './src/app/plugin/widgetTimerQuit';
import { followTemplateBodies } from './src/app/statblocks/library/templateBodyNotes';
import { registerHostedDialogRelease } from './src/app/statblocks/editor/hostedDialog';
import { editInStatblockPane } from './src/app/statblocks/editor/create/entryPoints';
import { registerStatblockFileMenu } from './src/app/statblocks/editor/create/statblockCommands';
import { registerStatblockInitiativeMenu } from './src/app/initiative/statblockCombatant';
import { clearVaultImageThumbnails } from './src/app/packages/components/asset-manager/vault-images/vaultImageThumbnails';
import { disposeImageProcessing } from './src/app/imageProcessing/imageProcessing';
import { disposeRingPanel } from './src/app/ringPanel/vellum/disposeVellum';
import { disposeSpectralEngine } from './src/app/pixi/spectralEngine/spectralEngineService';
import { releaseAssetWorkers } from './src/app/pixi/utils/assetLifecycle';
import { registerLootQueryView } from './src/app/loot/lootQueryView';
import { registerBaseGiveButtons } from './src/app/loot/baseGiveButtons';
import { GlobalAssetManagerService } from './src/app/services/GlobalAssetManagerService';
import { releaseOverlayBodyClass } from './src/app/packages/components/asset-manager/hooks/useOverlayBodyClass';
import { ImageDisplayService } from './src/app/services/ImageDisplayService';
import { PlayerLootDisplay } from './src/app/services/PlayerLootDisplay';
import { LootHistoryStore } from './src/app/loot/LootHistoryStore';
import { CollectionItemPool } from './src/app/loot/CollectionItemPool';
import { PlayerWindowService } from './src/app/services/PlayerWindowService';
import { presentedSceneOf, type PresentedSceneSource } from './src/app/services/presentedScene';
import { AssetService } from './src/app/services/AssetService';
import { SettingsService } from './src/app/services/SettingsService';
import { addStarterTokens } from './src/app/services/starterTokens';
import { migratePlayerResourceVisibility } from './src/app/resources/playerVisibilityMigration';
import { storeLegacyCollectionResources } from './src/app/services/collectionScenes';
import type { WidgetSyncService } from './src/app/services/WidgetSyncService';
import { AtlasSettingTab } from './src/app/settings/AtlasSettingTab';
import { changelogSettingsSection } from './src/app/settings/changelogSettingsSection';
import { hotkeySettingsSection, onboardingSettingsSection } from './src/app/settings/hotkeySettingsSection';
import { navigationSettingsSection } from './src/app/settings/navigationSettingsSection';
import { diceSettingsSection } from './src/app/settings/diceSettingsSection';
import { EXPERIMENTAL_SWITCHES } from './src/app/experimental/experimentalFeatures';
import { experimentalSettingsSection } from './src/app/settings/experimentalSettingsSection';
import { mapsSettingsSection } from './src/app/settings/mapsSettingsSection';
import { optionalTabsSettingsSection } from './src/app/settings/optionalTabsSettingsSection';
import { mapImageCacheSettingsSection } from './src/app/settings/mapImageCacheSettingsSection';
import { registerPieceLookSync } from './src/app/plugin/pieceLookSync';
import { registerLookSync } from './src/app/appearance/atlasLook';
import { LookService } from './src/app/appearance/lookService';
import { registerAtlasApi } from './src/app/api/atlasApi';
import type { AtlasApi } from './src/app/api/apiTypes';
import { registerAccentColorSync } from './src/app/plugin/accentColorSync';
import { applyDiceBudgets, registerDiceStageRelease } from './src/app/plugin/diceStageRelease';
import { registerForegroundWork } from './src/app/plugin/foregroundWork';
import { registerOverlayScrollbars } from './src/app/plugin/overlayScrollbars';
import { registerPageListenerRelease } from './src/app/plugin/pageListenerRelease';
import { releasePortalHosts } from './src/app/host/portalHost';
import { supportSettingsSection } from './src/app/settings/supportSettingsSection';
import { registerAtlasLeafSync } from './src/app/plugin/atlasLeaves';
import { EXTENSION_ATLASMAP } from './src/app/utils/sceneFiles';
import { registerColorSwatchIcons } from './src/app/plugin/colorSwatchIcons';
import { HeaderAutocompleteSuggest } from './src/app/plugin/HeaderAutocompleteSuggest';
import { registerAtlasLinks } from './src/app/links/registerAtlasLinks';
import { openDashboard, registerCommands } from './src/app/plugin/registerCommands';
import { startFirstRun } from './src/app/plugin/firstRun';
import { storeNewVaultDefaults } from './src/app/plugin/newVaultDefaults';
import { registerArmarium } from './src/app/plugin/armarium';
import { registerCharacterInventories } from './src/app/plugin/characterInventories';
import { CampaignFiles } from './src/app/campaigns/CampaignFiles';
import { CampaignPlayers } from './src/app/campaigns/players/CampaignPlayers';
import { releaseMapPictures } from './src/app/react/components/dashboard/mapPicture';
import { PlayedRules } from './src/app/campaigns/playedRules';
import { QuestIndex } from './src/app/campaigns/quests/QuestIndex';
import { MoodStore } from './src/app/soundLibrary/MoodStore';
import { SoundLibrary } from './src/app/soundLibrary/SoundLibrary';
import { SoundRecordStore } from './src/app/soundLibrary/SoundRecordStore';
import { nameQuestCampaigns } from './src/app/campaigns/quests/nameQuestCampaigns';
import { recordCampaignPlay } from './src/app/campaigns/recordCampaignPlay';
import { registerPartySync } from './src/app/plugin/partySync';
import { registerPlayerTokens } from './src/app/plugin/playerTokens';
import { registerSoundDirector } from './src/app/plugin/soundDirector';
import { registerDownloads } from './src/app/plugin/downloads';
import { SoundDirector } from './src/app/soundDirector/SoundDirector';
import { SceneMoodLinks } from './src/app/soundLibrary/SceneMoodLinks';
import { soundSettingsSection } from './src/app/settings/soundSettingsSection';
import { soundRemoteSettingsSection } from './src/app/settings/soundRemoteSettingsSection';
import { registerSoundRemote } from './src/app/plugin/soundRemote';
import { registerOnlinePlay, type OnlinePlay } from './src/app/plugin/onlinePlay';
import { registerAtlasAccount } from './src/app/plugin/atlasAccount';
import { accountSettingsSection } from './src/app/account/accountSettingsSection';
import type { TableChat } from './src/app/online/gm/tableChat';
import { registerPlayerWindowReloadCleanup } from './src/app/plugin/playerWindowReload';
import { registerReturnToAtlasOnClose } from './src/app/plugin/returnToAtlasOnClose';
import { runStartupMigration } from './src/app/plugin/startupMigration';
import { migrateLegacySnapshots } from './src/app/snapshots/legacySnapshotMigration';
import { migrateSettingsToPluginData } from './src/app/plugin/settingsMigration';
import { pluginDataStore } from './src/app/plugin/pluginDataStore';
import { SystemPresetFiles } from './src/app/services/systemPresets/SystemPresetFiles';
import { DiceSetFiles } from './src/app/services/diceSets/DiceSetFiles';
import { registerChromeVisibility } from './src/app/plugin/chromeVisibility';
import { registerObsidianSyncNotice } from './src/app/plugin/obsidianSyncNotice';
import { registerVaultSync } from './src/app/plugin/vaultSync';
import { registerUpdates, type Updates } from './src/app/updates/registerUpdates';
import { warnOfPartUpdate } from './src/app/updates/updateNotice';
import { AtlasErrorLog } from './src/app/support/errorLog';
import { IssueReporter } from './src/app/support/IssueReporter';
import { TabletDiagnosticsModal } from './src/app/support/tablet/TabletDiagnosticsModal';
import { runInBackground } from './src/app/utils/backgroundTask';
import { TesseraDecoderClient } from './src/app/pixi/mosaicCanvas/TesseraDecoderClient';
import { ScenePrebuildClient } from './src/app/pixi/lighting/prebuild/ScenePrebuildClient';
import { MapProcessing } from './src/app/pixi/mosaicCanvas/mapProcessing';
import { registerMapProcessingStatus } from './src/app/plugin/mapProcessingStatus';
import { DungeonWorkerClient } from './src/app/dungeons/worker/DungeonWorkerClient';
import { MosaicCanvasService } from './src/app/pixi/mosaicCanvas/MosaicCanvasService';
import { registerNoteDiceRolling } from './src/app/noteDice/registerNoteDiceRolling';
import { guardChildUnload, guardedCleanup } from './src/app/plugin/guardedTeardown';
import { showNotice } from './src/app/ui/notice';
import { isDesktopApp } from './src/app/platform/desktopOnly';
import { registerPointerAttribute } from './src/app/platform/pointerAttribute';
import { registerTouchContextMenus } from './src/app/plugin/touchContextMenus';
import { FingerSettings } from './src/app/input/fingerUse';
import { zoomButtonsRow } from './src/app/input/zoomButtons';
import { registerLastInput } from './src/app/platform/lastInput';
import { registerKeyboardViewport } from './src/app/platform/keyboardViewport';
import { registerAudioUnlock } from './src/app/plugin/audioUnlock';
import { registerUnsupportedDevice } from './src/app/plugin/unsupportedDevice';
// Atlas' Mediaeval and Sci-fi looks (scoped to `body.atlas-look`) after every other stylesheet: CSS lands in
// styles.css in import order, so where a look and a plugin rule are equally specific the look wins, as it did
// when it was a theme loaded after the plugin's styles.
import './styles/looks/atlas-looks.css';
declare const __ATLAS_RELEASE_BUILD__: boolean;

export default class AtlasVTTPlugin extends Plugin {
  /** Read by each view's ServiceManager so all views share one settings instance. */
  public settingsService!: SettingsService;
  /** Created lazily by the first view's ServiceManager and shared by all views. */
  public widgetSyncService: WidgetSyncService | undefined;

  /** Opened by each view for its scene browser. */
  public globalAssetManager!: GlobalAssetManagerService;
  private imageDisplayService!: ImageDisplayService;
  private updates: Updates | undefined;
  private looks: LookService | undefined;
  /** What other plugins may call (`src/app/api`), while Atlas runs. */
  public api: AtlasApi | undefined;

  /** The scene presented to players on this device, whether or not the player window is open (read-only). */
  get presentedScene(): PresentedSceneSource {
    return presentedSceneOf(this.app);
  }

  /** The online table's log for other plugins (post, roll, prompt for rolls, hear entries); null where online play does not run. */
  get tableChat(): TableChat | null {
    return this.onlinePlay?.chat() ?? null;
  }

  private onlinePlay: OnlinePlay | null = null;
  /**
   * Obsidian may unload Atlas while `onload` still awaits (a reload during startup, such as two
   * builds landing at once): it then cleans up only what was registered so far. Whatever `onload`
   * registered after its await would live on, unseen (a second statblock beside every note), so
   * it stops there once this is set.
   */
  private unloaded = false;
  /** A device whose system is too old for Atlas: nothing of Atlas was started, so nothing is released. */
  private unsupported = false;

  async onload(): Promise<void> {
    // Atlas' image and map workers draw on an OffscreenCanvas, which iOS and iPadOS have since 16.4:
    // a capability can be asked, a version would have to be read out of the user agent.
    if (typeof OffscreenCanvas === 'undefined') {
      this.unsupported = true;
      registerUnsupportedDevice(this);
      return;
    }
    // Before anything of Atlas renders: what React and framer-motion put on the page goes with Atlas.
    registerPageListenerRelease(this);
    // How large Atlas' controls are follows the pointer, in every window; sound starts with the first tap or key.
    registerPointerAttribute(this);
    registerTouchContextMenus(this);
    registerLastInput(this);
    registerAudioUnlock(this);
    // A tablet's keyboard rises over the window: what is placed and typed into stays in the part still seen.
    registerKeyboardViewport(this);
    // Before notes render at startup: the dice in their text roll with Atlas.
    const noteRolls = registerNoteDiceRolling(this);
    // Record errors from the very start so startup problems can be reported too.
    const errorLog = new AtlasErrorLog();
    this.register(errorLog.attach());
    const issueReporter = new IssueReporter(this.app, this.manifest, errorLog);
    this.addCommand({ id: 'report-issue', name: t('command.reportIssue'), callback: () => issueReporter.open() });
    // What only a device can tell about itself, for a tester to send; on the desktop too, for the bench.
    this.addCommand({ id: 'tablet-diagnostics', name: t('tabletDiag.command'), callback: () => new TabletDiagnosticsModal(this.app, this.manifest).open() });

    // Capture this before migrations/services can create Atlas's storage folder.
    const existingInstallation = this.app.vault.adapter.exists('atlas-vtt');
    const storageReady = existingInstallation.then(async () => {
      await initializeAtlasStorage(this.app);
      await recoverCutWrites(this.app);
      await runStartupMigration(this.app);
    });
    // The user's game system presets are vault files; reading them needs no migration.
    const presetFiles = SystemPresetFiles.open(this.app);
    // So are campaigns: their folders are read once the storage is ready.
    const campaignFiles = CampaignFiles.open(this.app);
    // Every map plays by the system of the campaign this device plays, where it has one.
    PlayedRules.open(this.app, campaignFiles);
    // Quests are notes of the vault, read from Obsidian's metadata cache; a campaign typed by name is written as its id.
    this.register(nameQuestCampaigns(this.app, campaignFiles, QuestIndex.open(this.app)));
    const campaignsRead = storageReady.catch(() => undefined).then(() => campaignFiles.load());
    void campaignsRead.catch((error: unknown) => console.error('[Atlas] Reading the campaigns failed:', error));
    // Who plays a campaign online is its players file, read once the campaigns are.
    const campaignPlayers = CampaignPlayers.open(this.app);
    void campaignsRead.then(() => campaignPlayers.whenLoaded()).catch((error: unknown) => console.error('[Atlas] Reading the campaigns\' players failed:', error));
    registerCharacterInventories(this, campaignsRead);
    // The campaign this device plays records the scenes its map views open.
    this.register(recordCampaignPlay(this.app, campaignFiles, campaignsRead));
    // And keeps one set of values for each of its player characters, shared by every map view.
    registerPartySync(this, campaignFiles, campaignsRead);
    // Whose tokens are the players' is the library's and the played campaign's to say, for the sides of a fight.
    registerPlayerTokens(this, campaignPlayers, campaignsRead);
    // The vault's dice sets are vault files too; collections and templates pick from them.
    void DiceSetFiles.open(this.app).load().catch((error: unknown) => console.error('[Atlas] Reading the dice sets failed:', error));
    const data = pluginDataStore(this, this.app.vault.adapter, normalizePath(`${this.manifest.dir ?? ''}/data.json`));
    // Settings carried over even when the data file migration failed, so they are not lost to the defaults.
    const settingsReady = storageReady.catch(() => undefined).then(async () => {
      await presetFiles.load();
      await migrateSettingsToPluginData(this.app, data, presetFiles);
    }).catch((error: unknown) => console.error('[Atlas] Carrying the settings over into the plugin data failed:', error));
    // Created before the views so every restored tab shares it; it reads the
    // plugin's data only once the migration has put the settings there.
    this.settingsService = new SettingsService(this.app, settingsReady, data);
    // Before the views too: every restored map view joins it, for its fights.
    const soundDirector = registerSoundDirector(this);
    registerDownloads(this);
    const soundRemote = registerSoundRemote(this, soundDirector);

    // Before the views: a restored map may start Atlas's first check of the vault,
    // whose folder renames reach map files only through these vault events.
    registerVaultSync(this);
    registerObsidianSyncNotice(this);
    registerDiceStageRelease(this);
    applyDiceBudgets();
    registerForegroundWork(this);
    registerOverlayScrollbars(this);
    registerMapProcessingStatus(this);
    registerAccentColorSync(this);
    // Views first, so workspace restore can resolve persisted Atlas tabs
    // before the slower startup path finishes.
    try {
      this.registerAtlasViews();
      // The Armarium's command, installer and install link; they reach the asset manager once it exists.
      registerArmarium(this, () => this.globalAssetManager);
    } catch (error) {
      // An earlier Atlas that failed to unload still holds them; only a restart frees them.
      showNotice(t('notice.restartForAtlas'));
      throw error;
    }
    // Before the first await, so notes restored at startup draw their statblock fence.
    registerStatblockFence(this, { onEdit: (path) => { editInStatblockPane(this.app, path, { collectionId: null, from: 'note' }); }, rolls: noteRolls });
    // A native statblock note is frontmatter alone: its link preview shows its card.
    registerStatblockLinkPreview(this, noteRolls);
    // Statblock edits reach their notes before a window closes or Obsidian quits.
    registerNoteWriterFlush(this);
    registerWidgetTimerQuit(this);
    // A template's note moves and goes with its template file.
    this.register(followTemplateBodies(this.app));
    // The template gallery and the layout import report go with their window, and with Atlas.
    registerHostedDialogRelease(this);

    await storageReady;
    await this.settingsService.initialize();
    await storeNewVaultDefaults(this.settingsService, await existingInstallation);
    if (this.unloaded) return;
    registerPieceLookSync(this, this.settingsService);
    const looks = LookService.forApp(this.app, this.settingsService);
    this.looks = looks;
    looks.reconcileAtStart();
    registerLookSync(this, looks);
    this.globalAssetManager = new GlobalAssetManagerService(this.app);
    registerAtlasApi(this, { openAssetManager: (tab, show) => this.globalAssetManager.open(tab, show), openStartPage: () => openDashboard(this), rollOffMap: noteRolls });
    this.registerStatblockPanels();
    const installed = await existingInstallation;
    if (this.unloaded) return;
    const updates = registerUpdates(this, this.settingsService, { existingInstallation: installed, releaseBuild: __ATLAS_RELEASE_BUILD__ });
    this.updates = updates;
    this.addCommand({ id: 'view-changelog', name: t('command.viewChangelog'), callback: () => updates.service.open() });

    this.imageDisplayService = new ImageDisplayService(this.app, this.globalAssetManager);

    const account = registerAtlasAccount(this);
    const onlinePlay = registerOnlinePlay(this, account);
    this.onlinePlay = onlinePlay;
    this.addSettingTab(new AtlasSettingTab(this.app, this, () => [
      navigationSettingsSection(this.settingsService, FingerSettings.forApp(this.app), zoomButtonsRow(this.app)),
      diceSettingsSection(this.settingsService),
      soundSettingsSection(this.settingsService, soundDirector),
      ...(isDesktopApp() ? [soundRemoteSettingsSection(soundRemote)] : []),
      mapsSettingsSection(this.settingsService),
      mapImageCacheSettingsSection(() => TesseraDecoderClient.forApp(this.app)),
      optionalTabsSettingsSection(this.settingsService),
      hotkeySettingsSection(this.settingsService),
      onboardingSettingsSection(this.settingsService),
      changelogSettingsSection(this.settingsService, updates, this.manifest.version),
      accountSettingsSection(account),
      ...onlinePlay.settingsSections(),
      ...(EXPERIMENTAL_SWITCHES.length > 0 ? [experimentalSettingsSection(this.settingsService)] : []),
      supportSettingsSection(issueReporter),
    ]));
    this.registerEditorSuggest(new HeaderAutocompleteSuggest(this.app));
    registerAtlasLinks(this);
    registerAtlasLeafSync(this);
    registerReturnToAtlasOnClose(this);
    registerPlayerWindowReloadCleanup(this);
    registerCommands(this, {
      imageDisplay: this.imageDisplayService,
      assetManager: this.globalAssetManager,
    });
    registerStatblockFileMenu(this);
    registerStatblockInitiativeMenu(this);

    this.app.workspace.onLayoutReady(() => {
      if (this.unloaded) return;
      registerColorSwatchIcons();
      this.imageDisplayService.registerContextMenu();
      registerChromeVisibility(this);
      warnOfPartUpdate(this.manifest.version);
      runInBackground(existingInstallation.then((existing) => { if (!this.unloaded) startFirstRun(this, this.settingsService, existing, () => this.updates?.service.start()); }), 'Welcoming the GM');
      runInBackground(addStarterTokens(this.app, AssetService.getInstance(this.app), this.settingsService), 'Adding the starter tokens');
      runInBackground(this.carryOverTokenBars(), 'Carrying over the token bar settings');
      runInBackground(migrateLegacySnapshots(this.app, AssetService.getInstance(this.app)), 'Moving scene snapshots into their collections');
    });
  }

  /**
   * Once per collection and vault: the HP and secondary bars of collections saved before
   * resources existed become their resources, and what the old player-window switches
   * showed becomes "visible to players" on them.
   */
  private async carryOverTokenBars(): Promise<void> {
    await this.settingsService.initialize();
    const assets = AssetService.getInstance(this.app);
    await assets.initialize();
    await storeLegacyCollectionResources(this.app);
    await migratePlayerResourceVisibility(this.settingsService, assets);
  }

  /** Every cleanup runs on unload, even after another one failed (see `guardedCleanup`). */
  override register(cleanup: () => unknown): void {
    super.register(guardedCleanup(cleanup));
  }

  override addChild<T extends Component>(component: T): T {
    guardChildUnload(component);
    return super.addChild(component);
  }

  /** Obsidian calls this when `data.json` changed on disk, e.g. a sync brought another device's settings. */
  async onExternalSettingsChange(): Promise<void> {
    await this.settingsService?.reload();
  }

  onunload(): void {
    this.unloaded = true;
    if (this.unsupported) return;
    void this.settingsService?.saveSettingsNow();
    // Disabling Atlas gives the GM their theme back; a reload or an update keeps the look.
    this.looks?.restoreOnDisable(this.manifest.id);
    LookService.release(this.app);
    SystemPresetFiles.release(this.app);
    PlayedRules.release(this.app);
    CampaignPlayers.release(this.app);
    CampaignFiles.release(this.app);
    QuestIndex.release(this.app);
    SoundDirector.release(this.app);
    MoodStore.release(this.app);
    SceneMoodLinks.release(this.app);
    SoundRecordStore.release(this.app);
    SoundLibrary.release(this.app);
    DiceSetFiles.release(this.app);
    this.widgetSyncService?.destroy();
    this.widgetSyncService = undefined;

    this.imageDisplayService?.destroy();
    PlayerLootDisplay.get().dispose();
    LootHistoryStore.release(this.app);
    CollectionItemPool.release(this.app);
    PlayerWindowService.getInstance()?.destroy(false);
    this.globalAssetManager?.close();
    // The asset manager only starts to close here; its overlay's class must not outlive the plugin.
    releaseOverlayBodyClass();
    releaseMapPictures(this.app);
    CreatureIndex.release(this.app);
    TemplateLibrary.release(this.app);
    MapProcessing.release(this.app);
    TesseraDecoderClient.release(this.app);
    ScenePrebuildClient.release(this.app);
    DungeonWorkerClient.release(this.app);
    MosaicCanvasService.release(this.app);
    clearVaultImageThumbnails();
    disposeImageProcessing();
    disposeRingPanel();
    disposeSpectralEngine();
    releaseAssetWorkers();
    // Last: what is still mounted in the hosts goes with them.
    releasePortalHosts();
  }

  /** The statblock beside every native statblock note, in every window, while the statblock editor is switched on. */
  private registerStatblockPanels(): void {
    registerNoteStatblockPanels(this, {
      services: appPaneServices,
      actions: {
        // In the note's own leaf (§8.4); Obsidian's Back returns to the note.
        openTemplate: ({ templateId, path, blockId, collectionId, notePath }, leaf) => {
          void openTemplateEditor(this.app, { templateId, path, collectionId, select: blockId, leaf, fromNote: notePath });
        },
      },
    });
  }

  private registerAtlasViews(): void {
    this.registerExtensions([EXTENSION_ATLASMAP], ATLAS_VIEW_TYPE);
    this.registerView(ATLAS_VIEW_TYPE, (leaf) => new AtlasView(leaf, this));
    // The player window is a second window, which only the desktop app has
    if (isDesktopApp()) this.registerView(LOCAL_PLAYER_VIEW_TYPE, (leaf) => new LocalPlayerView(leaf));
    this.registerView(DASHBOARD_VIEW_TYPE, (leaf) => new DashboardView(leaf, this));
    this.registerView(DUNGEON_GENERATOR_VIEW_TYPE, (leaf) => new DungeonGeneratorView(leaf));
    this.registerView(SOUND_VIEW_TYPE, (leaf) => new SoundView(leaf));
    registerLootQueryView(this);
    registerBaseGiveButtons(this);
    this.registerView(TEMPLATE_EDITOR_VIEW_TYPE, (leaf) => new TemplateEditorView(leaf));
    this.registerExtensions([TEMPLATE_EXTENSION], TEMPLATE_EDITOR_VIEW_TYPE);
  }
}
