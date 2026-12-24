import type { Plugin } from 'obsidian';
import { t } from '../i18n';
import { PlayerWindowService } from '../services/PlayerWindowService';
import { setTableCurtain, toggleWindowFreeze } from '../services/tableControls';
import { tableControlsStore } from '../stores/tableControlsStore';
import { fullScreenAvailable, isPlayerWindowFullScreen, refreshPlayerWindowDisplay, setPlayerWindowFullScreen } from '../services/playerWindowDisplay';
import { playerWindowStore } from '../stores/playerWindowStore';

/** The commands for what the open player window shows: full screen on the TV, the curtain and the freeze. */
export function registerPlayerWindowCommands(plugin: Plugin): void {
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

  plugin.addCommand({
    id: 'toggle-player-window-freeze',
    name: t('playerBar.toggleFreeze'),
    checkCallback: (checking) => {
      const service = PlayerWindowService.getInstance();
      if (!service?.isWindowOpen() || service.isTrueScale()) return false;
      if (!checking) toggleWindowFreeze();
      return true;
    },
  });
}
