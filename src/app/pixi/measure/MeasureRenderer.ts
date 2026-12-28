import { openShapeOf } from '../utils/openShape';
import type { Container } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { StoreApi } from 'zustand/vanilla';
import { resolveMeasurementSettings, type MeasurementSettings } from '../../grid/measurementFormat';
import { isTextEntryTarget } from '../../keyboard/textEntry';
import { levelObjects } from '../../levels/levelObjects';
import type { AreaMap } from '../../measure/areaOnMap';
import { rimSpots } from '../../measure/handleSpots';
import { measureList } from '../../measure/keptMeasures';
import type { KeptMeasure } from '../../measure/measureTypes';
import type { HeightAt } from '../../measure/tokenHeight';
import type { ShownPlaces } from '../../lighting/shownPlaces';
import type { MeasuresSlice } from '../../stores/measuresSlice';
import { isHistoryTravelling } from '../../stores/history';
import type { ViewState } from '../../types/viewState';
import type { Point } from '../../types/visionTypes';
import type { TokenSeen } from '../../vision/measureOrigin';
import type { MapBounds } from '../../vision/visibility';
import { MeasurePartsVisibility, type MeasurePlayersView } from '../measurePartsVisibility';
import type { LayerVisibility } from '../playerSafeFrame';
import type { ViewPlayback } from '../liquids/viewLiquids';
import { cssColorToHexNumber, getObsidianAccentColor } from '../utils/colorUtils';
import { watchCanvasTheme } from '../utils/canvasBadgeColors';
import { watchSquareCorners } from '../utils/squareCorners';
import { viewportDocument } from '../utils/viewportDocument';
import type { MeasureLook } from './DrawnMeasure';
import { AreaEffects } from './effects/AreaEffects';
import { LiveMeasuring, type MeasureGrid } from './LiveMeasuring';
import type { MeasureHandlePlace, MeasurePointerHandlers } from './measureHandle';
import { MeasureHandleInteraction, type MeasureHandleStore } from './MeasureHandleInteraction';
import { MeasureInput } from './MeasureInput';
import { MeasureLayer } from './MeasureLayer';
import { MeasuredScene } from './MeasuredScene';
import { showMeasuresFullNotice } from './measureNotices';
import { PointedMeasures } from './PointedMeasures';
import { MeasurementsSource, type LiveMeasure } from './measurements';
import { RangeMarks, type RangeSources } from './RangeMarks';

export { MEASURE_FADE_MS, type MeasureGrid } from './LiveMeasuring';

type MeasureState = Pick<ViewState, 'activeTool' | 'heldRulerFrom' | 'grid' | 'objects' | 'levels' | 'viewedLevel' | 'measureTool' | 'mapPath' | 'selectedIds' | 'tokenSettings' | 'lighting' | 'isMapLoading' | CoversMap> & Pick<MeasuresSlice, 'addMeasure'>
  & ReturnType<MeasureHandleStore['getState']>;

/** What the measure tool reads of its view's state, and what it writes: a measurement to keep, and what the handles of the kept ones change. */
export type MeasureStore = Pick<StoreApi<MeasureState>, 'getState' | 'subscribe'>;

/** The scene and level a view shows. */
const sceneKey = ({ mapPath, viewedLevel }: Pick<MeasureState, 'mapPath' | 'viewedLevel'>): string => `${mapPath ?? ''}\u0000${viewedLevel ?? ''}`;

const sameList = (a: readonly KeptMeasure[], b: readonly KeptMeasure[]): boolean => a.length === b.length && a.every((measure, index) => measure === b[index]);

/** What lies over the whole map once it is open: the GM then works there, and no longer on what was being measured. */
const COVERS_MAP = ['isDMScreenOpen', 'isCommandPaletteOpen', 'isAssetManagerOpen'] as const;
type CoversMap = (typeof COVERS_MAP)[number];

/**
 * The measure tool on one map view: owns its input (`MeasureInput`), the measurement being made
 * (`LiveMeasuring`), its drawing (`MeasureLayer`) and what of it players are shown
 * (`MeasurePartsVisibility`), and joins them to the store. Kept measurements are drawn from the
 * store, so undo, redo and another level show at once, each with the handles the GM moves, resizes,
 * opens and deletes it by (`MeasureHandles`, `MeasureHandleInteraction`). An area stops at the walls
 * of the level shown, as light is traced through them, and is cut again when they change; while it
 * is made or pointed at, the tokens in it are marked, and counted again when the tokens change. An
 * aura lies around its token as the store has it, so it follows a dragged token with every move of
 * the pointer, and only it is drawn again. The effects of kept areas play by the view's `playback`
 * (`effects`); without one the areas keep their wash.
 */
export class MeasureRenderer {
  /** Measurement settings of the current map, from its collection when it has one. */
  public measurementSettingsProvider: (() => MeasurementSettings) | null = null;
  /** How high the token at a point stands, for the rulers that start or end on one; `rulesChanged` writes them again. */
  public heightAt: HeightAt | null = null;
  /** Whether a key pressed now is this map's to take (`canRunMapHotkeys`); unset, every key outside a text field is. */
  public keysBelongToMap: ((event: KeyboardEvent) => boolean) | null = null;
  /** The token under the pointer and the tokens' speeds, for the range check and the rings of Ranges; without them no token is hovered. */
  public rangeSources: RangeSources | null = null;

  private readonly layer: MeasureLayer;
  private readonly parts: MeasurePartsVisibility;
  private readonly input: MeasureInput;
  private readonly live: LiveMeasuring;
  /** The handles of the kept measurements: the viewport's dispatch hands them the pointer (`pointer`), the map's keys Escape and Delete. */
  public readonly handles: MeasureHandleInteraction;
  /**
   * What the map's pointer (`MapPointer`) hands the pointer: the pin beside a released measurement's
   * label first (it lifts under the pointer), then the kept measurements' handles.
   */
  public readonly pointer: MeasurePointerHandlers = {
    pointerDown: (x, y, event) => this.handles.pointer.pointerDown(x, y, event),
    cursorAt: (x, y) => {
      const onPin = !this.input.measuring && this.layer.pinAt({ x, y });
      this.layer.hoverPin(onPin);
      if (!onPin) return this.handles.pointer.cursorAt(x, y);
      this.handles.pointer.leave();
      return 'pointer';
    },
    leave: () => {
      this.layer.hoverPin(false);
      this.handles.pointer.leave();
    },
  };
  /** The range check and the rings of the Ranges mode: marks that are no measurements, which players see by the measurements' rule. */
  public readonly ranges: RangeMarks;
  /** What plays the effects of the kept areas: told the map's playback mode, and asked for stills. */
  public readonly effects: AreaEffects;
  /** The record the kept measurements were last read from, and what it reads as. */
  private keptRecord: unknown = null;
  private keptList: readonly KeptMeasure[] = [];
  /** The scene and level the kept measurements were last read from: only changes within them come and go with motion. */
  private keptScene: string | null = null;
  /** The walls and the tokens of the level shown, which areas stop at, ring and count. */
  private readonly scene: MeasuredScene;
  /** The kept areas pointed at mark the tokens in them. */
  private readonly pointed: PointedMeasures;
  /** The zoom everything is drawn at: shapes and labels keep their size on screen. */
  private drawnZoom = 1;
  private readonly stops: (() => void)[] = [];
  private view: MeasurePlayersView | null = null;
  /** Ends the watch on the view the players' picture is drawn for. */
  private stopFollowingPlayers: () => void = () => undefined;

  /** The measurements as data, for whoever passes them on: the live one and the kept ones players may see. */
  public readonly measurements = new MeasurementsSource();

  constructor(
    private readonly viewport: Viewport,
    private readonly store: MeasureStore,
    private readonly gridSystem: MeasureGrid,
    /** Tells the GM that no further measurement can be kept. */
    private readonly onFull: () => void = showMeasuresFullNotice,
    playback: ViewPlayback | null = null,
  ) {
    this.scene = new MeasuredScene(store);
    this.effects = new AreaEffects(playback);
    this.layer = new MeasureLayer(viewport, () => this.look(), {
      kept: (parts, audience) => this.parts.keep(parts, audience),
      forgotten: (parts) => this.parts.forget(parts),
      marked: (parts) => this.parts.marked(parts),
      shownElsewhere: () => this.handles.placesChanged(),
    }, { effects: this.effects });
    this.pointed = new PointedMeasures((ids) => this.layer.setPointed(ids));
    this.ranges = new RangeMarks({ viewport, store, look: () => this.look(), measuring: () => this.input.measuring, sources: () => this.rangeSources, changed: () => this.rangesChanged() });
    // Made after the layer: the handles stand above every measurement and label.
    this.handles = new MeasureHandleInteraction({
      viewport,
      store,
      snapGrid: () => ((this.store.getState().grid?.snapToGrid ?? true) ? this.gridSystem.getOptions() : null),
      yields: () => this.input.measuring || this.store.getState().activeTool === 'wall',
      pointedAt: (id) => this.pointed.hover(id, this.store.getState().measurePopover ?? null),
      place: (measure) => this.handlePlace(measure),
      aura: (measure) => this.layer.places.dragSetting(measure, this.look()),
    });
    this.parts = new MeasurePartsVisibility(this.layer.liveParts, () => this.view, this.gmLayers);
    this.live = new LiveMeasuring({
      store,
      grid: gridSystem,
      layer: this.layer,
      parts: this.parts,
      measuring: () => this.input.measuring,
      changed: (live) => this.liveChanged(live),
      full: this.onFull,
      spent: (press) => this.handles.closedPopover(press),
      look: () => this.look(),
    });
    this.input = new MeasureInput(viewport, this.live, {
      typed: (event) => isTextEntryTarget(event.target),
      areMaps: (event) => this.keysBelongToMap?.(event) ?? true,
    }, undefined, openShapeOf(this.store));

    // Shapes and labels keep their size on screen, so a new zoom draws them again; a pan changes nothing.
    const onZoom = (): void => {
      if (this.viewport.scale.x !== this.drawnZoom) this.redraw();
    };
    for (const event of ['zoomed', 'zoomed-end', 'moved'] as const) {
      this.viewport.on(event, onZoom);
      this.stops.push(() => this.viewport.off(event, onZoom));
    }
    const { body } = viewportDocument(this.viewport);
    this.stops.push(watchCanvasTheme(body, () => this.redraw()));
    this.stops.push(watchSquareCorners(body, () => this.redraw()));
    this.stops.push(this.store.subscribe((state, previous) => this.follow(state, previous)));

    const state = this.store.getState();
    this.readKept(state, false);
    this.readScene(state, false);
    this.input.setEnabled(state.activeTool === 'measure');
  }

  /** The layers only the GM's view of the canvas shows: the handles of the kept measurements and the areas' unlit outlines. */
  public get gmLayers(): readonly Container[] {
    return [this.handles.layer, this.layer.gmMarks];
  }

  /** Where the view draws gliding tokens: auras and grouped measurements are drawn with their token on its way. */
  public followShown(places: ShownPlaces): void {
    this.layer.followShown(places, (tokenId) => this.scene.tokens()[tokenId]);
  }

  /** The map's size, by which the lighting seals its walls: areas stop at the same walls. */
  public set mapBounds(bounds: (() => MapBounds | null) | null) {
    this.scene.bounds = bounds;
  }

  /** How the players see the tokens a measurement starts on; without it, the players' picture shows every measurement they may see. */
  public get playersView(): MeasurePlayersView | null {
    return this.view;
  }

  /** Measurements drawn before it was known (kept ones of a scene already loaded) show by it at once, and follow it from then on. */
  public set playersView(view: MeasurePlayersView | null) {
    this.stopFollowingPlayers();
    this.view = view;
    this.stopFollowingPlayers = view?.onChange(() => this.refreshVisibility()) ?? ((): void => undefined);
    this.refreshVisibility();
  }

  /** The map of the level shown as its areas are shaped by it: its grid and rules, whether its cells are counted, and the walls areas stop at. */
  public areaMap(): AreaMap {
    const state = this.store.getState();
    return this.scene.areaMap(state, this.gridSystem.getOptions(), this.settings(state));
  }

  /** The ids of the tokens in the kept area `id` as it lies on the map now: the ones it rings while it is pointed at. */
  public tokensIn(id: string): readonly string[] {
    return this.layer.tokensIn(id);
  }

  /** What the players' picture shows of the measurements: one that started on a token they do not see, or that the GM keeps to themselves, is left out. */
  public getPlayerViewLayers(seen: TokenSeen): LayerVisibility[] {
    return this.parts.playerViewLayers(seen);
  }

  /**
   * Every measurement and range mark stands as it would at `zoom` until the returned function puts
   * it back: the player window shows the stage through its own camera, and its lines and labels
   * keep their size there whatever the GM's zoom.
   */
  public standFor(zoom: number): () => void {
    const restores = [this.layer.standFor(zoom), this.ranges.standFor(zoom)];
    return () => restores.forEach((restore) => restore());
  }

  /** The measurements as the GM view shows them, whatever the canvas shows: for a picture of the scene. */
  public getGmViewLayers(): LayerVisibility[] {
    return this.parts.gmViewLayers();
  }

  /** The players' sight changed, or whether the canvas shows it: measurements show or hide by it. */
  public refreshVisibility(): void {
    this.parts.refresh();
    this.handles.visibilityChanged();
  }

  /** The map has another size: on a very large map the lighting then seals its walls another way, and areas stop at those. */
  public mapSizeChanged(): void {
    this.layer.wallsChanged();
  }

  /**
   * The map is no longer what the GM looks at (another tab came to the front, the scene unloads):
   * a measurement under way is dropped and leaves nothing, a handle's drag is put back, and the
   * popover closes without the press that would close it.
   */
  public leave(): void {
    this.input.cancel();
    this.handles.leave();
  }

  /** The map's measurement rules may have changed: every distance is written again. */
  public rulesChanged(): void {
    this.ranges.rulesChanged();
    this.redraw();
  }

  public destroy(): void {
    this.stopFollowingPlayers();
    for (const stop of this.stops) stop();
    this.stops.length = 0;
    this.live.destroy();
    this.input.destroy();
    this.handles.destroy();
    this.ranges.destroy();
    this.layer.destroy();
    this.effects.destroy();
    this.measurements.release();
  }

  private follow(state: MeasureState, previous: MeasureState): void {
    const measuring = state.activeTool === 'measure';
    const putAway = !measuring && previous.activeTool === 'measure';
    const sameScene = state.mapPath === previous.mapPath && state.viewedLevel === previous.viewedLevel;
    // Another mode, scene or level, or the tool put away: what was being measured belongs to none of them. Asked of the change alone.
    if (putAway || !sameScene || state.measureTool.mode !== previous.measureTool.mode) {
      this.input.cancel();
      // The held ruler let go dissolves as a released measurement does, rather than vanishing.
      if (putAway && sameScene && previous.heldRulerFrom !== undefined) this.live.dissolve();
      else this.live.clear();
    }
    // The DM screen, the command palette or the asset manager opened over the map, by a key too: nothing waits for its next click under them.
    if (COVERS_MAP.some((open) => state[open] && !previous[open])) this.input.cancel();
    this.input.setEnabled(measuring);
    if (state.measureTool.players !== previous.measureTool.players) {
      this.live.setHidden(!state.measureTool.players);
      this.rangesChanged();
    }
    // Asked before the kept measurements are read, which notes the scene and level they belong to.
    const inPlace = this.inPlace(state);
    this.readKept(state, inPlace, inPlace && isHistoryTravelling(this.store));
    this.readScene(state, inPlace);
    this.handles.follow(state);
    this.pointed.follow(this.store.getState().measurePopover ?? null);
    if (state.grid === previous.grid) return;
    this.redraw();
    // Another cell size is another rim for the badges that stand on one.
    this.handles.placesChanged();
  }

  /** Draws the kept measurements of the level shown, and tells those players may see, when their record is another; `animate` lets them come and go with motion. */
  private readKept(state: MeasureState, animate: boolean, travelled = false): void {
    const record = levelObjects(state).measures;
    this.keptScene = sceneKey(state);
    if (record === this.keptRecord) return;
    this.keptRecord = record;
    const list = measureList(record);
    this.keptList = list;
    this.layer.setKept(list, animate, travelled);
    this.handles.setKept(list);
    // An aura is among them as it is kept: whoever passes it on places it around its token (`isAura`), never by its points.
    const kept = list.filter((measure) => measure.hidden !== true);
    if (!sameList(kept, this.measurements.get().kept)) this.measurements.set({ kept });
  }

  /** Follows the walls and the tokens of the level shown, asked of their records alone: other walls cut the areas again, other tokens move the auras and are counted again. */
  private readScene(state: MeasureState, animate: boolean): void {
    const changed = this.scene.follow(state);
    if (changed.walls) this.layer.wallsChanged();
    if (changed.tokens) {
      // Auras first: one that moved marks and counts its tokens where it lies now.
      this.layer.aurasMoved(animate);
      // A badge stands on the rim of the token its measurement lies on: tokens that moved, came or went place the badges anew.
      if (this.keptList.length > 0) this.handles.placesChanged();
      this.layer.tokensChanged();
    }
    const walled = this.scene.walled(state);
    if (walled !== (this.measurements.get().walled ?? false)) this.measurements.set({ walled });
  }

  /**
   * Whether what the store holds now is an edit of the scene and level the kept measurements were
   * read from (a measurement kept, deleted, undone): those come and go with motion. A load, another
   * scene and another level show theirs at once.
   */
  private inPlace(state: MeasureState): boolean {
    return !state.isMapLoading && this.keptScene === sceneKey(state);
  }

  /** What the range marks show is another, or whether players may see it: the players' picture and whoever passes the marks on follow. */
  private rangesChanged(): void {
    const shown = this.ranges.shown;
    const { rings, check, hidden } = shown;
    this.parts.mark(this.ranges.ringsLayer, rings?.tokenIds ?? null, hidden);
    this.parts.mark(this.ranges.checkLayer, check?.tokenIds ?? null, hidden);
    const ranges = rings || check ? shown : null;
    if (ranges !== null || (this.measurements.get().ranges ?? null) !== null) this.measurements.set({ ranges });
  }

  /** The live measurement is another, or gone: it is drawn at the zoom the view has now. */
  private liveChanged(live: LiveMeasure | null): void {
    this.measurements.set({ live });
    if (live) this.drawnZoom = this.viewport.scale.x;
  }

  /**
   * Where the handles of a kept measurement stand: with it as it is drawn, so they go with it on
   * its way (`MeasureLayer.shownWay`: an undo's morph, its token's glide).
   */
  private handlePlace(measure: KeptMeasure): MeasureHandlePlace | null {
    const way = this.layer.shownWay(measure.id);
    const at = this.layer.places.handlesOf(way?.points ? { ...measure, points: [...way.points] } : measure, this.rims());
    if (!at || !way || (way.shift.x === 0 && way.shift.y === 0)) return at;
    const { x, y } = way.shift;
    const by = (point: Point): Point => ({ x: point.x + x, y: point.y + y });
    return { origin: by(at.origin), end: at.end && by(at.end) };
  }

  /** Where the badges stand that lie on a token of the level shown (`rimSpots`): worked out once for the same measurements and tokens. */
  private rims(): ReadonlyMap<string, Point> {
    return rimSpots(this.keptList, this.scene.tokens(), this.gridSystem.getOptions());
  }

  /** Draws every measurement again at the current zoom, in the current theme and by the current rules. */
  private redraw(): void {
    this.drawnZoom = this.viewport.scale.x;
    const moved = this.layer.redraw();
    this.ranges.redraw();
    this.handles.redraw();
    // Another grid or other rules place an aura, and so its handles, anew.
    if (moved) this.handles.placesChanged();
  }

  /** The rules the map measures by: its collection's where it has one, else its grid's own. */
  private settings(state: MeasureState): MeasurementSettings {
    return this.measurementSettingsProvider?.() ?? resolveMeasurementSettings(undefined, state.grid);
  }

  private look(): MeasureLook {
    const state = this.store.getState();
    const settings = this.settings(state);
    const grid = this.gridSystem.getOptions();
    const scene = this.scene;
    let map: AreaMap | null = null;
    return {
      zoom: this.viewport.scale.x,
      grid,
      settings,
      accent: cssColorToHexNumber(getObsidianAccentColor()),
      heightAt: this.heightAt,
      // Sealed walls are dear on a large map (40 ms at 18,000 walls), and only an area drawn reads them: a load with nothing drawn seals none.
      get map(): AreaMap {
        return (map ??= scene.areaMap(state, grid, settings));
      },
      tokens: () => this.scene.tokens(),
      ringScale: state.tokenSettings?.tokenRingSize ?? 1,
    };
  }
}
