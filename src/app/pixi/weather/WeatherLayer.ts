import { Buffer, BufferUsage, Container, Geometry, Mesh, type Shader, type Ticker } from 'pixi.js';
import type { SceneWeather, WeatherKind } from '../../lighting/sceneWeather';
import type { ViewState } from '../../types/viewState';
import type { WorldBox } from '../liquids/LiquidMesh';
import { MAP_LAYER_Z } from '../mapLayerOrder';
import type { PixelRect } from '../mosaicCanvas/pyramid';
import type { MapVideoMode } from '../mosaicCanvas/video/mapVideoPlayback';
import { frameTime } from '../utils/animationFrames';
import { destroyTree } from '../utils/destroyTree';
import { DriftTrack, loopTime, MapMotionClock, type MapPlayer } from '../utils/mapMotion';
import { createGlowMask, glowsByItself, type GlowMask } from './weatherGlow';
import { SoftWeatherCache, type SoftWeatherCacheHost, type SoftWeatherSource } from './SoftWeatherCache';
import { weatherVelocities, windVector } from './weatherMotion';
import { createWeatherShader, type WeatherDetail, type WeatherUniforms } from './weatherShader';

type WeatherState = Pick<ViewState, 'weather' | 'grid' | 'lighting'>;

export interface WeatherLayerDeps {
  store: { getState(): WeatherState; subscribe(listener: (state: WeatherState) => void): () => void };
  ticker: Ticker;
  /** Asks for a render: the render scheduler cannot see a shader's clock move. */
  requestRender: () => void;
  /** Whether anything of a world box may be seen now, on the canvas or in the player window. */
  inView: (box: WorldBox) => boolean;
  /** False on a renderer without WebGL: no weather is drawn. */
  drawable: boolean;
  /** How many frames a second the weather may move at now (the quality's; 0 holds the moment shown). */
  fps: () => number;
  /** How much of its look the weather draws (`WeatherDetail`), by quality alone. */
  detail: () => WeatherDetail;
  /** The time of the display frame (ms); unset, the ticker's, which every animation of the map shares (`frameTime`). */
  now?: () => number;
  /** Enables half-resolution offscreen caching for soft weather (`mist`, `clouds`). */
  cache?: SoftWeatherCacheHost;
}

/** The map the weather lies over: where it is drawn, and a word when that changes. */
export interface WeatherGround {
  readonly worldRect: PixelRect | null;
  onChange(listener: () => void): () => void;
}

interface Drawn {
  kind: WeatherKind;
  mesh: Mesh<Geometry, Shader>;
  uniforms: WeatherUniforms;
}

/**
 * The scene's weather (`SceneWeather`) over the map: one mesh as large as the map, its shader
 * drawing the kind's particles and banks from uniforms alone, so a change of wind or density shows
 * on the next frame and costs nothing. Played by the map video's rules (`MapMotionClock`): `play`
 * moves it at the quality's frames a second while the map is in view, `pause` holds the moment
 * shown, `poster` (maps not animated, reduced motion) shows second 0. A scene without weather, or
 * with none of it (density 0), has no mesh and asks the ticker nothing.
 */
export class WeatherLayer implements MapPlayer {
  readonly container = new Container({ label: 'weather', eventMode: 'none', interactiveChildren: false });
  private readonly geometry = new Geometry({
    attributes: { aPosition: { buffer: new Buffer({ data: new Float32Array(8), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST }), format: 'float32x2' } },
    indexBuffer: new Buffer({ data: new Uint32Array([0, 1, 2, 0, 2, 3]), usage: BufferUsage.INDEX }),
  });
  private drawn: Drawn | null = null;
  private cache: SoftWeatherCache | null = null;
  private version = 0;
  private weather: SceneWeather | null = null;
  private cell = 0;
  private lighting: WeatherState['lighting'] | null = null;
  private glowMask: GlowMask | null = null;
  private rect: PixelRect | null = null;
  private detail: WeatherDetail;
  private readonly clock = new MapMotionClock();
  private track = new DriftTrack(4);
  private readonly drifts = new Float32Array(8);
  private ticking = false;
  private destroyed = false;
  private stopGround: () => void = () => undefined;
  private readonly unsubscribe: () => void;
  private readonly now: () => number;

  constructor(private readonly deps: WeatherLayerDeps) {
    this.now = deps.now ?? ((): number => frameTime(deps.ticker));
    this.detail = deps.detail();
    if (deps.drawable && deps.cache) {
      this.cache = new SoftWeatherCache(deps.cache, () => this.cacheSource());
      this.container.addChild(this.cache.sprite);
      this.container.onRender = (renderer): void => {
        const source = this.cacheSource();
        if (source && this.drawn) this.cache?.apply(renderer, this.drawn.mesh, source);
      };
    }
    this.unsubscribe = deps.store.subscribe((state) => this.sync(state));
    this.sync(deps.store.getState());
  }

  /** Whether the weather is drawn now; for tests. */
  get shown(): boolean {
    return this.drawn !== null;
  }

  /** Whether the view's ticker is asked now; for tests. */
  get playing(): boolean {
    return this.ticking;
  }

  /** Lays the weather over `ground` from now on, as large as it is drawn. */
  cover(ground: WeatherGround): void {
    this.stopGround();
    this.stopGround = ground.onChange(() => this.place(ground.worldRect));
    this.place(ground.worldRect);
  }

  setMode(mode: MapVideoMode): void {
    if (this.destroyed || !this.clock.setMode(mode) || !this.drawn) return;
    this.showTime(this.clock.seconds);
    this.deps.requestRender();
  }

  /** Shows second 0 for one picture of the scene (a thumbnail); returns what puts the moment shown back. */
  stillFor(): () => void {
    this.showTime(0);
    return (): void => this.showTime(this.clock.seconds);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubscribe();
    this.stopGround();
    this.clear();
    this.cache?.destroy();
    this.cache = null;
    this.listen();
    this.geometry.destroy(true);
    this.container.filters = null;
    this.glowMask?.filter.destroy();
    destroyTree(this.container);
  }

  private sync(state: WeatherState): void {
    const cell = state.grid?.size ?? 0;
    if (this.destroyed || (state.weather === this.weather && cell === this.cell && state.lighting === this.lighting)) return;
    this.weather = state.weather;
    this.cell = cell;
    this.lighting = state.lighting;
    this.draw();
  }

  private place(rect: PixelRect | null): void {
    this.rect = rect && rect.width > 0 && rect.height > 0 ? { ...rect } : null;
    if (this.rect) {
      const { x, y, width, height } = this.rect;
      this.geometry.getBuffer('aPosition').data = new Float32Array([x, y, x + width, y, x + width, y + height, x, y + height]);
    }
    this.draw();
  }

  /** Draws the weather as the scene has it now, or takes it away; asks for the frame that shows it. */
  private draw(): void {
    const weather = this.weather;
    const wanted = this.deps.drawable && weather !== null && weather.density > 0 && this.cell > 0 && Number.isFinite(this.cell) && this.rect !== null;
    if (!wanted) {
      if (this.clear()) this.deps.requestRender();
      this.listen();
      return;
    }
    if (this.drawn?.kind !== weather.kind) {
      this.clear();
      const { shader, uniforms } = createWeatherShader(weather.kind);
      const mesh = new Mesh({ geometry: this.geometry, shader, label: 'weather' });
      mesh.eventMode = 'none';
      this.container.addChild(mesh);
      this.drawn = { kind: weather.kind, mesh, uniforms };
      // Another kind's patterns are not the old ones moving on: they start where a new weather's would.
      this.track = new DriftTrack(4);
    }
    this.stand(weather.kind);
    const { uniforms } = this.drawn;
    const wind = windVector(weather.direction);
    uniforms.uWind.set([wind.x, wind.y]);
    uniforms.uSpeed = weather.speed;
    uniforms.uDensity = weather.density;
    uniforms.uCell = this.cell;
    uniforms.uDetail = this.detail;
    this.version++;
    this.showTime(this.clock.seconds);
    this.listen();
    this.deps.requestRender();
  }

  /**
   * Puts the layer where its kind stands: under the lighting, or above it for what glows by
   * itself, kept to the ground the lighting's picture shows while the scene is lit (`createGlowMask`).
   */
  private stand(kind: WeatherKind): void {
    const glows = glowsByItself(kind);
    this.container.zIndex = glows ? MAP_LAYER_Z.weatherGlow : MAP_LAYER_Z.weather;
    if (!glows || !this.lighting?.enabled) {
      this.container.filters = null;
      return;
    }
    this.glowMask ??= createGlowMask();
    this.glowMask.setUnexplored(this.lighting.unexploredColor);
    this.container.filters = [this.glowMask.filter];
  }

  /** Shows the weather `seconds` into its motion, its drifts gone on from where they stood at any change of wind. */
  private showTime(seconds: number): void {
    if (!this.drawn || !this.weather) return;
    const { uniforms } = this.drawn;
    const velocities = weatherVelocities(this.weather);
    this.track.at(velocities, seconds, this.drifts);
    uniforms.uDriftA.set(this.drifts.subarray(0, 4));
    uniforms.uDriftB.set(this.drifts.subarray(4, 8));
    uniforms.uFlowA.set(velocities.slice(0, 4));
    uniforms.uFlowB.set(velocities.slice(4, 8));
    uniforms.uTime = loopTime(seconds);
    this.version++;
  }

  /** Takes the mesh away; true when there was one. */
  private clear(): boolean {
    const drawn = this.drawn;
    if (!drawn) return false;
    this.drawn = null;
    this.cache?.release();
    const shader = drawn.mesh.shader;
    drawn.mesh.destroy();
    shader?.destroy();
    return true;
  }

  private cacheSource(): SoftWeatherSource | null {
    const shader = this.drawn?.mesh.shader;
    if (!this.drawn || !shader || !this.rect) return null;
    return {
      kind: this.drawn.kind,
      shader,
      uniforms: this.drawn.uniforms,
      rect: this.rect,
      cell: this.cell,
      version: this.version,
    };
  }

  /** The ticker is asked while the weather is drawn, and at no other time. */
  private listen(): void {
    const wanted = !this.destroyed && this.drawn !== null;
    if (wanted === this.ticking) return;
    this.ticking = wanted;
    if (wanted) this.deps.ticker.add(this.tick);
    else this.deps.ticker.remove(this.tick);
    this.clock.hold();
  }

  private inView(): boolean {
    const rect = this.rect;
    return rect !== null && this.deps.inView({ minX: rect.x, minY: rect.y, maxX: rect.x + rect.width, maxY: rect.y + rect.height });
  }

  private readonly tick = (): void => {
    const detail = this.deps.detail();
    if (detail !== this.detail && this.drawn) {
      this.detail = detail;
      this.drawn.uniforms.uDetail = detail;
      this.version++;
      this.deps.requestRender();
    }
    if (this.clock.mode !== 'play') return;
    if (!this.clock.tick(this.now(), this.deps.fps(), () => this.inView())) return;
    this.showTime(this.clock.seconds);
    this.deps.requestRender();
  };
}
