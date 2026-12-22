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

/** Whether play is paused for everyone at the table (`setTablePaused`). */
export function isTablePaused(): boolean {
  return tableControlsStore.getState().paused;
}

/** The open player window whose camera the freeze and the pause hold; none while TrueScale pins it on its frame. */
function freezableWindow(): PlayerWindowService | null {
  const service = PlayerWindowService.getInstance();
  return service?.isWindowOpen() && !service.isTrueScale() ? service : null;
}

/**
 * Pauses play or lets it go on: players may not move their tokens, online or on the player window, and
 * the player window's camera stands still meanwhile (TrueScale holds it on its frame anyway). A window
 * the GM froze stays frozen when play goes on (`setWindowFrozen`).
 */
export function setTablePaused(paused: boolean): void {
  const window = freezableWindow();
  if (paused && window && !window.isFrozen()) {
    window.freezeCamera();
    playerWindowStore.setState({ frozenByPause: window.isFrozen() });
    // Before players are shown the scene there is nothing to freeze the window on; online players are paused all the same
    if (!window.isFrozen() && !tableControlsStore.getState().online) {
      showNotice(t('player.nothingToFreeze'));
      return;
    }
  }
  // TrueScale may have been switched on since: the pause's own hold goes all the same
  if (!paused && playerWindowStore.getState().frozenByPause) PlayerWindowService.getInstance()?.unfreezeCamera();
  tableControlsStore.setState({ paused });
  showNotice(t(paused ? 'player.frozen' : 'player.unfrozen'));
}

export function toggleTablePause(): void {
  setTablePaused(!isTablePaused());
}

/** Whether the GM froze the player window: its camera stands still by their own word, not only for a pause. */
export function isWindowFrozen(): boolean {
  const { isFrozen, frozenByPause } = playerWindowStore.getState();
  return isFrozen && !frozenByPause;
}

/**
 * Freezes the player window on the part of the map it shows, or lets it follow the GM again. Play goes
 * on: tokens still move in its picture, and online players and phone remotes still move theirs. While
 * play is paused the window stands still either way, and this says whether it does afterwards.
 */
export function setWindowFrozen(frozen: boolean): void {
  const window = freezableWindow();
  if (!window || frozen === isWindowFrozen()) return;
  if (window.isFrozen() && isTablePaused()) {
    playerWindowStore.setState({ frozenByPause: !frozen });
    return;
  }
  if (frozen) window.freezeCamera();
  else window.unfreezeCamera();
  if (frozen && !window.isFrozen()) showNotice(t('player.nothingToFreeze'));
  else showNotice(t(frozen ? 'player.windowFrozen' : 'player.windowFollows'));
}

export function toggleWindowFreeze(): void {
  setWindowFrozen(!isWindowFrozen());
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
