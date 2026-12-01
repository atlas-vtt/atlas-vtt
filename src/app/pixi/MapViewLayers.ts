import type { App } from 'obsidian';
import type { Application, Container } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { ViewAtlasStore } from '../storeFactory';
import { SettingsService } from '../services/SettingsService';
import { PlayerWindowService } from '../services/PlayerWindowService';
import { frameView } from '../services/playerFrameDemand';
import { playerWindowStore } from '../stores/playerWindowStore';
import { prefersReducedMotion } from '../utils/motion';
import { settingsLightingQuality } from './lighting/settingsLightingQuality';
import { createRoofHost } from './lighting/belowLevelsHost';
import { LIGHTING_Z_INDEX } from './lighting/LightingRenderer';
import { ROOF_Z_INDEX } from './lighting/levels/RoofLayer';
import { FloorGhost } from './levels/FloorGhost';
import { MapContentsFade } from './levels/MapContentsFade';
import type { LiquidLayer } from './liquids/LiquidLayer';
import { createViewLiquids, viewPlayback, type PlayersView, type ViewPlayback } from './liquids/viewLiquids';
import { MAP_LAYER_Z } from './mapLayerOrder';
import type { MosaicCanvas } from './mosaicCanvas/MosaicCanvas';
import type { MapVideoMode } from './mosaicCanvas/video/mapVideoPlayback';
import { watchMapVideoPlayback } from './mosaicCanvas/video/watchMapVideoPlayback';
import { hiddenFromPictures } from './picture/picture';
import type { PictureCapture } from './picture/PictureCapture';
import { lightingPicture, liquidsPicture, pinsPicture, playerFrameOnlyPicture, screenOverlaysPicture, tokensPicture, weatherPicture } from './picture/viewPictureParts';
import { addBeforeRender, BEFORE_RENDER_ORDER, requestRender } from './RenderScheduler';
import type { LightingController } from './lighting/LightingController';
import type { PinRenderer } from './PinRenderer';
import type { TokenRenderer } from './TokenRenderer';
import { cameraBox } from './utils/shownView';
import { ViewCuller } from './viewCulling/ViewCuller';
import { restClock } from './viewCulling/ViewRest';
import type { Box } from '../vision/polygonBounds';
import type { WeatherLayer } from './weather/WeatherLayer';
import { createViewWeather } from './weather/viewWeather';

export interface MapViewLayersDeps {
  /** The view's application; its renderer and ticker are missing until the stage is up. */
  app: () => Application;
  viewport: () => Viewport | null;
  canvas: () => HTMLCanvasElement;
  store: ViewAtlasStore;
  obsApp: App;
  pictures: Pick<PictureCapture, 'attach'>;
  /** The view's own layers that stay while a floor's map image is moved alone (`fadeContents`): the map image, the grid, the fog. */
  stays: (layer: Container) => boolean;
}

const boxOf = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }): Box => ({ minX: x, minY: y, maxX: x + width, maxY: y + height });

/** What moves and stands still with the map's animated parts (`MapVideoMode`). */
export interface MapPlayer {
  setMode(mode: MapVideoMode): void;
}

/**
 * The layers of a map view apart from the scene's renderers: each is made where the view first
 * needs it, put at its place (in the map by `MAP_LAYER_Z`, or over it in screen space), told whom
 * it shows to and the frame clock and play mode it moves by, and destroyed with the view in one fixed order.
 */
export class MapViewLayers {
  /** Water, lava and acid moving over the map image, right above it. */
  private liquids?: LiquidLayer;
  /** The scene's weather over the map, above the tokens, at the place its kind stands (`WeatherLayer`). */
  private weather?: WeatherLayer;
  /** Another floor's map, see-through, while the GM places the floor shown (`showFloorGhost`). */
  private floorGhost: FloorGhost | null = null;
  /** What stands on the map, faded while a floor's map image is moved alone (`fadeContents`). */
  private contentsFade: MapContentsFade | null = null;
  /** How the map's animated parts play now: a player that joins later starts with it. */
  private mode: MapVideoMode = 'pause';
  private readonly players = new Set<MapPlayer>();
  /** Screen-space overlays that exist only for the GM, such as tool previews. */
  private readonly screenOverlays = new Set<Container>();
  /** Layers of the map that only the players' frame shows (`addPlayerFrameLayer`). */
  private readonly playerFrameOnly = new Set<Container>();
  /** Draws only what the view's pictures may show of its tokens, pins and light markers; made once the stage is up. */
  private culler: ViewCuller | null = null;
  /** What stops the culler: its hook before each render, and each kind it decides for. */
  private readonly stopCulling: Array<() => void> = [];

  constructor(private readonly deps: MapViewLayersDeps) {
    deps.pictures.attach('screenOverlays', screenOverlaysPicture(this.screenOverlays));
    deps.pictures.attach('playerFrameOnly', playerFrameOnlyPicture(this.playerFrameOnly));
  }

  /**
   * Puts the liquid surfaces right above `mapImage`, beneath the grid and everything the lighting
   * lights after the map, and the weather over it. By zIndex: the grid inserts itself right above the map image.
   */
  placeOnMap(mapImage: MosaicCanvas): void {
    const app = this.deps.app();
    const viewport = this.deps.viewport();
    if (!app?.renderer || !app.ticker || !viewport) return;
    this.liquids ??= createViewLiquids(app, viewport, this.deps.store, this.quality(), () => this.playersView());
    this.deps.pictures.attach('liquids', liquidsPicture(this.liquids));
    this.liquids.container.zIndex = MAP_LAYER_Z.liquids;
    viewport.addChildAt(this.liquids.container, viewport.getChildIndex(mapImage.layer) + 1);
    if (!this.weather) {
      this.weather = createViewWeather(app, viewport, this.deps.store, this.quality(), () => this.playersView());
      this.deps.pictures.attach('weather', weatherPicture(this.weather));
      this.playWithMap(this.weather);
    }
    this.weather.cover(mapImage);
    viewport.addChild(this.weather.container);
  }

  /** How what moves on this view's map by the liquids' rules is played (the effects of measured areas); null before the stage is up. */
  playback(): ViewPlayback | null {
    const app = this.deps.app();
    const viewport = this.deps.viewport();
    if (!app?.renderer || !app.ticker || !viewport) return null;
    return viewPlayback(app, viewport, this.deps.store, this.quality(), () => this.playersView());
  }

  /** Plays `players` with the map from now on, each starting with the mode the map plays in now. */
  playWithMap(...players: MapPlayer[]): void {
    for (const player of players) {
      this.players.add(player);
      player.setMode(this.mode);
    }
  }

  /** Plays the map image's animated map and the liquids on it while someone sees them; returns the function that stops. */
  watchPlayback(mapImage: MosaicCanvas): () => void {
    const app = this.deps.app();
    if (!app?.renderer) return () => undefined;
    const settings = SettingsService.forApp(this.deps.obsApp);
    const store = this.deps.store;
    return watchMapVideoPlayback({
      map: {
        setVideoMode: (mode): void => {
          mapImage.setVideoMode(mode);
          this.liquids?.setMode(mode);
          // The effects of measured areas move and stand still with the map: one rule for all that moves on it.
          this.mode = mode;
          for (const player of this.players) player.setMode(mode);
        },
      },
      canvas: app.canvas,
      renderer: app.renderer,
      scene: {
        getState: () => store.getState(),
        subscribe: (listener) => store.subscribe((state) => state.isMapLoading || !state.mapLoaded, listener),
      },
      players: {
        shown: () => PlayerWindowService.getInstance()?.mirrors(store) ?? false,
        subscribe: (listener) => playerWindowStore.subscribe(listener),
      },
      animate: settings ? { get: () => settings.get('animateMaps'), onChange: (listener) => settings.onChange(listener) } : null,
    });
  }

  /** The tokens: in every picture as `tokensPicture` says, drawn only where one of them may show them. */
  showTokens(tokens: TokenRenderer): void {
    this.deps.pictures.attach('tokens', tokensPicture(tokens));
    this.cull((culler) => tokens.boxes.cullWith(culler));
  }

  /** The pins and their names: on the GM's canvas, drawn only where its camera may show them. */
  showPins(pins: PinRenderer): void {
    this.deps.pictures.attach('pins', pinsPicture(pins));
    this.cull((culler) => pins.marks.cullWith(culler));
  }

  /** The lighting in the pictures, and the light markers on the GM's canvas, drawn only where its camera may show them. */
  showLighting(lighting: LightingController): void {
    this.deps.pictures.attach('lighting', lightingPicture(lighting));
    this.cull((culler) => lighting.lightMarkers.marks.cullWith(culler));
  }

  /** Draws level `levelId`'s map see-through over the floor the view shows, at `alpha`; null takes it away. */
  showFloorGhost(levelId: string | null, alpha?: number): void {
    const viewport = this.deps.viewport();
    const app = this.deps.app();
    if (levelId === null) {
      this.floorGhost?.show(null);
      return;
    }
    if (!viewport || !app) return;
    if (!this.floorGhost) {
      const ghost = this.floorGhost = new FloorGhost({
        createMapImage: () => createRoofHost(this.deps.obsApp, app, viewport).createMapImage(),
        viewport,
        store: this.deps.store,
        requestRender: () => requestRender(app),
      });
      this.deps.pictures.attach('floorGhost', hiddenFromPictures(() => [ghost.layer]));
    }
    this.floorGhost.show(levelId);
    if (alpha !== undefined) this.floorGhost.setAlpha(alpha);
  }

  /** Fades what stands on the map out (`out`) while a floor's map image is moved alone, and in again once it is drawn as the scene has it. */
  fadeContents(out: boolean): void {
    if (out) this.makeContentsFade()?.out();
    else this.contentsFade?.in();
  }

  /** Shows `overlay` above the map in screen space and never in the player view. Returns the function that removes it again. */
  addScreenOverlay(overlay: Container): () => void {
    this.deps.app().stage.addChild(overlay);
    this.screenOverlays.add(overlay);
    if (this.deps.store.getState().tableMode) overlay.renderable = false;
    return () => {
      this.screenOverlays.delete(overlay);
      overlay.parent?.removeChild(overlay);
    };
  }

  /** Draws the GM's screen overlays, or leaves them out while the canvas is the players' picture (table mode). */
  showScreenOverlays(shown: boolean): void {
    for (const overlay of this.screenOverlays) overlay.renderable = shown;
  }

  /**
   * Puts `layer` into the map (world space, its own `zIndex`) where only the players' frame shows it: the
   * player window draws it, the GM's canvas and the scene's pictures never do. For what the GM sees
   * another way already, as the players' measurements Atlas Online draws over the GM's canvas. `changed`
   * asks for a render while a player window mirrors this view, so it takes what the layer shows now;
   * `remove` takes it out again.
   */
  addPlayerFrameLayer(layer: Container): { changed(): void; remove(): void } {
    layer.visible = false;
    this.deps.viewport()?.addChild(layer);
    this.playerFrameOnly.add(layer);
    return {
      // Only a player window that mirrors this view needs the frame: the GM's own canvas shows nothing of the layer.
      changed: () => {
        if (PlayerWindowService.getInstance()?.mirrors(this.deps.store) === true) requestRender(this.deps.app());
      },
      remove: () => {
        this.playerFrameOnly.delete(layer);
        layer.parent?.removeChild(layer);
      },
    };
  }

  destroy(): void {
    for (const stop of this.stopCulling.splice(0)) stop();
    this.culler = null;
    this.contentsFade?.destroy();
    this.contentsFade = null;
    this.floorGhost?.destroy();
    this.floorGhost = null;
    this.liquids?.destroy();
    delete this.liquids;
    this.weather?.destroy();
    delete this.weather;
  }

  private makeContentsFade(): MapContentsFade | null {
    const viewport = this.deps.viewport();
    if (!viewport) return null;
    this.contentsFade ??= new MapContentsFade({
      viewport,
      // The lighting, the roof and the fog stay: players see through the same stage, and must never see what they hide.
      keeps: (layer) =>
        this.deps.stays(layer) ||
        layer === this.floorGhost?.layer ||
        layer.zIndex === LIGHTING_Z_INDEX ||
        layer.zIndex === ROOF_Z_INDEX,
      requestRender: () => requestRender(this.deps.app()),
      reducedMotion: () => prefersReducedMotion(this.deps.canvas()),
    });
    return this.contentsFade;
  }

  /** Lets the view's culler decide for a kind of item (`track`); before the stage is up, every item stays drawn. */
  private cull(track: (culler: ViewCuller) => () => void): void {
    const app = this.deps.app();
    const viewport = this.deps.viewport();
    if (!app?.renderer || !viewport) return;
    if (!this.culler) {
      const culler = this.culler = new ViewCuller(() => ({ camera: cameraBox(viewport), players: this.playersBox() }), restClock(() => requestRender(app)));
      this.stopCulling.push(addBeforeRender(app, () => culler.refresh(), BEFORE_RENDER_ORDER.culling), () => culler.destroy());
      this.deps.pictures.attach('culling', { showFor: (picture) => culler.showFor(picture.view && boxOf(picture.view.rect)) });
    }
    this.stopCulling.push(track(this.culler));
  }

  /** The world the player window frames while it shows this view live. */
  private playersBox(): Box | null {
    const players = this.playersView();
    return players && { minX: players.view.left, minY: players.view.top, maxX: players.view.right, maxY: players.view.bottom };
  }

  private quality(): ReturnType<typeof settingsLightingQuality> {
    return settingsLightingQuality(SettingsService.forApp(this.deps.obsApp));
  }

  /** What the player window shows of this view while it shows it live: what moves only while seen moves for it too. */
  private playersView(): PlayersView | null {
    const frame = PlayerWindowService.getInstance()?.liveFrameOf(this.deps.store);
    if (!frame) return null;
    const { rect } = frameView(frame);
    return { view: { left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height }, scale: frame.scale };
  }
}
