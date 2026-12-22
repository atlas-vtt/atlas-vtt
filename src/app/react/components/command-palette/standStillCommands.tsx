import { Pause, Snowflake } from 'lucide-react';
import { useStore } from 'zustand';
import { t } from '../../../i18n';
import { PlayerWindowService } from '../../../services/PlayerWindowService';
import { toggleTablePause, toggleWindowFreeze } from '../../../services/tableControls';
import { playerWindowStore } from '../../../stores/playerWindowStore';
import { tableControlsStore } from '../../../stores/tableControlsStore';
import { showNotice } from '../../../ui/notice';
import type { CommandOption } from './types';

/** The palette's two ways to make players' screens stand still: pausing play, and freezing the player window while play goes on. */
export function useStandStillCommands(): CommandOption[] {
  const isFrozen = useStore(playerWindowStore, (state) => state.isFrozen && !state.frozenByPause);
  const isPaused = useStore(tableControlsStore, (state) => state.paused);
  const command = (id: string, icon: React.ReactNode, label: string, isActive: boolean, toggle: () => void, reaches: () => boolean): CommandOption => ({
    id, icon, label, section: 'mode', isToggle: true, isActive,
    action: () => {
      if (reaches()) toggle();
      else showNotice(t('palette.noPlayerWindow'));
    },
  });
  const windowOpen = (): boolean => PlayerWindowService.getInstance()?.isWindowOpen() === true;
  return [
    command('freeze-player-camera', <Pause />, t('palette.freezePlayerCamera'), isPaused, toggleTablePause, () => windowOpen() || tableControlsStore.getState().online),
    command('freeze-player-window', <Snowflake />, t('palette.freezePlayerWindow'), isFrozen, toggleWindowFreeze, windowOpen),
  ];
}
