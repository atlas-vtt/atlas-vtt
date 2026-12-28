// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { isTablePaused, restoreTablePause, setTablePaused, toggleTablePause } from '../../src/app/services/tableControls';
import { tableControlsStore } from '../../src/app/stores/tableControlsStore';
import { openPlayerWindowRig, type PlayerWindowRig } from '../helpers/playerWindowRig';

/** The window has shown the GM's view at (10, 20). */
function shown(): PlayerWindowRig {
  const rig = openPlayerWindowRig();
  rig.view.look({ centerX: 10, centerY: 20, scale: 1 });
  rig.frame(0);
  return rig;
}
/** Where players look once the GM has gone to (900, 900). */
function lookAway(rig: PlayerWindowRig, time: number): number[] {
  rig.view.look({ centerX: 900, centerY: 900, scale: 1 });
  rig.frame(time);
  const frame = rig.view.rendered.at(-1)!;
  return [frame.centerX, frame.centerY];
}
/** Whether players may move no token now. */
const movesPaused = (): boolean => tableControlsStore.getState().paused;

describe('pausing the player view', () => {
  afterEach(() => {
    PlayerWindowService.getInstance()?.destroy();
    tableControlsStore.setState({ curtain: false, paused: false, playMode: 'table', online: false });
    vi.restoreAllMocks();
  });

  it('holds the part of the map shown, which is drawn on, and the players\' tokens, and tells the table so', () => {
    const rig = shown();
    toggleTablePause();
    expect([isTablePaused(), movesPaused(), rig.pausedLabel()]).toEqual([true, true, true]);
    const drawn = rig.view.rendered.length;
    expect(lookAway(rig, 100)).toEqual([10, 20]);
    expect(rig.view.rendered.length).toBeGreaterThan(drawn);
    toggleTablePause();
    expect([isTablePaused(), movesPaused(), rig.pausedLabel(), rig.service.isFrozen()]).toEqual([false, false, false, false]);
  });

  it('leaves the window where TrueScale pinned it', () => {
    const rig = shown();
    vi.spyOn(rig.service, 'isTrueScale').mockReturnValue(true);
    rig.service.freezeCamera();
    expect(isTablePaused()).toBe(false);
    setTablePaused(true);
    expect(movesPaused()).toBe(true);
    setTablePaused(false);
    expect([rig.service.isFrozen(), isTablePaused()]).toEqual([true, false]);
  });

  it('lets go of what it froze also where TrueScale was switched on meanwhile', () => {
    const rig = shown();
    setTablePaused(true);
    vi.spyOn(rig.service, 'isTrueScale').mockReturnValue(true);
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(false);
  });

  it('lets go of a pin TrueScale left behind, by the same press', () => {
    const rig = shown();
    const trueScale = vi.spyOn(rig.service, 'isTrueScale').mockReturnValue(true);
    rig.service.freezeCamera();
    trueScale.mockReturnValue(false);
    expect(isTablePaused()).toBe(true);
    toggleTablePause();
    expect([rig.service.isFrozen(), isTablePaused()]).toEqual([false, false]);
  });

  it('ends as one also where players were framed elsewhere meanwhile', () => {
    const rig = shown();
    setTablePaused(true);
    rig.service.dragPlayersTo('scene-a', 300, 300);
    setTablePaused(false);
    expect([rig.service.isFrozen(), isTablePaused()]).toEqual([false, false]);
  });

  it('goes on while the scene is presented again, and another after it', () => {
    const rig = shown();
    setTablePaused(true);
    rig.service.presentCanvas(rig.view, 'scene-a', 'scene-a.atlasmap');
    rig.service.presentCanvas(rig.createView({ centerX: 5, centerY: 5, scale: 1 }), 'scene-b', 'scene-b.atlasmap');
    expect([rig.service.isFrozen(), isTablePaused()]).toEqual([true, true]);
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(false);
  });

  it('comes back whole with a window Obsidian brings back frozen, and with no other', () => {
    const rig = shown();
    restoreTablePause();
    expect(movesPaused()).toBe(false);
    rig.service.freezeCamera({ centerX: 300, centerY: 400, scale: 2 });
    restoreTablePause();
    expect([movesPaused(), rig.pausedLabel()]).toEqual([true, true]);
    toggleTablePause();
    expect([rig.service.isFrozen(), movesPaused()]).toEqual([false, false]);
  });

  it('is not what holds a restored window at true scale', () => {
    const rig = shown();
    vi.spyOn(rig.service, 'isTrueScale').mockReturnValue(true);
    rig.service.freezeCamera();
    restoreTablePause();
    expect(movesPaused()).toBe(false);
    // Nor where an online table is paused as the window comes back
    tableControlsStore.setState({ online: true, paused: true });
    restoreTablePause();
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(true);
  });
});
