// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapView } from '../../../src/app/online/gm/mapView';
import { playerMoveScene } from '../../../src/app/playerMoves/moveScene';
import { SCENE_DIP_MS } from '../../../src/app/services/playerSceneFade';
import { PlayerWindowService } from '../../../src/app/services/PlayerWindowService';
import { setTableCurtain } from '../../../src/app/services/tableControls';
import { runUntracked } from '../../../src/app/stores/history';
import { tableControlsStore } from '../../../src/app/stores/tableControlsStore';
import { installPointerEvents } from '../../helpers/pointerEvents';
import { openPlayerWindowRig, type PlayerWindowRig } from '../../helpers/playerWindowRig';
import { STORE_FACTORY, table as realTable, type StoreFactory, type Table } from '../online/gm/realStore';

vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn(), showNoticeWithAction: vi.fn() }));

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

interface MovingRig extends PlayerWindowRig {
  readonly table: Table;
  /** A pointer event at a point of the map as the window shows it around (105, 105), or around `centre`. */
  point(type: string, x: number, y: number, centre?: [number, number]): void;
  ogre(): number[];
}

/** The window's 1280 × 720 are frozen around the ogre (105, 105) at the map's own size, while the GM looks at (900, 900). */
function frozenOnTheOgre(): MovingRig {
  const rig = openPlayerWindowRig();
  const table = realTable(createViewAtlasStore);
  runUntracked(table.store, () => table.store.setState((draft) => {
    (draft as unknown as { mapPath: string }).mapPath = 'Scenes/Cave.atlasmap';
    draft.objects.tokens.ogre!.side = 'players';
  }));
  rig.settings.set('localPlayerView', { playersMoveTokens: true });
  rig.view.moves = playerMoveScene({
    atlasStore: table.store,
    renderer: {
      getGridOptions: () => ({ size: 70 }), getMapRect: () => ({ x: 0, y: 0, width: 2000, height: 1500 }),
      getTokenRenderer: () => null, getMeasureRenderer: () => null, getLightingController: () => null,
      playerRollTokens: (_map: string, ids: readonly string[]) => new Map(ids.map((id) => [id, {}])),
    },
  } as unknown as MapView)!;
  rig.view.look({ centerX: 105, centerY: 105, scale: 1 });
  rig.service.presentCanvas(rig.view, 'scene-a', 'scene-a.atlasmap');
  rig.frame(0);
  rig.service.freezeCamera();
  rig.view.look({ centerX: 900, centerY: 900, scale: 1 });
  rig.frame(20);
  const doc = rig.service.getWindow()!.document;
  const canvas = doc.getElementById('atlas-player-canvas')!;
  return {
    ...rig, table,
    point: (type, x, y, [centreX, centreY] = [105, 105]) => {
      const { scale } = rig.view.rendered.at(-1)!;
      const { innerWidth, innerHeight } = canvas.win;
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerType: 'touch', clientX: (x - centreX) * scale + innerWidth / 2, clientY: (y - centreY) * scale + innerHeight / 2 }));
    },
    ogre: () => [table.store.getState().objects.tokens.ogre!.x, table.store.getState().objects.tokens.ogre!.y],
  };
}

/** A finger carries the ogre to (245, 175) and stays on the glass. */
function carried(): MovingRig {
  const rig = frozenOnTheOgre();
  rig.point('pointerdown', 105, 105);
  rig.point('pointermove', 245, 175);
  expect(rig.ogre().map(Math.round)).toEqual([245, 175]);
  return rig;
}

describe('a token carried on the player window when what players see goes', () => {
  beforeEach(() => installPointerEvents());
  afterEach(() => {
    PlayerWindowService.getInstance()?.destroy();
    tableControlsStore.setState({ curtain: false, paused: false, playMode: 'table', online: false });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const goes: readonly [string, (rig: MovingRig) => void][] = [
    ['follows the GM again through a dip', (rig) => rig.service.unfreezeCamera()],
    ['follows the GM again at once', (rig) => {
      rig.settings.set('tableTv', { viewGlideMs: 0 });
      rig.service.unfreezeCamera();
    }],
    ['is framed elsewhere at once', (rig) => {
      rig.settings.set('tableTv', { viewGlideMs: 0 });
      rig.service.playersToCamera('scene-a', { centerX: 900, centerY: 900, scale: 1 });
    }],
    ['glides elsewhere', (rig) => {
      rig.settings.set('tableTv', { viewGlideMs: 400 });
      rig.service.playersToCamera('scene-a', { centerX: 900, centerY: 900, scale: 1 });
    }],
    ['goes behind the curtain', () => setTableCurtain(true)],
    ['shows the TV\'s set-up', (rig) => rig.service.showSetup({ kind: 'up' } as never)],
  ];
  it.each(goes)('is put down where it is as the window %s', (_what, act) => {
    const rig = carried();
    act(rig);
    expect([rig.ogre(), rig.table.store.getState().heldTokens]).toEqual([[245, 175], {}]);
    rig.point('pointermove', 255, 185);
    rig.frame(40);
    rig.point('pointermove', 265, 195);
    rig.point('pointerup', 265, 195);
    expect(rig.ogre()).toEqual([245, 175]);
    expect(rig.table.history.getState().pastStates).toHaveLength(1);
  });

  it('is found by no press until the dip has shown the GM\'s view', () => {
    const rig = frozenOnTheOgre();
    rig.view.look({ centerX: 200, centerY: 105, scale: 1 });
    rig.service.unfreezeCamera();
    const drag = (): void => {
      rig.point('pointerdown', 105, 105, [200, 105]);
      rig.point('pointermove', 245, 175, [200, 105]);
      rig.point('pointerup', 245, 175, [200, 105]);
    };
    drag();
    expect(rig.ogre()).toEqual([105, 105]);
    rig.frame(20 + SCENE_DIP_MS);
    drag();
    expect(rig.ogre()).toEqual([245, 175]);
  });
});
