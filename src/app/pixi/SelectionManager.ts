import { Graphics, Rectangle, Container, FederatedPointerEvent } from "pixi.js";
import { Viewport } from "pixi-viewport";
// For Token Sprite type if needed
import { getObsidianAccentColor, cssColorToHexNumber } from "./utils/colorUtils";
import { isHandled } from "./utils/handledEvents";
import { isPrimaryPress } from "./utils/pointerButtons";
import type { ViewAtlasState, ViewAtlasStore } from '../storeFactory';
import { EventEmitter } from '../utils/typedEmitter';
import { annotationList } from '../annotations/annotationList';
import { pressScope, type PressScope } from '../annotations/annotationPress';
import { DEFAULT_CELL, type Annotation } from '../annotations/annotationTypes';
import type { AnnotationEdit } from './annotations/AnnotationEdit';
import { SelectionHighlights } from './selection/SelectionHighlights';
import { measureTextView } from './textLayout';
import { NO_BARS, selectionTargets } from './selection/selectionTargets';
import type { BarsSpan } from './token-renderer/types';
import { prefersReducedMotion } from '../utils/motion';
import type { LayerVisibility } from './playerSafeFrame';
import { MAP_LAYER_Z } from './mapLayerOrder';
import { pointInPolygon } from '../vision/visibility';
import { levelObjects } from '../levels/levelObjects';
import { GroupRotation, type GroupTurnHost } from './selection/GroupRotation';
import { GROUP_ROTATE_REACH } from './selection/GroupRotateButton';
import type { Box } from './selection/selectionGeometry';
import { marqueeSelection, selectMoreAfter } from '../annotations/selectMore';
import { mapTokens } from '../tokens/offMap';
import { uiCorner } from './utils/squareCorners';
import { tokenBounds } from './token-renderer/tokenSizing';
import { polygonBox, type Box as WorldBox } from '../vision/polygonBounds';

/** What the drawings and texts of a view tell the selection (`AnnotationsRenderer`). */
export interface AnnotationSelectionHost {
  /** The ids of the annotations their own handles frame: the selection marks them no second time. */
  framedIds(): ReadonlySet<string>;
  /** The annotations among `ids` as a gesture that turns with a group of tokens; null where none of them turns. */
  turnAlong(ids: readonly string[]): AnnotationEdit | null;
}

const annotationsById = new WeakMap<readonly Annotation[], Map<string, Annotation>>();

/** The annotations of `list` by their ids, worked out once for each list. */
function byId(list: readonly Annotation[]): Map<string, Annotation> {
  let map = annotationsById.get(list);
  if (!map) annotationsById.set(list, map = new Map(list.map((annotation) => [annotation.id, annotation])));
  return map;
}

/** What says whether a press on the empty map draws a marquee, and what it takes: the tool. */
const marqueeScope = (state: Pick<ViewAtlasState, 'activeTool'>): PressScope => pressScope(state.activeTool);
/** A marquee no larger than this, in screen pixels, was a tap. */
const MARQUEE_TAP_PX = 4;
/** A marquee is drawn with the move and select tools. */
const drawsMarquee = (scope: PressScope): boolean => scope === 'move';

/** Finds tokens by where they are drawn (`TokenRenderer`): the one a press is on, and those a marquee may take, never by looking at every token. */
export interface TokenFinder {
  hitTestTokens(worldX: number, worldY: number): string | null;
  /** The tokens drawn where `box` is, and maybe others near it. */
  tokensNear(box: WorldBox): Iterable<string>;
}

export class SelectionManager {
  private viewport: Viewport;
  private tokenRendererProvider: () => ({ [id: string]: Container });
  /** How far a selected token's bars stand out from it, in world units; a group's frame encloses them. */
  public barsProvider: (tokenId: string) => BarsSpan = () => NO_BARS;
  private tokenFinder?: TokenFinder;

  private readonly highlights: SelectionHighlights;
  private readonly groupRotation: GroupRotation;
  private groupTurnHost: GroupTurnHost | null = null;
  private annotationHost: AnnotationSelectionHost | null = null;
  private marqueeGraphics: Graphics;
  private selectionStart: { x: number; y: number } | null = null;
  private selectionMode: 'box' | 'lasso' = 'box';
  private mapLoadedHandler: (() => void) | null = null;
  private lassoPoints: { x: number; y: number }[] = [];
  private shown: Box | null = null;
  /** A redraw was asked for (`requestSelectionOverlay`) and is not drawn yet. */
  private overlayAsked = false;

  private _unsubscribeFromSelectionChanges?: () => void;
  private _unsubscribeFromToolChanges?: () => void;
  private _unsubscribeFromDrawingChanges?: () => void;
  private _unsubscribeFromSelectionMode?: () => void;
  private _unsubscribeFromSelectMore?: () => void;
  private store: ViewAtlasStore;
  private eventBus: EventEmitter;

  private marqueeDownHandler: (e: FederatedPointerEvent) => void;
  private marqueeMoveHandler: (e: FederatedPointerEvent) => void;
  private marqueeUpHandler: (e: FederatedPointerEvent) => void;

  constructor(
    viewport: Viewport,
    tokenRendererProvider: () => ({ [id: string]: Container }),
    store: ViewAtlasStore,
    eventBus: EventEmitter
  ) {
    this.viewport = viewport;
    this.tokenRendererProvider = tokenRendererProvider;
    this.store = store;
    this.eventBus = eventBus;

    this.marqueeGraphics = new Graphics();
    this.marqueeGraphics.zIndex = MAP_LAYER_Z.selection;
    this.viewport.addChild(this.marqueeGraphics);

    this.highlights = new SelectionHighlights({
      viewport,
      reducedMotion: () => typeof window === 'undefined' || prefersReducedMotion(viewport.options?.events?.domElement ?? activeDocument.body),
      accent: () => cssColorToHexNumber(getObsidianAccentColor()),
      refresh: () => this.updateSelectionOverlay(),
    });
    // Beneath the marquee
    this.viewport.addChildAt(this.highlights.layer, this.viewport.getChildIndex(this.marqueeGraphics));
    this.groupRotation = new GroupRotation({
      viewport,
      store,
      host: () => this.groupTurnHost,
      frame: () => this.highlights.groupFrameBox(),
      turnFrame: (turn) => this.highlights.turnGroup(turn),
      annotations: (ids) => this.annotationHost?.turnAlong(ids) ?? null,
      refresh: () => this.updateSelectionOverlay(),
      accent: () => cssColorToHexNumber(getObsidianAccentColor()),
      reducedMotion: () => typeof window === 'undefined' || prefersReducedMotion(viewport.options?.events?.domElement ?? activeDocument.body),
    });
    this.viewport.addChild(this.groupRotation.layer);

    this.marqueeDownHandler = this.handleMarqueeStart.bind(this);
    this.marqueeMoveHandler = this.handleMarqueeMove.bind(this);
    this.marqueeUpHandler = this.handleMarqueeEnd.bind(this);

    this.subscribeToStoreChanges();
    this.updateSelectionOverlay(); // Initial draw
    
    // Subscribe to selection mode changes from the store
    this._unsubscribeFromSelectionMode = this.store.subscribe(
      (state: ViewAtlasState) => state.selectionMode,
      (mode: 'box' | 'lasso') => {
        this.selectionMode = mode;
      },
      { fireImmediately: true }
    );
    
    // Listen for map load events to clear selection
    this.mapLoadedHandler = () => {
      // A group turned on the scene that was there is let go of: nothing of it is written into this one
      this.groupRotation.drop();
      // Clear selection state
      this.store.getState().clearSelection();
      // Clear any active marquee
      if (this.marqueeGraphics && !this.marqueeGraphics.destroyed) {
        this.marqueeGraphics.clear();
      }
      this.selectionStart = null;
      this.lassoPoints = [];
    };
    
    this.eventBus.on('map-loaded', this.mapLoadedHandler);
  }

  public setTokenFinder(finder: TokenFinder): void {
    this.tokenFinder = finder;
  }

  /** What turns the tokens of a group turned from the button above its frame; without one there is no button. */
  public setGroupTurnHost(host: GroupTurnHost): void {
    this.groupTurnHost = host;
    this.updateSelectionOverlay();
  }

  /** What the view's drawings and texts tell the selection: which of them their own handles frame, and how they turn with a group. */
  public setAnnotationHost(host: AnnotationSelectionHost): void {
    this.annotationHost = host;
    this.updateSelectionOverlay();
  }

  /** Escape cancels a group being turned; whether it did. */
  public handleEscape(): boolean {
    return this.groupRotation.cancel();
  }

  private subscribeToStoreChanges(): void {
    this._unsubscribeFromSelectionChanges = this.store.subscribe(
      (state: ViewAtlasState) => state.selectedIds, // Only listen to selected IDs changes
      () => this.updateSelectionOverlay(),
      { fireImmediately: true }
    );

    // Select more ends with the selection it was adding to, and with the tool that selects
    this._unsubscribeFromSelectMore = this.store.subscribe((state, before) => {
      if (!state.selectMore || (state.selectedIds === before.selectedIds && state.activeTool === before.activeTool)) return;
      const stays = selectMoreAfter(true, { tool: state.activeTool, had: before.selectedIds.length, has: state.selectedIds.length });
      if (!stays) state.setSelectMore(false);
    });

    // Dragged or undone drawings and texts move without the selection changing
    this._unsubscribeFromDrawingChanges = this.store.subscribe(
      (state: ViewAtlasState) => annotationList(levelObjects(state)),
      () => this.updateSelectionOverlay()
    );

    this._unsubscribeFromToolChanges = this.store.subscribe(
      marqueeScope,
      (scope: PressScope) => {
        // A marquee is drawn with the move and select tools
        if (drawsMarquee(scope)) {
          // Switching between the two must not add the handlers a second time
          this.viewport.off('pointerdown', this.marqueeDownHandler);
          this.viewport.off('pointermove', this.marqueeMoveHandler);
          this.viewport.off('pointerup', this.marqueeUpHandler);
          this.viewport.off('pointerupoutside', this.marqueeUpHandler);
          this.viewport.off('pointercancel', this.dropMarquee);
          this.viewport.on('pointerdown', this.marqueeDownHandler);
          this.viewport.on('pointermove', this.marqueeMoveHandler);
          this.viewport.on('pointerup', this.marqueeUpHandler);
          this.viewport.on('pointerupoutside', this.marqueeUpHandler);
          this.viewport.on('pointercancel', this.dropMarquee);
        } else {
          this.viewport.off('pointerdown', this.marqueeDownHandler);
          this.viewport.off('pointermove', this.marqueeMoveHandler);
          this.viewport.off('pointerup', this.marqueeUpHandler);
          this.viewport.off('pointerupoutside', this.marqueeUpHandler);
          this.viewport.off('pointercancel', this.dropMarquee);
          if (this.marqueeGraphics && !this.marqueeGraphics.destroyed) {
            this.marqueeGraphics.clear();
          }
          this.selectionStart = null; // Clear selection state if tool changes
        }
        // The group's rotate button is offered with the tools that move the selection
        this.updateSelectionOverlay();
      },
      { fireImmediately: true }
    );
  }

  private handleMarqueeStart(e: FederatedPointerEvent): void {
    const scope = marqueeScope(this.store.getState());
    if (!drawsMarquee(scope)) return;
    
    // Only handle left mouse button (button 0) for marquee selection
    if (!isPrimaryPress(e)) return;

    // Skip if another handler already claimed this event (e.g. a token or pin click)
    if (isHandled(e)) return;
    
    // Don't start marquee if clicking on a token (geometry-based fallback); the Draw tool takes no token
    const worldPos = this.viewport.toWorld(e.global);
    if (scope === 'all') {
      // Its marquee takes drawings and texts alone
    } else if (this.tokenFinder) {
      if (this.tokenFinder.hitTestTokens(worldPos.x, worldPos.y) != null) {
        return;
      }
    } else {
      // Fallback to display-tree walking
      const target = e.target;
      if (target instanceof Container && this.isTargetPartOfToken(target)) {
        return;
      }
    }
    
    e.stopPropagation(); // Prevent viewport drag for left-click marquee
    this.selectionStart = { x: worldPos.x, y: worldPos.y };
    this.marqueeGraphics.clear();
    
    // Initialize lasso points if in lasso mode
    if (this.selectionMode === 'lasso') {
      this.lassoPoints = [{ x: worldPos.x, y: worldPos.y }];
    }
    this.updateSelectionOverlay();
  }

  /** A press on the empty map waits to be dragged into a marquee: nothing on the map took it. */
  get marqueePending(): boolean {
    return this.selectionStart !== null;
  }

  /** The press that began a marquee is lost (a second finger, a pan, a touch the system took): it selects nothing and the selection stays. */
  private readonly dropMarquee = (): void => {
    if (!this.selectionStart) return;
    this.selectionStart = null;
    this.lassoPoints = [];
    if (!this.marqueeGraphics.destroyed) this.marqueeGraphics.clear();
    this.updateSelectionOverlay();
  };

  private handleMarqueeMove(e: FederatedPointerEvent): void {
    if (!this.selectionStart || !drawsMarquee(marqueeScope(this.store.getState()))) return;
    e.stopPropagation();
    const worldPos = this.viewport.toWorld(e.global);
    
    // Safety check - ensure marquee graphics exist and haven't been destroyed
    if (!this.marqueeGraphics || this.marqueeGraphics.destroyed) {
      console.warn('[SelectionManager] Marquee graphics not available or has been destroyed');
      return;
    }
    
    this.marqueeGraphics.clear();
    const accentHex = cssColorToHexNumber(getObsidianAccentColor());
    
    if (this.selectionMode === 'lasso') {
      this.lassoPoints.push({ x: worldPos.x, y: worldPos.y });

      if (this.lassoPoints.length < 2) return;
      const first = this.lassoPoints[0]!;
      this.marqueeGraphics.moveTo(first.x, first.y);
      for (let i = 1; i < this.lassoPoints.length; i++) {
        const p = this.lassoPoints[i]!;
        this.marqueeGraphics.lineTo(p.x, p.y);
      }
      this.marqueeGraphics.closePath();
      this.paintMarquee(accentHex);
    } else {
      // Box selection mode
      const sx = Math.min(this.selectionStart.x, worldPos.x);
      const sy = Math.min(this.selectionStart.y, worldPos.y);
      const sw = Math.abs(worldPos.x - this.selectionStart.x);
      const sh = Math.abs(worldPos.y - this.selectionStart.y);
      
      this.marqueeGraphics.roundRect(sx, sy, sw, sh, uiCorner(4 / this.zoom()));
      this.paintMarquee(accentHex);
    }
  }

  private zoom(): number {
    return this.viewport.scale.x || 1;
  }

  /** The marquee and lasso in the selection's language: a thin accent line of one screen pixel over a faint wash. */
  private paintMarquee(accent: number): void {
    this.marqueeGraphics.fill({ color: accent, alpha: 0.08 });
    this.marqueeGraphics.stroke({ width: 1 / this.zoom(), color: accent, alpha: 0.9 });
  }

  private handleMarqueeEnd(e: FederatedPointerEvent): void {
    const scope = marqueeScope(this.store.getState());
    if (!this.selectionStart || !drawsMarquee(scope)) return;
    e.stopPropagation();
    const worldPos = this.viewport.toWorld(e.global);
    const lasso = this.selectionMode === 'lasso' && this.lassoPoints.length > 2;
    if (lasso) {
      const firstPoint = this.lassoPoints[0];
      if (firstPoint) this.lassoPoints.push({ x: firstPoint.x, y: firstPoint.y });
    }
    const box = new Rectangle(
      Math.min(this.selectionStart.x, worldPos.x),
      Math.min(this.selectionStart.y, worldPos.y),
      Math.abs(worldPos.x - this.selectionStart.x),
      Math.abs(worldPos.y - this.selectionStart.y)
    );
    // A marquee takes tokens alone: drawings and texts are selected by a press, and the bar under them is theirs.
    const selectedIds = this.tokensIn(lasso ? this.lassoPoints : null, box);

    if (this.marqueeGraphics && !this.marqueeGraphics.destroyed) {
      this.marqueeGraphics.clear();
    }
    this.selectionStart = null;
    this.lassoPoints = [];
    // The store subscription shows the new selection, now without a marquee under way
    const state = this.store.getState();
    const tapped = Math.max(box.width, box.height) * this.zoom() < MARQUEE_TAP_PX;
    state.setSelection(marqueeSelection(state.selectedIds, selectedIds, state.selectMore, tapped));
  }

  /** The tokens a lasso or, without one, a marquee's box takes. A token the canvas hides (session view) is not selectable. */
  private tokensIn(lasso: { x: number; y: number }[] | null, box: Rectangle): string[] {
    const ids: string[] = [];
    const state = this.store.getState();
    const tokens = mapTokens(levelObjects(state));
    const sprites = this.tokenRendererProvider();
    const area = lasso ? polygonBox(lasso) : { minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height };
    for (const id of this.tokenFinder?.tokensNear(area) ?? Object.keys(sprites)) {
      const tokenGroup = sprites[id];
      if (!tokenGroup?.visible) continue;
      const { x, y } = tokenGroup.position;
      if (lasso) {
        if (pointInPolygon({ x, y }, lasso)) ids.push(id);
        continue;
      }
      const { minX, minY, maxX, maxY } = tokenBounds({ x, y, size: tokens[id]?.size }, state.grid?.size || DEFAULT_CELL).box;
      if (box.intersects(new Rectangle(minX, minY, maxX - minX, maxY - minY)) || box.contains(minX, minY)) ids.push(id);
    }
    return ids;
  }

  private isTargetPartOfToken(target: Container): boolean {
    // Fallback: walk the display hierarchy (used if no token finder is set)
    let current: Container | null = target;
    let depth = 0;
    const maxDepth = 10;
    
    while (current && depth < maxDepth) {
      if (current.label === 'tokenGroup') return true;
      if (current.parent?.label === 'tokenGroup') return true;
      current = current.parent;
      depth++;
    }
    
    return false;
  }

  /**
   * The box around everything the selection shows on the map, in world units: its highlights, a
   * token's bars and handles, and the button that turns a group. Null while it shows nothing.
   * The same object until the selection is drawn again, so whoever follows it can tell by it.
   */
  public shownBox(): Box | null {
    this.drawAskedOverlay();
    return this.shown;
  }

  /** The selection is being changed as a whole: a group is turned, or a marquee is drawn. */
  public get busy(): boolean {
    return this.groupRotation.turning || this.selectionStart !== null;
  }

  /** Whether a press at the world point lands inside the frame drawn around a selection of two or more. */
  public groupFrameContains(worldX: number, worldY: number): boolean {
    this.drawAskedOverlay();
    return this.highlights.groupFrameContains(worldX, worldY);
  }

  /** DM selection feedback that must not reach the mirrored player frame. */
  public getPlayerViewLayers(): LayerVisibility[] {
    return [this.highlights.layer, this.marqueeGraphics, this.groupRotation.layer].map(layer => ({ layer, visible: false }));
  }

  /** Asks for the selection to be drawn again before the next render, or when read first: a drag moves every selected token, each asking. */
  public requestSelectionOverlay(): void {
    this.overlayAsked = true;
  }

  /** Draws the selection if a redraw was asked for since it was last drawn. */
  public drawAskedOverlay(): void {
    if (this.overlayAsked) this.updateSelectionOverlay();
  }

  /** Draws the selection as the canvas shows it now: called when it or a selected thing changes. */
  public updateSelectionOverlay(): void {
    this.overlayAsked = false;
    if (this.highlights.layer.destroyed) return;
    const state = this.store.getState();
    const { selectedIds } = state;
    const objects = levelObjects(state);
    const annotations = byId(annotationList(objects));
    // What its own handles frame is marked by them
    const framed = this.annotationHost?.framedIds();
    const targets = selectionTargets(selectedIds, {
      tokens: this.tokenRendererProvider(),
      annotation: (id) => (framed?.has(id) ? null : annotations.get(id) ?? null),
      measure: measureTextView,
      bars: this.barsProvider,
    });
    this.highlights.show(targets);
    const tokens = mapTokens(objects);
    const tokenIds = this.groupTurnHost ? targets.filter((target) => tokens[target.id]).map((target) => target.id) : [];
    this.groupRotation.follow(this.highlights.groupFrameBox(), tokenIds, this.selectionStart !== null);
    const box = this.highlights.shownBox();
    const lift = box && this.groupRotation.offered ? GROUP_ROTATE_REACH / this.zoom() : 0;
    this.shown = box && lift > 0 ? { x: box.x, y: box.y - lift, width: box.width, height: box.height + lift } : box;
  }

  public destroy(): void {
    // Unsubscribe from store changes first to prevent any updates during destruction
    this._unsubscribeFromSelectionChanges?.();
    this._unsubscribeFromToolChanges?.();
    this._unsubscribeFromDrawingChanges?.();
    this._unsubscribeFromSelectionMode?.();
    this._unsubscribeFromSelectMore?.();

    // Remove event listeners from viewport
    this.viewport.off('pointerdown', this.marqueeDownHandler);
    this.viewport.off('pointermove', this.marqueeMoveHandler);
    this.viewport.off('pointerup', this.marqueeUpHandler);
    this.viewport.off('pointerupoutside', this.marqueeUpHandler);
    this.viewport.off('pointercancel', this.dropMarquee);
    
    if (this.mapLoadedHandler) {
      this.eventBus.off('map-loaded', this.mapLoadedHandler);
      this.mapLoadedHandler = null;
    }

    this.groupRotation.destroy();

    // Destroy graphics objects
    if (this.marqueeGraphics && !this.marqueeGraphics.destroyed) {
      this.marqueeGraphics.destroy();
    }
    this.highlights.destroy();
  }
} 
