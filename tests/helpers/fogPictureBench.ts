import '../setup/obsidianDom';
import { Container, RenderTexture, Sprite, Texture, type WebGLRenderer } from 'pixi.js';
import { FogCoverageCache } from '../../src/app/fog/FogCoverageCache';
import type { FogEdge } from '../../src/app/fog/fogEdge';
import { FogPicture, type FogPictureDeps } from '../../src/app/pixi/fog/FogPicture';
import { createTestRenderer } from '../../src/app/pixi/lighting/engine/__tests__/gpuTestUtils';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import type { FogOperation } from '../../src/app/types/fogTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { destroyTree } from '../../src/app/pixi/utils/destroyTree';

/** The side of the target a bench renders to. */
export const BENCH_SIZE = 128;

/** A square of the world a bench's camera shows on its whole target. */
export interface BenchCamera {
  readonly x: number;
  readonly y: number;
  readonly side: number;
}

export interface FogPictureBench {
  readonly picture: FogPicture;
  readonly store: ViewAtlasStore;
  readonly renderer: WebGLRenderer;
  /** Gives the scene `fog`, as an edit of the fog it has (`drawCommitted(true)`), which fades where it can. */
  edit(fog: Record<string, FogOperation>): void;
  /** Every pixel's red, green, blue and alpha: the fog over a white map, through `camera`. */
  pixels(camera: BenchCamera): Uint8ClampedArray;
  destroy(): void;
}

export interface FogPictureBenchOptions {
  readonly map: { readonly width: number; readonly height: number };
  readonly fog: Record<string, FogOperation>;
  readonly edge: FogEdge;
  readonly canvasBudget?: FogPictureDeps['canvasBudget'];
  /** Whether the canvas shows the GM's view; the players' without it. */
  readonly gm?: boolean;
  readonly pictures?: FogPictureDeps['pictures'];
}

type FogPictureApp = FogPictureDeps['app'];

/** One fog picture of a map, alone on a renderer of its own, the map white beneath it. */
export async function fogPictureBench({ map, fog, edge, canvasBudget, gm = false, pictures }: FogPictureBenchOptions): Promise<FogPictureBench> {
  const renderer = await createTestRenderer(BENCH_SIZE);
  const view = new Container();
  const floor = new Sprite(Texture.WHITE);
  floor.setSize(map.width, map.height);
  view.addChild(floor);
  const target = RenderTexture.create({ width: BENCH_SIZE, height: BENCH_SIZE });
  const store = createViewAtlasStore(createInMemoryApp().app, 'fog-picture-bench');
  store.getState().setPersistenceEnabled(false);
  store.setState((state) => ({ objects: { ...state.objects, fog }, mapPath: 'maps/a.atlasmap', isMapLoading: false, isGMView: gm, isPlayerView: !gm }));
  const picture = new FogPicture({
    layer: view,
    app: { renderer, canvas: renderer.canvas } as unknown as FogPictureApp,
    store,
    mapRect: () => ({ x: 0, y: 0, width: map.width, height: map.height }),
    coverage: new FogCoverageCache(),
    showsPlayers: () => !gm,
    ...(canvasBudget && { canvasBudget }),
    ...(pictures && { pictures }),
  });
  picture.sprite.visible = true;
  picture.setEdge(edge);
  return {
    picture,
    store,
    renderer,
    edit(next: Record<string, FogOperation>): void {
      store.setState((state) => ({ objects: { ...state.objects, fog: next } }));
      picture.drawCommitted(true);
    },
    pixels({ x, y, side }: BenchCamera): Uint8ClampedArray {
      const zoom = BENCH_SIZE / side;
      view.scale.set(zoom);
      view.position.set(-x * zoom, -y * zoom);
      renderer.render({ container: view, target, clear: true, clearColor: [0, 0, 0, 1] });
      return renderer.extract.pixels({ target }).pixels;
    },
    destroy(): void {
      picture.destroy();
      target.destroy(true);
      destroyTree(view);
      renderer.destroy();
    },
  };
}
