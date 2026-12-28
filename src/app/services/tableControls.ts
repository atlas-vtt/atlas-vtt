import { showNotice, showNoticeWithAction } from '../ui/notice';
import { t } from '../i18n';
import { tableControlsStore, type PlayMode } from '../stores/tableControlsStore';
import { playerWindowStore } from '../stores/playerWindowStore';
import { PlayerWindowService } from './PlayerWindowService';

/** Lowers the curtain or lifts it, on the player window while it is open and for online players. */
export function setTableCurtain(down: boolean): void {
  tableControlsStore.setState({ curtain: down });
  PlayerWindowService.getInstance()?.setCurtain(down);
}

/** The open player window whose camera a pause holds; none while TrueScale pins it on its frame. */
function pausableWindow(): PlayerWindowService | null {
  const service = PlayerWindowService.getInstance();
  return service?.isWindowOpen() && !service.isTrueScale() ? service : null;
}

/** Whether the player window stands still other than on TrueScale's frame. */
function windowStandsStill(): boolean {
  return playerWindowStore.getState().isFrozen && pausableWindow() !== null;
}

/**
 * Whether the player view is paused for everyone at the table (`setTablePaused`). A window pinned some other
 * way counts too, such as by TrueScale before it was switched off: the pause's button is what lets it go.
 */
export function isTablePaused(): boolean {
  return tableControlsStore.getState().paused || windowStandsStill();
}

/**
 * Pauses the player view or lets it go on: the player window's camera stands still (TrueScale holds it on
 * its frame anyway) and players may not move their tokens, online or on the player window.
 */
export function setTablePaused(paused: boolean): void {
  const window = pausableWindow();
  if (paused && window && !window.isFrozen()) {
    window.freezeCamera();
    playerWindowStore.setState({ frozenByPause: window.isFrozen() });
    // Before players are shown the scene there is nothing to freeze the window on; online players are paused all the same
    if (!window.isFrozen() && !tableControlsStore.getState().online) {
      showNotice(t('player.nothingToFreeze'));
      return;
    }
  }
  // TrueScale may have been switched on since: the pause's own hold goes all the same, a pin of TrueScale's stays
  if (!paused && (window || playerWindowStore.getState().frozenByPause)) PlayerWindowService.getInstance()?.unfreezeCamera();
  tableControlsStore.setState({ paused });
  showNotice(t(paused ? 'player.frozen' : 'player.unfrozen'));
}

export function toggleTablePause(): void {
  setTablePaused(!isTablePaused());
}

/** A window Obsidian brings back on a frozen camera was paused before the reload: players may not move their tokens yet either. */
export function restoreTablePause(): void {
  if (!windowStandsStill()) return;
  playerWindowStore.setState({ frozenByPause: true });
  tableControlsStore.setState({ paused: true });
}

/** The GM chose the play mode for the table to come, or a saved table brought its own back: the player window no longer chooses it. */
let chosen = false;

/** How long the GM is told that phones are remotes: time to read it and to press the other way. */
const REMOTE_NOTICE_MS = 15_000;

export function setPlayMode(playMode: PlayMode): void {
  if (!tableControlsStore.getState().online) chosen = true;
  tableControlsStore.setState({ playMode });
}

/** A saved table's play mode, back after a reload: kept until that table ends. */
export function restorePlayMode(playMode: PlayMode): void {
  chosen = true;
  tableControlsStore.setState({ playMode });
}

/**
 * Until the GM chooses, the table to come starts with phones as remotes while the player window shows the scene
 * at the table, else with each player on their own map. A table that ends leaves the choice to the window again.
 * A table that starts with remotes for the window's sake says so, with the other way one press away: its players
 * see no map on their phones.
 */
export function followPlayerWindowWithPlayMode(): () => void {
  const follow = (): void => {
    if (chosen || tableControlsStore.getState().online) return;
    const playMode: PlayMode = playerWindowStore.getState().isOpen ? 'remote' : 'table';
    if (tableControlsStore.getState().playMode !== playMode) tableControlsStore.setState({ playMode });
  };
  follow();
  const offWindow = playerWindowStore.subscribe((state, previous) => {
    if (state.isOpen !== previous.isOpen) follow();
  });
  const offTable = tableControlsStore.subscribe((state, previous) => {
    if (previous.online === state.online) return;
    if (state.online) {
      if (!chosen && state.playMode === 'remote') {
        showNoticeWithAction(t('playerBar.remoteStarted'), t('playerBar.remoteToTable'), () => setPlayMode('table'), REMOTE_NOTICE_MS);
      }
      return;
    }
    chosen = false;
    follow();
  });
  return () => {
    offWindow();
    offTable();
  };
}
