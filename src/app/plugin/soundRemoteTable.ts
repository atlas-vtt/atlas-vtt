import type { App } from 'obsidian';
import { t } from '../i18n';
import { showNotice } from '../ui/notice';
import type { AtlasView } from '../atlas-view';
import { rollInitiative } from '../initiative/rollInitiative';
import { handoutShown, takeBackHandout } from '../packages/components/player-window-bar/playerHandout';
import { collectionDiceShelf } from '../react/components/dice/useDiceShelf';
import { rollSavedRoll } from '../react/components/dice/rollSavedRoll';
import { AssetService } from '../services/AssetService';
import { mapInitiativeRules } from '../services/mapInitiativeRules';
import { SettingsService } from '../services/SettingsService';
import { openPlayerWindow, presentTab } from '../services/PlayerWindowPresenter';
import { ImageDisplayService } from '../services/ImageDisplayService';
import { PlayerWindowService } from '../services/PlayerWindowService';
import { isTablePaused, setTableCurtain, toggleTablePause } from '../services/tableControls';
import { tableControlsStore } from '../stores/tableControlsStore';
import { presentedSceneOf } from '../services/presentedScene';
import { isDesktopApp } from '../platform/desktopOnly';
import type { HoveredElement } from '../soundRemote/hoveredElement';
import { remoteMapView } from '../soundRemote/remoteMapView';
import type { TableMap, TablePlayerWindow, TableShareRolls, TableSource } from '../soundRemote/remoteTable';
import type { InitiativeRules } from '../types/initiativeRulesTypes';

/** The map a remote acts on, with the tracker's and the scene tab's own functions bound to it. */
function tableMap(app: App, view: AtlasView): TableMap {
  const store = view.getStore();
  const rules = (): InitiativeRules => mapInitiativeRules(app, store.getState().mapPath);
  const activeTab = (): string | null => view.tabMetaStore.getState().activeTabId;
  return {
    state: () => store.getState(),
    rules,
    roll: () => { void rollInitiative(app, store, rules()); },
    presented: () => activeTab() !== null && presentedSceneOf(app).get()?.tabId === activeTab(),
    present: (): void => {
      const tabId = activeTab();
      if (tabId) void presentTab(app, view, tabId, { openWindow: true });
    },
    savedRolls: () => {
      const { mapPath } = store.getState();
      return collectionDiceShelf(app, mapPath ? AssetService.getInstance(app).getCollectionForMap(mapPath) : null).presets;
    },
    // The view's own dice tool: the 3D dice, the player window, online players and the table log follow as from the tray
    rollSaved: (preset) => rollSavedRoll(view.serviceManager.getToolController().getDiceTool(), preset),
    rollFormula: (formula) => {
      view.serviceManager.getToolController().getDiceTool().rollDice(formula);
    },
    checkRoll: (formula) => view.serviceManager.getToolController().getDiceTool().checkRoll(formula),
  };
}

/** "Show my rolls to players": the player view setting the dice tray's switch reads and writes (`useShareRolls`). */
function shareRolls(app: App): TableShareRolls {
  return {
    shown: () => SettingsService.forApp(app)?.get('localPlayerView').showDiceRolls ?? false,
    setShown: (shown) => {
      SettingsService.forApp(app)?.set('localPlayerView', { showDiceRolls: shown });
      // The key is pressed away from Obsidian, whose switch the GM may not see: say what changed
      showNotice(t(shown ? 'remote.rollsShown' : 'remote.rollsHidden'));
    },
  };
}

/** The player window and the online table as the bar reads them (`PlayerWindowBar`) and presses them, and the image menus' "Display on player view". */
function playerWindow(app: App, hovered: HoveredElement): TablePlayerWindow {
  return {
    isOpen: () => PlayerWindowService.getInstance()?.isWindowOpen() ?? false,
    opens: isDesktopApp,
    open: () => {
      if (presentedSceneOf(app).get() === null && remoteMapView(app.workspace) === null) return false;
      void openPlayerWindow(app);
      return true;
    },
    close: () => PlayerWindowService.getInstance()?.destroy(),
    isOnline: () => tableControlsStore.getState().online,
    // Without an online table a pause stands with the window it froze, or with the tokens players move on it
    isPaused: () => isTablePaused() && (tableControlsStore.getState().online || (PlayerWindowService.getInstance()?.isFrozen() ?? false)
      || SettingsService.forApp(app)?.get('localPlayerView').playersMoveTokens === true),
    isTrueScale: () => PlayerWindowService.getInstance()?.isTrueScale() ?? false,
    isCurtained: () => tableControlsStore.getState().curtain,
    handoutShown,
    // The table's own: online players are paused and curtained with the player window
    toggleFreeze: toggleTablePause,
    setCurtain: setTableCurtain,
    takeBackHandout,
    showHoveredImage: () => {
      const images = ImageDisplayService.getInstance();
      const element = hovered.element();
      if (!images || !element) return false;
      const file = images.imageFileAt(element);
      if (!file) return false;
      // Through the service, so an online table that stands in front of it shows its players too
      void images.displayImageOnPlayerView(file);
      return true;
    },
  };
}

/** The fight and saved rolls of the GM's map, the local player window, the image under the pointer and the share-rolls switch, for the sound remote's keys. */
export function remoteTableOf(app: App, hovered: HoveredElement): TableSource {
  return {
    map: () => {
      const view = remoteMapView(app.workspace);
      return view ? tableMap(app, view) : null;
    },
    player: playerWindow(app, hovered),
    shareRolls: shareRolls(app),
  };
}
