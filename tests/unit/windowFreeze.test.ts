// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { isTablePaused, isWindowFrozen, setTablePaused, setWindowFrozen, toggleWindowFreeze } from '../../src/app/services/tableControls';
import { tableControlsStore } from '../../src/app/stores/tableControlsStore';
import { openPlayerWindowRig, type PlayerWindowRig } from '../helpers/playerWindowRig';

const notices = vi.hoisted(() => [] as string[]);
vi.mock('../../src/app/ui/notice', () => ({ showNotice: (text: string) => { notices.push(text); }, showNoticeWithAction: vi.fn() }));

/** The window has shown the GM's view at (10, 20); the GM then looks at (900, 900). */
function shown(): PlayerWindowRig {
  const rig = openPlayerWindowRig();
  rig.view.look({ centerX: 10, centerY: 20, scale: 1 });
  rig.frame(0);
  return rig;
}
function lookAway(rig: PlayerWindowRig, time: number): number[] {
  rig.view.look({ centerX: 900, centerY: 900, scale: 1 });
  rig.frame(time);
  const frame = rig.view.rendered.at(-1)!;
  return [frame.centerX, frame.centerY];
}

describe('freezing the player window while play goes on', () => {
  beforeEach(() => { notices.length = 0; });
  afterEach(() => {
    PlayerWindowService.getInstance()?.destroy();
    tableControlsStore.setState({ curtain: false, paused: false, playMode: 'table', online: false });
    vi.restoreAllMocks();
  });

  it('keeps the part of the map shown and draws it on, without pausing play or telling the table it is paused', () => {
    const rig = shown();
    tableControlsStore.setState({ online: true });
    toggleWindowFreeze();
    expect([isWindowFrozen(), isTablePaused()]).toEqual([true, false]);
    expect(rig.pausedLabel()).toBe(false);
    const drawn = rig.view.rendered.length;
    expect(lookAway(rig, 100)).toEqual([10, 20]);
    expect(rig.view.rendered.length).toBeGreaterThan(drawn);
    toggleWindowFreeze();
    expect(isWindowFrozen()).toBe(false);
    expect(notices).toEqual(['Player window frozen', 'The player window follows you again']);
  });

  it('stays through a pause and after it, while a pause alone lets the window go again', () => {
    const rig = shown();
    setWindowFrozen(true);
    setTablePaused(true);
    expect(rig.pausedLabel()).toBe(true);
    setTablePaused(false);
    expect([rig.service.isFrozen(), rig.pausedLabel()]).toEqual([true, false]);
    setWindowFrozen(false);
    setTablePaused(true);
    expect([rig.service.isFrozen(), isWindowFrozen()]).toEqual([true, false]);
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(false);
  });

  it('says during a pause whether the window stands still after it', () => {
    const rig = shown();
    setTablePaused(true);
    toggleWindowFreeze();
    expect(isWindowFrozen()).toBe(true);
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(true);
    setTablePaused(true);
    toggleWindowFreeze();
    // Still paused: the window waits for play to go on
    expect([rig.service.isFrozen(), isWindowFrozen()]).toEqual([true, false]);
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(false);
  });

  it('lets go of what a pause froze also where TrueScale was on as play went on', () => {
    const rig = shown();
    setTablePaused(true);
    const trueScale = vi.spyOn(rig.service, 'isTrueScale').mockReturnValue(true);
    setTablePaused(false);
    trueScale.mockReturnValue(false);
    expect([rig.service.isFrozen(), isWindowFrozen()]).toEqual([false, false]);
  });

  it('counts a pin of the GM\'s own during a pause as theirs', () => {
    const rig = shown();
    setTablePaused(true);
    // The glass's pin on the GM's map
    rig.service.unfreezeCamera();
    setWindowFrozen(true);
    expect([rig.service.isFrozen(), isWindowFrozen()]).toEqual([true, true]);
    setTablePaused(false);
    expect([rig.service.isFrozen(), isWindowFrozen()]).toEqual([true, true]);
    setWindowFrozen(false);
    setTablePaused(true);
    rig.service.dragPlayersTo('scene-a', 300, 300);
    setTablePaused(false);
    expect(isWindowFrozen()).toBe(true);
  });

  it('counts a frame the players glide to during a pause as the GM\'s', () => {
    const rig = shown();
    rig.settings.set('tableTv', { viewGlideMs: 400 });
    setTablePaused(true);
    rig.service.framePlayersOn('scene-a', 500, 600);
    expect(isWindowFrozen()).toBe(true);
    rig.frame(1000);
    setTablePaused(false);
    expect([rig.service.isFrozen(), isWindowFrozen()]).toEqual([true, true]);
  });

  it('keeps a pause\'s freeze the pause\'s while the scene is presented again', () => {
    const rig = shown();
    setTablePaused(true);
    rig.service.presentCanvas(rig.view, 'scene-a', 'scene-a.atlasmap');
    rig.service.presentCanvas(rig.createView({ centerX: 5, centerY: 5, scale: 1 }), 'scene-b', 'scene-b.atlasmap');
    expect(isWindowFrozen()).toBe(false);
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(false);
  });

  it('keeps a pause\'s freeze the pause\'s while players glide to where the GM went on the scene and shows it again', () => {
    const rig = shown();
    rig.settings.set('tableTv', { viewGlideMs: 400 });
    setTablePaused(true);
    rig.view.look({ centerX: 500, centerY: 600, scale: 1 });
    rig.service.presentCanvas(rig.view, 'scene-a', 'scene-a.atlasmap');
    expect(isWindowFrozen()).toBe(false);
    rig.frame(1000);
    expect(isWindowFrozen()).toBe(false);
    setTablePaused(false);
    expect(rig.service.isFrozen()).toBe(false);
  });

  it('forgets a pause\'s freeze with the window', () => {
    shown();
    tableControlsStore.setState({ online: true });
    setTablePaused(true);
    PlayerWindowService.getInstance()?.destroy();
    const again = shown();
    setWindowFrozen(true);
    setTablePaused(false);
    expect(again.service.isFrozen()).toBe(true);
  });
});
