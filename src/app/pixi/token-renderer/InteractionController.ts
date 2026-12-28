/**
 * Token Interaction Controller
 * 
 * Handles all pointer interactions with tokens including drag & drop,
 * hover effects and context menus.
 */

import type { ResourceDefsProvider } from '../../resources/resourceTypes';
import { Container, FederatedPointerEvent } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { App } from 'obsidian';
import { openEditTokenModal } from './EditTokenModal';
import { openContextMenuGlobal, closeContextMenuGlobal } from '../../react/root/ContextMenuContext';
import type { TokenGroupContainer } from './types';
import type { TokenPlaces } from './TokenPlaces';
import type { CanvasAudience } from '../audience/CanvasAudience';
import type { TokenEntity } from '../../types';
import type { ViewAtlasState } from '../../storeFactory';
import type { StoreApi } from 'zustand';
import type { GridSystem } from '../../grid/GridSystem';
import { abandonHistoryTransaction, beginHistoryTransaction, endHistoryTransaction, runUntracked } from '../../stores/history';
import { EventEmitter } from '../../utils/typedEmitter';
import type { ConditionDefinition } from '../../types/collectionSettingsTypes';
import { copyDragSelection } from './dragCopy';
import { DragFollowers } from './DragFollowers';
import type { DragRuler } from './DragRuler';
import type { TokenMovement } from './tokenMovement';
import { isSecondaryPress } from '../utils/pointerButtons';
import { applySelectionResourceChange } from '../../react/components/context-menu/selectionResourceMenu';
import { selectionResources, type SelectionResource } from '../../resources/selectionResourceChange';
import { SelectionResourceEditing } from '../selectionResourceEditor';
import { holdTokens } from '../../lighting/sightOnDrop';
import { dropTokensOnStairs, type StairsMenuPlace } from './stairsDrop';
import type { TokenPreviewAnchor } from '../../services/NotePreviewUIManager';
import type { ArtFloors } from '../../levels/levelSurfaces';
import { levelObjects } from '../../levels/levelObjects';
import { mapTokens } from '../../tokens/offMap';
import type { MapSize } from '../../online/gm/moveCheck';
import { sessionDragWalls, type SessionDragWalls } from './sessionDragWalls';
import { FrameMoves } from '../utils/FrameMoves';
import { tokenDragDistance } from '../utils/pointerReach';
import { deviceProfile } from '../../platform/deviceProfile';
import type { SelectionAction } from '../../selection/selectionActions';
import { selectionMenu } from '../../selection/selectionMenu';
import { tokenActions, type TokenActionHost } from '../../selection/tokenActionList';
import { picksMore } from '../../annotations/selectMore';
import { pasteAtViewCentre } from '../../selection/wholeSelection';
import { toolSwitch } from '../../types/toolSwitches';
import { OPEN_PREVIEW_EVENT } from '../../services/previewByHand';
import { TokenTurnDrag } from './TokenTurnDrag';
import { cssColorToHexNumber, getObsidianAccentColor } from '../utils/colorUtils';

interface DragState {
  isDragging: boolean;
  dragIds: string[];
  dragStartPointer: { x: number; y: number };
  /** Where the pointer was last seen, in world pixels: a drag whose pointer is lost drops there. */
  lastPointer?: { x: number; y: number };
  initialPositions: Record<string, { x: number; y: number }>;
  animationFrameId?: number;
  pendingUpdate: boolean;
  hasMoved: boolean;
  clickToken?: TokenEntity;
  /** The press grabbed a token outside the selection: it is selected on release if it never moved, and a drag leaves the selection as it was. */
  selectsOnRelease?: boolean;
  /** Select more is on and the press grabbed a token of the selection: it leaves the selection on release if it never moved, and a drag moves the selection. */
  deselectsOnRelease?: boolean;
  /** Alt/Option was held at pointer down: the drag moves copies and leaves the originals. */
  copyOnDrag?: boolean;
  /** Shift was held at pointer down: the drag turns the tokens to look at the pointer instead of moving them (`TokenTurnDrag`). */
  turnsOnDrag?: boolean;
  /** The token the pointer grabbed; the drag ruler measures its path. */
  rulerTokenId?: string;
  /** The walls the dragged tokens stop at, from the first move the canvas shows the players' picture until the drop (`dragWalls`). */
  walls?: SessionDragWalls | null;
  /** Where each dragged token stands now: under the pointer, or before the wall that stopped it. */
  current?: Record<string, { x: number; y: number }>;
}

export class InteractionController {
  private viewport: Viewport;
  private store: StoreApi<ViewAtlasState>;
  private gridSystem: GridSystem;
  private eventBus: EventEmitter;
  private obsApp: App;
  public isPlayerView: boolean;
  
  // Condition definitions provider — wired by PixiRendererOrchestrator
  public conditionDefsProvider: (() => ConditionDefinition[]) | null = null;
  /** The resources of the map's collection, for Kill and Reset. */
  public resourceDefsProvider: ResourceDefsProvider = () => [];
  
  private dragState: DragState = {
    isDragging: false,
    dragIds: [],
    dragStartPointer: { x: 0, y: 0 },
    initialPositions: {},
    pendingUpdate: false,
    hasMoved: false
  };
  
  private _currentHoverId: string | null = null;
  /** The statblock preview the hover armed, hidden by itself: the token may have left the level shown since. */
  private hoverPreview: TokenPreviewAnchor | null = null;
  
  // Callbacks for external systems
  private onSelectionUpdate?: () => void;
  private getTokenSprite?: (tokenId: string) => TokenGroupContainer | null;
  /** Where the dragged tokens are drawn: under the pointer, then on their way to where they are dropped. */
  private places?: Pick<TokenPlaces, 'put' | 'glide'>;
  /** What the view draws of the levels' maps, through which a dropped token falls; none without lighting. */
  private artFloors: (() => ArtFloors | undefined) | undefined;
  /** The map's size in world pixels, which sets how wide walls stop a dragged token. */
  private mapSize: () => MapSize | null = () => null;
  /** Whom the canvas is drawn for, which decides whether walls stop a drag; a controller without it moves tokens anywhere. */
  private audience?: Pick<CanvasAudience, 'showsPlayers'>;
  private onTokensHeldChange?: (tokenIds: string[], moving: boolean) => void;
  private onTokensLiftedChange?: (tokenIds: string[]) => void;
  private updateHandlePositions?: () => void;
  private dragRuler?: DragRuler;
  private readonly followers = new DragFollowers();
  /** The map's movement rules and its tokens' speeds (`tokenMovement`); a view without them moves tokens as ever. */
  private movement?: TokenMovement;
  /** Where a lost pointer is heard while the pointer is down (`watchLostPointer`). */
  private lostPointerTargets: { canvas: HTMLElement; win: Window | null } | null = null;
  /** The popover of a change for the selection's tokens, made with the first one (`selectionResourceEntry`). */
  private selectionEditing: SelectionResourceEditing | null = null;
  /** Turns tokens on a Shift-drag, made with the first. */
  private turnDrag: TokenTurnDrag | null = null;
  /** Where the drag has the held tokens, shown once per frame. */
  private readonly moves = new FrameMoves<{ id: string; x: number; y: number }[]>(() => this.viewport.options?.ticker, (updates) => this.publish(updates));

  constructor(
    viewport: Viewport,
    store: StoreApi<ViewAtlasState>,
    gridSystem: GridSystem,
    eventBus: EventEmitter,
    obsApp: App,
    isPlayerView: boolean = false
  ) {
    this.viewport = viewport;
    this.store = store;
    this.gridSystem = gridSystem;
    this.eventBus = eventBus;
    this.obsApp = obsApp;
    this.isPlayerView = isPlayerView;
  }

  /** Called by TokenRenderer when viewport pointerdown hits a token. */
  public handleViewportTokenPointerDown(tokenId: string, e: FederatedPointerEvent): void {
    e.stopPropagation();

    if (isSecondaryPress(e)) {
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      if (token && !this.isPlayerView) {
        this.showContextMenu(token, e);
      }
      return;
    }

    const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
    if (!token) return;
    if (this.isPlayerView) {
      return;
    }

    this.prepareInteraction(token, e);
  }

  /** Starts a group drag for the given token IDs (click within selection bounding box). */
  public handleViewportGroupDragStart(tokenIds: string[], e: FederatedPointerEvent): void {
    e.stopPropagation();

    if (this.isPlayerView || tokenIds.length === 0) {
      return;
    }

    // Use the first token as the reference for prepareInteraction (it will detect the multi-selection)
    const firstToken = mapTokens(levelObjects(this.store.getState()))[tokenIds[0]!];
    if (!firstToken) return;

    this.prepareInteraction(firstToken, e);
  }

  /** Called by TokenRenderer when viewport pointermove hovers over a token (or null to clear). */
  public handleViewportTokenHover(tokenId: string | null, e?: FederatedPointerEvent): void {
    // Clear previous hover if target changed
    const prevId = this._currentHoverId ?? null;
    if (prevId === tokenId) return;

    if (prevId) {
      if (this.hoverPreview) this.eventBus.emit('pin-hide-preview', { pin: this.hoverPreview });
      this.hoverPreview = null;
    }

    this._currentHoverId = tokenId;

    if (tokenId) {
      // Emit hover preview for new token
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      // A token under the pointer may be dragged next: its speed is asked for ahead of the drag.
      if (token) this.movement?.prepare([token]);
      if (token?.kind === 'character' && e && token.statblockPath?.trim()) {
        this.hoverPreview = tokenPreviewAnchor(token, token.statblockPath);
        this.eventBus.emit('pin-hover-preview', {
          pin: this.hoverPreview,
          screenX: e.clientX,
          screenY: e.clientY,
          pixiEvent: e,
        });
      }
    }
  }

  /** Query whether a drag is in progress. */
  public isDraggingTokens(): boolean {
    return this.dragState.isDragging;
  }

  /** Shift and a drag on a token turn it. */
  public isTurningTokens(): boolean {
    return this.turnDrag?.turning ?? false;
  }

  private prepareInteraction(token: TokenEntity, e: FederatedPointerEvent): void {
    // A second pointer (another finger) pressing during a drag is not a new gesture: taking it
    // would let go of the held tokens and leave the drag's history transaction open.
    if (this.dragState.isDragging && this.dragState.hasMoved) return;

    const state = this.store.getState();
    const { selectedIds, setSelection } = state;
    const isTokenSelected = selectedIds.includes(token.id);
    // Shift, or Select more: the press adds the token to the selection or takes it out
    const more = picksMore(state, e);

    // Such a press toggles membership: a selected token leaves when the press is released in place,
    // since a drag moves the selection (with the switch) or turns it (with Shift).
    const leaves = more && isTokenSelected;

    this.viewport.plugins.pause('drag');
    
    // Clean up any existing listeners before attaching new ones
    // This prevents accumulation if previous interaction didn't clean up properly
    this.cleanupDragListeners();
    
    // A press without a hover before it (touch) asks for the grabbed token's speed here.
    this.movement?.prepare([token]);

    // Store the token for potential click handling
    this.dragState.clickToken = token;
    this.dragState.hasMoved = false;
    this.dragState.copyOnDrag = e.altKey && !e.shiftKey;
    this.dragState.turnsOnDrag = e.shiftKey;
    this.dragState.selectsOnRelease = false;
    this.dragState.deselectsOnRelease = leaves;
    
    // Determine which tokens to potentially drag
    if (leaves) {
      this.dragState.dragIds = [...selectedIds];
    } else if (more) {
      this.dragState.dragIds = [...selectedIds, token.id];
      setSelection(this.dragState.dragIds);
    } else if (isTokenSelected && selectedIds.length > 1) {
      this.dragState.dragIds = [...selectedIds];
    } else {
      this.dragState.dragIds = [token.id];
      this.dragState.selectsOnRelease = !isTokenSelected;
    }

    // Initialize drag state
    const worldPos = this.viewport.toWorld(e.global);
    this.dragState.dragStartPointer = { x: worldPos.x, y: worldPos.y };
    this.dragState.lastPointer = this.dragState.dragStartPointer;
    this.dragState.initialPositions = {};
    for (const id of this.dragState.dragIds) {
      const sprite = this.getTokenSprite?.(id);
      if (sprite) {
        this.dragState.initialPositions[id] = { x: sprite.position.x, y: sprite.position.y };
      }
    }

    this.dragState.isDragging = true;
    if (!leaves) this.onTokensLiftedChange?.(this.dragState.dragIds);
    // Tokens outside the selection stay at rest until release, so a drag never grows their UI
    this.reportHeld(this.dragState.dragIds.filter((id) => !selectedIds.includes(id)), false);
    
    // Set up drag event listeners
    this.viewport.on('pointermove', this.onPointerMove, this);
    this.viewport.on('pointerup', this.onPointerUp, this);
    this.viewport.on('pointerupoutside', this.onPointerUp, this);
    this.watchLostPointer();
  }

  /**
   * No release follows a pointer the browser cancels or a press that outlasts the window's focus,
   * and PIXI reports neither. A press that outlasts the focus ends where the token is, as a drop.
   * A finger that is taken away (a second finger starts a pinch, a system gesture takes the touch)
   * was never let go: its tokens go back where they were taken from.
   */
  private watchLostPointer(): void {
    const canvas = this.viewport.options?.events?.domElement;
    if (!canvas) return;
    const win = canvas.ownerDocument.defaultView;
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    win?.addEventListener('blur', this.dropWhereItIs);
    this.lostPointerTargets = { canvas, win };
  }

  private readonly dropWhereItIs = (): void => {
    this.moves.flush();
    this.endDrag(this.dragState.lastPointer ?? this.dragState.dragStartPointer);
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    // Copies made by an Alt-drag are in the scene already: a drop keeps the drag one step
    if (event.pointerType === 'touch' && !this.dragState.copyOnDrag) this.putBack();
    else this.dropWhereItIs();
  };

  /** Ends the press or drag as if it had never begun: the tokens stand where they were taken from, and no undo step is left. */
  private putBack(): void {
    if (!this.dragState.isDragging) return;
    if (this.dragState.turnsOnDrag && this.dragState.hasMoved) {
      this.endTurn(false);
      return;
    }
    const wasDrag = this.dragState.hasMoved;
    this.dragState.isDragging = false;
    this.cleanupDragListeners();
    if (this.dragState.animationFrameId) {
      window.cancelAnimationFrame(this.dragState.animationFrameId);
      delete this.dragState.animationFrameId;
    }
    if (wasDrag) {
      const back = this.dragState.dragIds.flatMap((id) => {
        const from = this.dragState.initialPositions[id];
        return from ? [{ id, x: from.x, y: from.y }] : [];
      });
      for (const { id, x, y } of back) this.places?.put(id, x, y);
      this.store.getState().setIsDragging(false);
      if (back.length > 0) this.store.getState().setTokenPositions(back);
      abandonHistoryTransaction(this.store);
      this.onSelectionUpdate?.();
      this.updateHandlePositions?.();
    }
    this.dragRuler?.end();
    delete this.dragState.rulerTokenId;
    delete this.dragState.walls;
    delete this.dragState.current;
    this.resetGesture();
  }

  private onPointerMove = (e: FederatedPointerEvent): void => {
    if (!this.dragState.isDragging) return;
    const worldPos = this.viewport.toWorld(e.global);
    this.dragState.lastPointer = { x: worldPos.x, y: worldPos.y };
    const dx = worldPos.x - this.dragState.dragStartPointer.x;
    const dy = worldPos.y - this.dragState.dragStartPointer.y;
    // A move this far is a drag; a finger wanders further than a mouse before it means one
    const moveDistance = Math.sqrt(dx * dx + dy * dy);
    if (!this.dragState.hasMoved && moveDistance > tokenDragDistance(this.viewport, e)) {
      this.dragState.hasMoved = true;
      if (this.dragState.turnsOnDrag) this.beginTurn();
      else this.beginMove();
    }
    if (!this.dragState.hasMoved) return;
    if (this.dragState.turnsOnDrag) {
      this.turnDrag?.to(worldPos, e.altKey);
      return;
    }

    // Positions come from the pointer, not the sprites: an Alt-drag copy may still be loading its sprite.
    // While the canvas shows the players' picture each token follows the pointer only up to the first wall in its way.
    const walls = this.dragWalls();
    const { current = {} } = this.dragState;
    const state = this.store.getState();
    const updates = this.dragState.dragIds.flatMap((id) => {
      const initPos = this.dragState.initialPositions[id];
      if (!initPos) return [];
      const target = { x: initPos.x + dx, y: initPos.y + dy };
      const at = walls ? walls.follow(state, id, current[id] ?? initPos, target) : target;
      current[id] = at;
      this.followers.moved(state, id, at);
      return [{ id, x: at.x, y: at.y }];
    });

    const rulerAt = this.dragState.rulerTokenId ? current[this.dragState.rulerTokenId] : undefined;
    if (rulerAt) this.dragRuler?.follow(rulerAt);

    // Every move is followed (its walls, corners, followers); what anyone sees of it changes once a frame, all at once.
    if (updates.length > 0) this.moves.add(updates);
    if (!this.dragState.pendingUpdate && !this.dragState.animationFrameId) {
      this.dragState.pendingUpdate = true;
      this.dragState.animationFrameId = window.requestAnimationFrame(() => this.throttledUIUpdate());
    }
  };

  /**
   * Shows held tokens where the drag has them now: sprites, ruler and store in one go, so nothing
   * trails the token or tells players where it goes before it is there. Sight waits for the drop when the scene has sight on drop on
   * (`SightTokens`). Persistence is debounced, and the open history transaction keeps these
   * writes out of the undo stack.
   */
  private publish(updates: { id: string; x: number; y: number }[]): void {
    for (const { id, x, y } of updates) if (this.getTokenSprite?.(id)) this.places?.put(id, x, y);
    this.dragRuler?.show();
    this.store.getState().setTokenPositions(updates);
  }

  /** A drag past the threshold: the held tokens follow the pointer, as one undo step closed in `endDrag`. */
  private beginMove(): void {
    this.store.getState().setIsDragging(true);
    beginHistoryTransaction(this.store);
    const grabbedIndex = Math.max(0, this.dragState.dragIds.indexOf(this.dragState.clickToken?.id ?? ''));
    if (this.dragState.copyOnDrag) this.dragCopiesInstead();
    this.onTokensLiftedChange?.(this.dragState.dragIds);
    // Held are the tokens that move: the copies of an Alt-drag, before anything has moved.
    this.reportHeld(this.dragState.dragIds, true);
    this.startDragRuler(this.dragState.dragIds[grabbedIndex]);
    this.followers.begin(this.store.getState(), this.mapSize(), this.dragState.dragIds);
    this.dragState.current = {};
  }

  /** The walls this drag stops at: once they hold they hold until the drop, so a peek key let go before the pointer sends no token through one. */
  private dragWalls(): SessionDragWalls | null {
    return (this.dragState.walls ??= sessionDragWalls(this.store.getState(), this.mapSize(), this.audience?.showsPlayers() ?? false));
  }

  /** A Shift-drag past the threshold: the held tokens turn to look at the pointer, where they stand. */
  private beginTurn(): void {
    this.turnDrag ??= new TokenTurnDrag(this.viewport, this.store, () => cssColorToHexNumber(getObsidianAccentColor()));
    this.turnDrag.begin(this.dragState.dragIds.flatMap((id) => {
      const at = this.dragState.initialPositions[id];
      return at ? [{ id, at, diameter: this.getTokenSprite?.(id)?.tokenSize ?? 70 }] : [];
    }));
  }

  /** Ends a Shift-drag's turn: kept as one undo step, or turned back (`keep` false) with none. */
  private endTurn(keep: boolean): void {
    this.dragState.isDragging = false;
    if (keep) this.turnDrag?.end();
    else this.turnDrag?.cancel();
    this.cleanupDragListeners();
    this.dragState.turnsOnDrag = false;
    this.resetGesture();
  }

  /** The chevrons of a turn under way: the GM's alone (`markerLayers`). */
  public turnLayers(): Container[] {
    return this.turnDrag ? [this.turnDrag.layer] : [];
  }

  /** Swaps the drag over to fresh copies of the dragged tokens, which then become the selection. */
  private dragCopiesInstead(): void {
    const copies = copyDragSelection(this.store, this.dragState.dragIds, this.dragState.initialPositions, !this.dragState.selectsOnRelease);
    if (!copies) return;
    this.dragState.dragIds = copies.ids;
    this.dragState.initialPositions = copies.initialPositions;
  }

  private startDragRuler(tokenId: string | undefined): void {
    const origin = tokenId ? this.dragState.initialPositions[tokenId] : undefined;
    if (!tokenId || !origin) return;
    this.dragState.rulerTokenId = tokenId;
    this.dragRuler?.begin(tokenId, origin);
  }

  private throttledUIUpdate = (): void => {
    if (!this.dragState.pendingUpdate) return;
    this.dragState.pendingUpdate = false;
    delete this.dragState.animationFrameId;
    
    // Emit drag update event
    window.dispatchEvent(new CustomEvent('atlas-tokens-drag-update', { 
      detail: { tokenIds: this.dragState.dragIds } 
    }));
    
    // Trigger selection overlay update
    this.onSelectionUpdate?.();
  };

  private cleanupDragListeners(): void {
    this.moves.clear();
    this.viewport.off('pointermove', this.onPointerMove, this);
    this.viewport.off('pointerup', this.onPointerUp, this);
    this.viewport.off('pointerupoutside', this.onPointerUp, this);
    this.lostPointerTargets?.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.lostPointerTargets?.win?.removeEventListener('blur', this.dropWhereItIs);
    this.lostPointerTargets = null;
  }

  private onPointerUp = (e: FederatedPointerEvent): void => {
    this.moves.flush();
    this.endDrag(this.viewport.toWorld(e.global), { x: e.clientX, y: e.clientY, doc: this.viewport.options?.events?.domElement?.ownerDocument });
  };

  /**
   * Ends the press or drag with the pointer at `worldPos`: a drag drops its tokens there, as one undo
   * step. `menuAt` is where a choice of levels opens for tokens dropped into an elevator (none for a
   * pointer that was lost), whose pick joins that step.
   */
  private endDrag(worldPos: { x: number; y: number }, menuAt: StairsMenuPlace | null = null): void {
    if (!this.dragState.isDragging) return;
    if (this.dragState.turnsOnDrag && this.dragState.hasMoved) {
      this.endTurn(true);
      return;
    }
    const wasDrag = this.dragState.hasMoved;
    let stepHeld = false;

    try {
      this.dragState.isDragging = false;
      
      // Check if this was a click (no significant movement)
      if (!this.dragState.hasMoved && this.dragState.clickToken) {
        // A click selects a token the press found outside the selection
        const { id } = this.dragState.clickToken;
        if (this.dragState.selectsOnRelease) this.store.getState().setSelection([id]);
        else if (this.dragState.deselectsOnRelease) this.store.getState().setSelection(this.store.getState().selectedIds.filter((selected) => selected !== id));
        if (!this.dragState.deselectsOnRelease) runUntracked(this.store, () => this.store.getState().raiseTokens?.([id]));
        this.cleanupDragListeners();
        this.viewport.plugins.resume('drag');
        delete this.dragState.clickToken;
        this.dragState.hasMoved = false;
        return;
      }
      
      // This was a drag
      this.store.getState().setIsDragging(false);
      
      // Clean up event listeners
      this.cleanupDragListeners();
      
        if (this.dragState.animationFrameId) {
        window.cancelAnimationFrame(this.dragState.animationFrameId);
        delete this.dragState.animationFrameId;
      }
      
      // Calculate final positions
      const dx = worldPos.x - this.dragState.dragStartPointer.x;
      const dy = worldPos.y - this.dragState.dragStartPointer.y;
      
      const tokenUpdates: Array<{id: string, x: number, y: number}> = [];
      const state = this.store.getState();
      const snapToGrid = (state.grid?.snapToGrid ?? true) && toolSwitch(state, 'selectSnap');
      const tokens = mapTokens(levelObjects(state));
      const walls = this.dragWalls();
      const { current = {} } = this.dragState;
      
      for (const id of this.dragState.dragIds) {
        const initPos = this.dragState.initialPositions[id];
        if (!initPos) continue;
        
        const newX = initPos.x + dx;
        const newY = initPos.y + dy;
        const size = tokens[id]?.size || 1;
        
        // With walls the token comes to rest before them and snaps only to a place it reaches
        // (back where it was taken from when it reaches none); otherwise it snaps to the grid if enabled.
        const finalPos = walls
          ? walls.drop(state, { id, size, ...(current[id] ?? initPos) }, { x: newX, y: newY }) ?? initPos
          : snapToGrid
            ? this.gridSystem.snapTokenCenter(newX, newY, size)
            : { x: newX, y: newY };
        
        // The token, with its resource bars and nameplate, glides from the pointer to where it snaps
        this.places?.glide(id, finalPos.x, finalPos.y);
        
        tokenUpdates.push({id, x: finalPos.x, y: finalPos.y});
      }
      
      // What each token moved counts for its turn, in the drop's own undo step.
      this.dragRuler?.countDrop(tokenUpdates.flatMap(({ id, x, y }) => {
        const from = this.dragState.initialPositions[id];
        return from ? [{ id, from, to: { x, y } }] : [];
      }));
      const along = this.followers.drop(state, tokenUpdates);
      for (const { id, at, path } of along) {
        this.places?.glide(id, at.x, at.y);
        this.dragRuler?.countWay(id, path);
      }
      if (tokenUpdates.length > 0) stepHeld = dropTokensOnStairs(this.store, tokenUpdates, menuAt, this.artFloors?.(), along.map(({ id, at }) => ({ id, ...at })));
      
      // Update UI
      this.onSelectionUpdate?.();
      
      // Update handle positions
      this.updateHandlePositions?.();
      
    } catch (error) {
      console.error('[InteractionController] Error in onPointerUp handler:', error);
    } finally {
      if (wasDrag && !stepHeld) endHistoryTransaction(this.store);
      this.dragRuler?.end();
      delete this.dragState.rulerTokenId;
      delete this.dragState.walls;
      delete this.dragState.current;

      this.cleanupDragListeners();
      this.resetGesture();
    }
  }

  private resetGesture(): void {
    this.viewport.plugins.resume('drag');
    this.dragState.pendingUpdate = false;
    this.dragState.hasMoved = false;
    delete this.dragState.clickToken;
    this.dragState.selectsOnRelease = false;
    this.dragState.deselectsOnRelease = false;
    this.onTokensLiftedChange?.([]);
    this.reportHeld([], false);
  }

  /** The store notes where the held tokens stand (`holdTokens`: sight waits there for the drop); then the token UI. */
  private reportHeld(tokenIds: string[], moving: boolean): void {
    holdTokens(this.store, tokenIds);
    this.onTokensHeldChange?.(tokenIds, moving);
  }

  /** What this view gives the actions of a token (`tokenActions`). */
  private actionHost(): TokenActionHost {
    return {
      store: this.store,
      app: this.obsApp,
      grid: this.gridSystem,
      isPlayerView: this.isPlayerView,
      movement: this.movement,
      touch: deviceProfile().pointer === 'coarse',
      conditions: () => this.conditionDefsProvider?.() ?? [],
      resources: () => this.resourceDefsProvider(),
      editToken: (token) => this.showEditTokenModal(token),
      changeResource: (at, resourceName, count, apply) => this.openSelectionEditor(at, resourceName, count, apply),
      paste: () => pasteAtViewCentre(this.store, this.viewport),
      preview: (character, at) => this.eventBus.emit(OPEN_PREVIEW_EVENT, {
        pin: tokenPreviewAnchor(character, character.statblockPath ?? ''),
        screenX: at.x,
        screenY: at.y,
      }),
    };
  }

  /**
   * What can be done with the token and the selection it belongs to: the rows of its context menu
   * and the buttons of the bar above a selection. `at` is where the menu opens, in the window.
   */
  public tokenActions(tokenId: string, at: { x: number; y: number }): SelectionAction[] {
    const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
    return token && !this.isPlayerView ? tokenActions(this.actionHost(), token, at) : [];
  }

  private showContextMenu(token: TokenEntity, e: FederatedPointerEvent): void {
    const at = { x: e.clientX, y: e.clientY };
    openContextMenuGlobal(selectionMenu(tokenActions(this.actionHost(), token, at), closeContextMenuGlobal), at);
  }

  // Callbacks setup
  
  setSelectionUpdateCallback(callback: () => void): void {
    this.onSelectionUpdate = callback;
  }

  setTokenSpriteProvider(provider: (tokenId: string) => TokenGroupContainer | null): void {
    this.getTokenSprite = provider;
  }

  /** Where the view draws its tokens (`TokenPlaces`): a drag puts its tokens under the pointer and glides them to where they are dropped. */
  setTokenPlaces(places: Pick<TokenPlaces, 'put' | 'glide'>): void {
    this.places = places;
  }

  /** What the view draws of the levels' maps (`ArtFloors`): a token dropped where a level below shows falls to it. */
  setArtFloors(provider: (() => ArtFloors | undefined) | undefined): void {
    this.artFloors = provider;
  }

  /** The map's size in world pixels (`sessionDragWalls`). */
  setMapSize(read: () => MapSize | null): void {
    this.mapSize = read;
  }

  setAudience(audience: Pick<CanvasAudience, 'showsPlayers'>): void {
    this.audience = audience;
  }

  setHandlePositionUpdater(updater: () => void): void {
    this.updateHandlePositions = updater;
  }

  /**
   * Receives the tokens the pointer holds: the ones a press would newly select, then, `moving`, every
   * dragged token once a drag starts, and none on release.
   */
  setTokensHeldCallback(callback: (tokenIds: string[], moving: boolean) => void): void {
    this.onTokensHeldChange = callback;
  }

  /** Receives the tokens pressed or dragged, which rise to the top of the pile until release. */
  setTokensLiftedCallback(callback: (tokenIds: string[]) => void): void {
    this.onTokensLiftedChange = callback;
  }

  setTokenMovement(movement: TokenMovement): void {
    this.movement = movement;
  }

  setDragRuler(ruler: DragRuler): void {
    this.dragRuler = ruler;
  }

  /** What a press on the bar of resource `key` changes: the selected tokens, two or more, and that resource. */
  private selectionOffer(key: string): SelectionResource & { targets: string[] } | null {
    if (this.isPlayerView) return null;
    const state = this.store.getState();
    const tokens = mapTokens(levelObjects(state));
    const targets = state.selectedIds.filter((id) => tokens[id] !== undefined);
    if (targets.length < 2) return null;
    const offered = selectionResources(tokens, targets, this.resourceDefsProvider()).find(({ definition }) => definition.key === key);
    return offered ? { targets, ...offered } : null;
  }

  /** Whether a press on the bar of resource `key` would change it for the selection. */
  public offersSelectionResource(key: string): boolean {
    return this.selectionOffer(key) !== null;
  }

  /**
   * A press on the bar of resource `key` of a token in a selection of two or more: the popover of
   * one change for every selected token that holds it. False where the press means nothing here.
   */
  public pressSelectionResource(key: string, at: { x: number; y: number }, onClose?: () => void): boolean {
    const offer = this.selectionOffer(key);
    if (!offer) return false;
    this.openSelectionEditor(at, offer.definition.name, offer.count, (amount) => (
      applySelectionResourceChange(this.store, offer.targets, this.resourceDefsProvider(), key, amount)
    ), onClose);
    return true;
  }

  private openSelectionEditor(
    at: { x: number; y: number }, resourceName: string, count: number, onCommit: (amount: number) => void, onClose?: () => void,
  ): void {
    this.selectionEditing ??= new SelectionResourceEditing(this.viewport.options.events.domElement);
    this.selectionEditing.open({ at, resourceName, count, onCommit, ...(onClose && { onClose }) });
  }

  private showEditTokenModal(token: TokenEntity): void {
    const canvas = this.viewport.options?.events?.domElement;
    openEditTokenModal(token, this.store, this.obsApp, this.resourceDefsProvider(), canvas?.ownerDocument);
  }

  /** Shows the last move of a drag now, for a view about to go: its frame may never come. */
  readonly showLastMove = (): void => this.moves.flush();

  destroyAll(): void {
    // A drag interrupted by teardown must not leave its transaction open (a turn closes its own)
    const turning = this.turnDrag?.turning ?? false;
    this.turnDrag?.destroy();
    this.turnDrag = null;
    if (this.dragState.hasMoved && !turning) endHistoryTransaction(this.store);
    this.onTokensLiftedChange?.([]);
    holdTokens(this.store, []);
    this.dragRuler?.end();
    this.selectionEditing?.close();

    // Remove any active viewport listeners using the same cleanup method
    this.cleanupDragListeners();
    
    // Clean up animation frame
    if (this.dragState.animationFrameId) {
      window.cancelAnimationFrame(this.dragState.animationFrameId);
    }
    
    // Reset state
    this.dragState = {
      isDragging: false,
      dragIds: [],
      dragStartPointer: { x: 0, y: 0 },
      initialPositions: {},
      pendingUpdate: false,
      hasMoved: false
    };
  }
}

/** What a token's statblock preview is anchored to: the token, with the vitals the preview mirrors. */
function tokenPreviewAnchor(token: Extract<TokenEntity, { kind: 'character' }>, notePath: string): TokenPreviewAnchor {
  return {
    id: token.id,
    notePath,
    x: token.x,
    y: token.y,
    type: 'token',
    name: token.name,
    resources: token.resources,
    imagePath: token.imagePath,
    ringColor: token.ringColor,
    showRing: token.showRing,
  };
}
