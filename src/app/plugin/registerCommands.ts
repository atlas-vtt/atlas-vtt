import { TokenCreatorModal } from '../packages/components/asset-manager/token-creator/TokenCreatorModal';
import { Plugin, TFile, type WorkspaceLeaf } from 'obsidian';
import { AtlasView } from '../atlas-view';
import { DASHBOARD_VIEW_TYPE } from '../dashboard-view';
import { showDungeonGenerator } from '../packages/components/dungeon-generator/openDungeonGenerator';
import { t } from '../i18n';
import type { GlobalAssetManagerService } from '../services/GlobalAssetManagerService';
import type { ImageDisplayService } from '../services/ImageDisplayService';
import { openPlayerWindow, presentActiveTab } from '../services/PlayerWindowPresenter';
import { PlayerWindowService } from '../services/PlayerWindowService';
import { setTableCurtain } from '../services/tableControls';
import { tableControlsStore } from '../stores/tableControlsStore';
import { fullScreenAvailable, isPlayerWindowFullScreen, refreshPlayerWindowDisplay, setPlayerWindowFullScreen } from '../services/playerWindowDisplay';
import { playerWindowStore } from '../stores/playerWindowStore';
import { hasBestiaryFrontmatter } from '../services/statblockNoteSource';
import { TokenStatblockLinkService } from '../services/TokenStatblockLinkService';
import { cleanupMissingAssets } from './cleanupMissingAssets';
import { registerStatblockEditorCommands } from '../statblocks/editor/create/statblockCommands';
import { openTemplateGallery } from '../statblocks/editor/gallery/openTemplateGallery';
import { runInBackground } from '../utils/backgroundTask';
import { showNotice } from '../ui/notice';
import { isDesktopApp } from '../platform/desktopOnly';
import { toggleTableMode } from '../tableMode/viewTableMode';
import { takesExtension } from '../utils/assetFormats';
import { openSidekick, sidekickAvailable } from '../online/gmScreen/openSidekick';

export interface CommandDependencies {
  imageDisplay: ImageDisplayService;
  assetManager: GlobalAssetManagerService;
}

function isImageFile(file: TFile): boolean {
  return takesExtension('shown-image', file.extension);
}

/**
 * Opens Atlas' start page in a new tab of the main window and brings it to the front. A new tab opens beside the active
 * one, which may be in another window or a sidebar: the main window's last tab is made active first.
 */
export async function openDashboard(plugin: Plugin): Promise<WorkspaceLeaf | null> {
  try {
    const { workspace } = plugin.app;
    const mainTab = workspace.getMostRecentLeaf(workspace.rootSplit);
    if (mainTab) workspace.setActiveLeaf(mainTab, { focus: false });
    const leaf = workspace.getLeaf(true);
    await leaf.setViewState({ type: DASHBOARD_VIEW_TYPE, state: {} });
    workspace.setActiveLeaf(leaf);
    return leaf;
  } catch (error) {
    console.error('[Atlas] Error opening dashboard:', error);
    showNotice(t('notice.dashboardOpenFailed'));
    return null;
  }
}

function registerPlayerViewCommands(plugin: Plugin, imageDisplay: ImageDisplayService): void {
  const { workspace } = plugin.app;

  plugin.addCommand({
    id: 'display-image-on-player-view',
    name: t('command.displayImageOnPlayerView'),
    checkCallback: (checking) => {
      const file = workspace.getActiveFile();
      if (!file || !isImageFile(file)) return false;
      if (!checking) void imageDisplay.displayImageOnPlayerView(file);
      return true;
    },
  });

  plugin.addCommand({
    id: 'dismiss-image-from-player-view',
    name: t('command.dismissImageFromPlayerView'),
    checkCallback: (checking) => {
      if (!imageDisplay.isImageDisplayed()) return false;
      if (!checking) imageDisplay.closeImageDisplay();
      return true;
    },
  });

  plugin.addCommand({
    id: 'show-map-in-player-window',
    name: t('command.showMapInPlayerWindow'),
    callback: () => void presentActiveTab(plugin.app, { openWindow: true }),
  });

  plugin.addCommand({
    id: 'open-player-window',
    name: t('command.openPlayerWindow'),
    callback: () => void openPlayerWindow(plugin.app),
  });

  plugin.addCommand({
    id: 'toggle-player-window-full-screen',
    name: t('player.toggleFullScreen'),
    checkCallback: (checking) => {
      if (!fullScreenAvailable()) return false;
      refreshPlayerWindowDisplay();
      const fullScreen = isPlayerWindowFullScreen();
      // Full screen on the GM's only display would cover Obsidian; leaving it is always offered
      if (!fullScreen && !playerWindowStore.getState().secondDisplay) return false;
      if (!checking) void setPlayerWindowFullScreen(!fullScreen);
      return true;
    },
  });

  plugin.addCommand({
    id: 'toggle-player-window-curtain',
    name: t('playerBar.toggleCurtain'),
    checkCallback: (checking) => {
      const { curtain, online } = tableControlsStore.getState();
      if (!online && !PlayerWindowService.getInstance()?.isWindowOpen()) return false;
      if (!checking) setTableCurtain(!curtain);
      return true;
    },
  });

  plugin.addRibbonIcon('monitor', t('command.displayImageOnPlayerView'), () => {
    const file = workspace.getActiveFile();
    if (file && isImageFile(file)) {
      void imageDisplay.displayImageOnPlayerView(file);
    } else {
      showNotice(t('notice.openImageFirst'));
    }
  });
}

function registerMapCommands(plugin: Plugin, deps: CommandDependencies): void {
  const { app } = plugin;

  plugin.addCommand({
    id: 'open-dashboard',
    name: t('command.openDashboard'),
    callback: () => void openDashboard(plugin),
  });
  // Atlas' one door in the ribbon: the start page leads to everything else.
  plugin.addRibbonIcon('map', t('command.openAtlas'), () => void openDashboard(plugin));

  // Presents the active map: in the player window on desktop, in Table mode or at the online table on mobile
  plugin.addCommand({
    id: 'send-map-to-player-view',
    name: t('command.sendMapToPlayerView'),
    callback: () => void presentActiveTab(plugin.app),
  });

  plugin.addCommand({
    id: 'toggle-table-mode',
    name: t('table.mode'),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view || isDesktopApp()) return false;
      if (!checking) toggleTableMode(view);
      return true;
    },
  });

  plugin.addCommand({
    id: 'generate-dungeon',
    name: t('command.generateDungeon'),
    callback: () => runInBackground(showDungeonGenerator(plugin.app), 'Opening the dungeon generator'),
  });

  plugin.addCommand({
    id: 'open-scene-browser',
    name: t('command.openSceneBrowser'),
    callback: () => deps.assetManager.open('scenes'),
  });

  plugin.addCommand({
    id: 'toggle-initiative-tracker',
    name: t('command.toggleInitiativeTracker'),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view) return false;
      if (!checking) {
        const state = view.getStore().getState();
        state.setInitiativeTrackerOpen(!state.initiativeTrackerOpen);
      }
      return true;
    },
  });

  plugin.addCommand({
    id: 'toggle-loot-roller',
    name: t('command.toggleLootRoller'),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view) return false;
      if (!checking) {
        const state = view.getStore().getState();
        state.setLootRollerOpen(!state.lootRoller.open);
      }
      return true;
    },
  });

  plugin.addCommand({
    id: 'toggle-dice-log',
    name: t('command.toggleDiceLog'),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view) return false;
      if (!checking) {
        const state = view.getStore().getState();
        state.setDiceLogOpen(!state.isDiceLogOpen);
      }
      return true;
    },
  });

  plugin.addCommand({
    id: 'reset-explored-areas',
    name: t('sceneLight.forgetExplored'),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view || !view.getStore().getState().lighting.enabled) return false;
      if (!checking) {
        view.serviceManager.getEventBus().emit('lighting-reset-explored');
      }
      return true;
    },
  });

  plugin.addCommand({
    id: 'open-docs',
    name: t('docs.command'),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view) return false;
      if (!checking) view.getStore().getState().setDocsOpen(true);
      return true;
    },
  });

  plugin.addCommand({
    id: 'open-sidekick',
    name: t('gmScreen.open', { name: t('gmScreen.name') }),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view || !sidekickAvailable()) return false;
      if (!checking) openSidekick(view.getStore());
      return true;
    },
  });

  plugin.addCommand({
    id: 'clean-up-missing-assets',
    name: t('command.cleanUpMissingAssets'),
    checkCallback: (checking) => {
      const view = app.workspace.getActiveViewOfType(AtlasView);
      if (!view) return false;
      if (!checking) void cleanupMissingAssets(app, view);
      return true;
    },
  });
}

function registerStatblockCommands(plugin: Plugin): void {
  const { app } = plugin;

  plugin.addCommand({
    id: 'import-statblock-tokens',
    name: t('command.importStatblockTokens'),
    callback: () => new TokenCreatorModal(app).open(),
  });

  plugin.addCommand({
    id: 'create-token-from-statblock',
    name: t('command.createTokenFromStatblock'),
    checkCallback: (checking) => {
      const file = app.workspace.getActiveFile();
      if (!file || !hasBestiaryFrontmatter(app, file)) return false;
      if (!checking) {
        void TokenStatblockLinkService.getInstance(app).createTokenFromStatblockImage(file.path);
      }
      return true;
    },
  });

  registerStatblockEditorCommands(plugin);

  plugin.addCommand({
    id: 'new-statblock-template',
    name: t('command.newStatblockTemplate'),
    callback: () => runInBackground(openTemplateGallery(app), 'Opening the template gallery'),
  });
}

export function registerCommands(plugin: Plugin, deps: CommandDependencies): void {
  // The player window, and showing an image in it, need a second window: desktop only
  if (isDesktopApp()) registerPlayerViewCommands(plugin, deps.imageDisplay);
  registerMapCommands(plugin, deps);
  registerStatblockCommands(plugin);
}
