import { Pause } from 'lucide-react';
import { useStore } from 'zustand';
import { t } from '../../../i18n';
import { PlayerWindowService } from '../../../services/PlayerWindowService';
import { isTablePaused, toggleTablePause } from '../../../services/tableControls';
import { playerWindowStore } from '../../../stores/playerWindowStore';
import { tableControlsStore } from '../../../stores/tableControlsStore';
import { showNotice } from '../../../ui/notice';
import type { CommandOption } from './types';

/** The palette's way to pause the player view: the player window's, and online players' while a table runs. */
export function usePauseCommand(): CommandOption {
  // Read for their changes: what counts as paused is `isTablePaused`
  useStore(playerWindowStore, (state) => state.isFrozen);
  useStore(tableControlsStore, (state) => state.paused);
  return {
    id: 'freeze-player-camera',
    icon: <Pause />,
    label: t('palette.freezePlayerCamera'),
    section: 'mode',
    isToggle: true,
    isActive: isTablePaused(),
    action: () => {
      if (PlayerWindowService.getInstance()?.isWindowOpen() || tableControlsStore.getState().online) toggleTablePause();
      else showNotice(t('palette.noPlayerWindow'));
    },
  };
}
