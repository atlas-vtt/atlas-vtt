// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreatureIndex } from '../../../src/app/creatures/CreatureIndex';
import { resolveMeasurementSettings } from '../../../src/app/grid/measurementFormat';
import { movedThisTurn } from '../../../src/app/initiative/movedThisTurn';
import { tokenMovement } from '../../../src/app/pixi/token-renderer/tokenMovement';
import { tableControlsStore } from '../../../src/app/stores/tableControlsStore';
import { creatureVault, type CreatureVault } from '../../mocks/creatureVault';
import { installPointerEvents } from '../../helpers/pointerEvents';
import { carry, drag, endRigs, rig, type Rig } from './windowRig';

const GOBLIN = 'Bestiary/Goblin.md';
/** The limit as the GM switches it on, for the party's tokens on the window. */
const LIMITED = { playersMoveTokens: true, limitMoves: true };

describe('the limit on movement on the player window', () => {
  let vault: CreatureVault;

  beforeEach(() => {
    installPointerEvents();
    tableControlsStore.setState({ paused: false });
    vault = creatureVault();
    vault.frontmatter[GOBLIN]!.speed = '10 ft.';
  });
  afterEach(() => {
    endRigs();
    CreatureIndex.release(vault.app);
    Reflect.deleteProperty(window, 'FantasyStatblocks');
    vi.unstubAllGlobals();
  });

  /** A fight of the ogre, at column 1, and the bear, whose speeds come from the canvas's own reader of statblocks. */
  function fight(): Rig {
    const r = rig(true, tokenMovement(vault.app, () => ({ steps: [], countPerTurn: false }), () => resolveMeasurementSettings(undefined, r.table.store.getState().grid)));
    r.edit((draft) => {
      draft.initiative = { isActive: true, round: 1, entries: [{ id: 'e1', tokenId: 'ogre', isActive: true }, { id: 'e2', tokenId: 'bear', isActive: false }] } as never;
    });
    return r;
  }
  const linked = (r: Rig, id: string): void => r.edit((draft) => { draft.objects.tokens[id]!.statblockPath = GOBLIN; });
  const read = (): Promise<void> => vi.waitFor(() => expect(CreatureIndex.forApp(vault.app).get(GOBLIN)).toBeTruthy());

  it('holds from a token\'s first drag, its statblock read when the GM switches the limit on', async () => {
    const r = fight();
    linked(r, 'ogre');
    r.settings.set('localPlayerView', LIMITED);
    await read();
    drag(r, [105, 105], [525, 105]);
    expect(r.place('ogre')).toEqual([245, 105]);
  });

  it('holds from the first drag of a scene presented later, and of a token linked to its statblock while it shows', async () => {
    const presented = fight();
    linked(presented, 'ogre');
    presented.moves.releaseSource();
    presented.settings.set('localPlayerView', LIMITED);
    expect(CreatureIndex.forApp(vault.app).get(GOBLIN)).toBeUndefined();
    presented.moves.present();
    await read();
    drag(presented, [105, 105], [525, 105]);
    expect(presented.place('ogre')).toEqual([245, 105]);
    endRigs();
    CreatureIndex.release(vault.app);

    const shown = fight();
    shown.settings.set('localPlayerView', LIMITED);
    linked(shown, 'ogre');
    await read();
    drag(shown, [105, 105], [525, 105]);
    expect(shown.place('ogre')).toEqual([245, 105]);
  });

  it('holds for one that follows, whose statblock nobody took by hand', async () => {
    const r = fight();
    r.edit((draft) => {
      Object.assign(draft.objects.tokens.ogre!, { speed: 60 });
      // The GM's own: no finger can take it
      Object.assign(draft.objects.tokens.bear!, { x: 35, y: 105, follows: 'ogre', side: undefined, statblockPath: GOBLIN });
    });
    r.settings.set('localPlayerView', LIMITED);
    await read();
    drag(r, [105, 105], [525, 105]);
    expect(r.place('ogre')).toEqual([525, 105]);
    expect(r.place('bear')).toEqual([175, 105]);
  });

  it('asks for no statblock with the frames of a drag, and for one linked meanwhile once it has ended', () => {
    const prepare = vi.fn();
    const r = rig(true, { rules: () => ({ steps: [], countPerTurn: false }), speedOf: () => 60, prepare });
    r.settings.set('localPlayerView', LIMITED);
    carry(r, [105, 105], [245, 105]);
    prepare.mockClear();
    r.point('pointermove', 315, 175);
    linked(r, 'bear');
    expect(prepare).not.toHaveBeenCalled();
    r.point('pointerup', 315, 175);
    expect(prepare).toHaveBeenCalled();
  });

  it('counts for a token that follows only the way its own finger took it, when all fingers let go at once', () => {
    const r = fight();
    r.edit((draft) => {
      Object.assign(draft.objects.tokens.ogre!, { speed: 120 });
      Object.assign(draft.objects.tokens.bear!, { x: 35, y: 105, follows: 'ogre', speed: 120 });
    });
    r.settings.set('localPlayerView', LIMITED);
    carry(r, [35, 105], [35, 385], { pointerId: 1 });
    carry(r, [105, 105], [455, 105], { pointerId: 2 });
    r.moves.hold();
    expect([r.place('ogre'), r.place('bear')]).toEqual([[455, 105], [35, 385]]);
    const state = r.table.store.getState() as unknown as Parameters<typeof movedThisTurn>[0];
    expect([movedThisTurn(state, 'ogre'), movedThisTurn(state, 'bear')]).toEqual([25, 20]);
  });
});
