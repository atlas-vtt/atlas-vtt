import { type Container, FederatedPointerEvent } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import type { ViewAtlasState } from '../storeFactory';
import type { StoreApi } from 'zustand';
import { getTokenRingCenterRadius } from './token-renderer/tokenRingMetrics';
import { computeTokenPixelSize, computeTokenStrokeWidth, resizedTokenSize, tokenDiameterInCells, tokenHandlePlace } from './token-renderer/tokenSizing';
import { createTokenHandle } from './token-renderer/tokenHandle';
import { HeightChip } from './token-renderer/HeightChip';
import type { MapButton } from './MapButton';
import { findTokenGroup } from './token-renderer/findTokenGroup';
import { destroyTree } from './utils/destroyTree';
import { resizedTokenCenter } from '../grid/gridPlacement';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';
import { TOKEN_RESIZE_ENDED, TOKEN_RESIZE_STARTED, TOKEN_SIZE_CHANGING, TOKEN_TURN_ENDED, TOKEN_TURN_STARTED, TOKENS_DRAG_UPDATE, TOKENS_RESIZE_UPDATE } from './tokenTurnEvents';

export class TokenResizeUI {
  private viewport: Viewport;
  private store: StoreApi<ViewAtlasState>;
  private resizeHandles: Map<string, { left: MapButton; right: MapButton }> = new Map();
  
  private readonly readout = new HeightChip();
  /** Where a token's handles are drawn: above every token, in a container that stands where the token does; in its own group until told. */
  public hostOf: (tokenId: string, group: Container) => Container = (_, group) => group;

  // Resize state
  private isResizing: boolean = false;
  private isHiddenDuringRotation: boolean = false;
  private resizingTokenIds: string[] = [];
  private resizeStartX: number = 0;
  private initialSizes: Record<string, number> = {};
  private startSizes: Record<string, number> = {}; // For undo/redo
  private hasResized: boolean = false; // Track if any resize occurred
  private temporarySizes: Record<string, number> = {}; // Track temp sizes during drag
  private activeHandle: 'left' | 'right' | null = null;
  
  constructor(viewport: Viewport, store: StoreApi<ViewAtlasState>) {
    this.viewport = viewport;
    this.store = store;
    
    // Listen for resize events to update handle positions
    window.addEventListener(TOKENS_RESIZE_UPDATE, this.onResizeUpdate);
    window.addEventListener(TOKENS_DRAG_UPDATE, this.onTokenDragUpdate);
    
    // Listen for rotation events to hide/show resize handles
    window.addEventListener(TOKEN_TURN_STARTED, this.onRotationStarted);
    window.addEventListener(TOKEN_TURN_ENDED, this.onRotationEnded);
  }
  
  /**
   * Get temporary size for a token during resize
   */
  public getTemporarySize(tokenId: string): number | undefined {
    return this.temporarySizes[tokenId];
  }
  
  public get isCurrentlyResizing(): boolean {
    return this.isResizing;
  }
  
  /**
   * Show resize handles for selected tokens
   */
  public showHandles(tokenIds: string[], tokenContainers?: Record<string, Container>): void {
    // Don't show handles if hidden during rotation
    if (this.isHiddenDuringRotation) {
      return;
    }
    
    // Hide all existing handles first
    this.hideAllHandles();
    
    // Create handles for each selected token
    for (const tokenId of tokenIds) {
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      if (!token) continue;
      
      // Get the token container if provided
      const group = tokenContainers?.[tokenId];
      if (!group) {
        console.warn(`[TokenResizeUI] No token container found for ${tokenId}`);
        continue;
      }
      const tokenContainer = this.hostOf(tokenId, group);
      
      // Create left and right handles and add them to the token container
      const leftHandle = this.createResizeHandle('left');
      const rightHandle = this.createResizeHandle('right');
      
      // Ensure handles are on top
      leftHandle.zIndex = 1000;
      rightHandle.zIndex = 1000;
      
      this.resizeHandles.set(tokenId, { left: leftHandle, right: rightHandle });
      tokenContainer.addChild(leftHandle);
      tokenContainer.addChild(rightHandle);
      
      // Force sort to ensure handles are on top
      tokenContainer.sortChildren();
      
      // Position will be updated in updateHandlePositions
    }
    
    // Update positions
    this.updateHandlePositions();
  }
  
  /**
   * Hide all resize handles
   */
  public hideAllHandles(): void {
    this.readout.view.removeFromParent();
    for (const [, handles] of this.resizeHandles) {
      if (handles.left.parent) {
        handles.left.parent.removeChild(handles.left);
      }
      if (handles.right.parent) {
        handles.right.parent.removeChild(handles.right);
      }
      destroyTree(handles.left);
      destroyTree(handles.right);
    }
    this.resizeHandles.clear();
  }
  
  /**
   * Update handle positions based on token positions and sizes
   */
  public updateHandlePositions(tokenSprites?: Record<string, Container>): void {
    for (const [tokenId, handles] of this.resizeHandles) {
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      if (!token) continue;
      
      const gridSize = this.store.getState().grid?.size || 70;

      // Get current size - check for temporary size during drag
      const tempSize = this.temporarySizes[tokenId];
      const currentSize = tempSize !== undefined ? tempSize : (token.size || 1);
      
      // Calculate token ring center radius (must match SpriteFactory.createTokenRing)
      const gridStrokeWidth = computeTokenStrokeWidth(gridSize);
      const spriteSize = computeTokenPixelSize(gridSize, currentSize);
      const ringScale = this.store.getState().tokenSettings?.tokenRingSize ?? 1;
      const ringTokenSize = spriteSize * ringScale;
      const ringCenterRadius = getTokenRingCenterRadius(ringTokenSize, gridStrokeWidth, ringScale);
      
      // Handles sit on the ring's left and right, independent of the token's rotation,
      // matching the horizontal drag that resizes the token.
      const { scale, radius } = tokenHandlePlace(spriteSize, ringCenterRadius, this.viewport.scale.x, token.conditions?.length ?? 0);
      handles.left.scale.set(scale);
      handles.right.scale.set(scale);
      handles.left.position.set(-radius, 0);
      handles.right.position.set(radius, 0);
      this.showReadout(handles.left.parent, tempSize, ringCenterRadius);
    }
  }
  
  /** What the drag has made of the token, in cells, under it; nothing without a drag. */
  private showReadout(token: Container | null, size: number | undefined, ringRadius: number): void {
    const cells = size === undefined ? 0 : tokenDiameterInCells(size);
    const side = { 0.5: '\u00bd', 0.75: '\u00be' }[cells] ?? String(cells);
    this.readout.write(token && cells > 0 ? `${side} \u00d7 ${side}` : '');
    this.readout.view.visible = token !== null && cells > 0;
    if (!token || cells === 0) return;
    token.addChild(this.readout.view);
    this.readout.view.zIndex = 1000;
    this.readout.placeUnder(ringRadius, 1 / this.viewport.scale.x, 0);
  }

  private createResizeHandle(direction: 'left' | 'right'): MapButton {
    // It stays forward while it resizes its token, wherever the pointer goes
    const handle = createTokenHandle('resize', 'ew-resize', () => this.isResizing);

    // Add resize interaction
    handle.on('pointerdown', (e) => {
      e.stopPropagation();
      this.startResize(e, direction);
      handle.setHeld(true);
    });
    
    return handle;
  }
  
  /**
   * Start resizing tokens
   */
  private startResize(e: FederatedPointerEvent, direction: 'left' | 'right'): void {
    this.isResizing = true;
    this.hasResized = false;
    this.activeHandle = direction;
    
    // Get all selected token IDs
    const selectedIds = this.store.getState().selectedIds;
    this.resizingTokenIds = selectedIds;
    
    // Hide other UI elements during resize
    window.dispatchEvent(new CustomEvent(TOKEN_RESIZE_STARTED, {
      detail: { tokenIds: this.resizingTokenIds }
    }));
    
    // Store initial sizes and positions
    const worldPos = this.viewport.toWorld(e.global);
    this.resizeStartX = worldPos.x;
    
    for (const tokenId of this.resizingTokenIds) {
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      if (token) {
        // Get current size or default to 1
        const currentSize = token.size || 1;
        this.initialSizes[tokenId] = currentSize;
        this.startSizes[tokenId] = currentSize; // For undo/redo
      }
    }
    
    // Change cursor
    this.viewport.cursor = 'ew-resize';
    for (const handles of this.resizeHandles.values()) {
      handles.left.cursor = 'ew-resize';
      handles.right.cursor = 'ew-resize';
    }
    
    // Set up event listeners
    this.viewport.on('pointermove', this.onResizeMove);
    this.viewport.on('pointerup', this.onResizeEnd);
    this.viewport.on('pointerupoutside', this.onResizeEnd);
    this.viewport.on('pointercancel', this.onResizeCancel);
  }

  /** The press on the handle is lost (a second finger, a touch the system took): the tokens keep the size they had. */
  private onResizeCancel = (e: FederatedPointerEvent): void => {
    if (!this.isResizing) return;
    const tokenIds = [...this.resizingTokenIds];
    this.hasResized = false;
    this.onResizeEnd(e);
    // Drawn again without the size the drag showed
    window.dispatchEvent(new CustomEvent(TOKENS_RESIZE_UPDATE, { detail: { tokenIds } }));
  };
  
  /**
   * Handle resize movement
   */
  private onResizeMove = (e: FederatedPointerEvent): void => {
    if (!this.isResizing) return;
    
    // Calculate resize delta
    const worldPos = this.viewport.toWorld(e.global);
    const deltaX = worldPos.x - this.resizeStartX;
    
    // Calculate size change based on drag distance
    const gridSize = this.store.getState().grid?.size || 70;
    const deltaUnits = deltaX / gridSize;
    
    // Apply direction modifier (left handle decreases size, right increases)
    const directionModifier = this.activeHandle === 'left' ? -1 : 1;
    const sizeChange = deltaUnits * directionModifier;
    
    // Each half-cell of pointer travel advances one size, including Small and Tiny.
    const steps = Math.round(sizeChange * 2);
    
    // Update all selected tokens WITHOUT creating undo states
    const updates: Array<{ id: string; size: number }> = [];
    let anyChanged = false;
    
    for (const tokenId of this.resizingTokenIds) {
      const initialSize = this.initialSizes[tokenId] || 1;
      const newSize = resizedTokenSize(initialSize, steps);
      
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      const lastTempSize = this.temporarySizes[tokenId];
      if (token && lastTempSize !== newSize) {
        anyChanged = true;
        updates.push({ id: tokenId, size: newSize });
      }
    }
    
    // Only update if there were actual changes
    if (anyChanged) {
      this.hasResized = true;
      
      // Store temporary sizes for visual updates
      for (const update of updates) {
        this.temporarySizes[update.id] = update.size;
      }
      
      // Trigger a re-render of tokens to show the resize
      window.dispatchEvent(new CustomEvent(TOKENS_RESIZE_UPDATE, { 
        detail: { tokenIds: updates.map(u => u.id) } 
      }));
    }
    
    // Update handle positions
    this.updateHandlePositions();
    
    // Also trigger rotation handle update since token size changed
    window.dispatchEvent(new CustomEvent(TOKEN_SIZE_CHANGING, { 
      detail: { tokenIds: updates.map(u => u.id) } 
    }));
  };
  
  private onResizeEnd = (e: FederatedPointerEvent): void => {
    if (!this.isResizing) return;
    
    let pendingUpdates: Array<{ id: string; changes: { size: number; x: number; y: number } }> = [];
    // If resize occurred, create a single undo state for all resizes
    if (this.hasResized) {
      const state = this.store.getState();
      const { grid } = state;
      const objects = levelObjects(state);
      
      for (const tokenId of this.resizingTokenIds) {
        const tempSize = this.temporarySizes[tokenId];
        const startSize = this.startSizes[tokenId] || 1;
        const token = mapTokens(objects)[tokenId];
        
        // Check if size actually changed from start
        if (token && tempSize !== undefined && tempSize !== startSize) {
          const center = resizedTokenCenter(token, startSize, tempSize, grid);
          pendingUpdates.push({ id: tokenId, changes: { size: tempSize, x: center.x, y: center.y } });
        }
      }
    }
    
    // Store the token IDs before clearing resize state
    const resizedTokenIds = [...this.resizingTokenIds];
    
    this.isResizing = false;
    this.resizingTokenIds = [];
    this.initialSizes = {};
    this.startSizes = {};
    this.hasResized = false;
    this.temporarySizes = {};
    this.activeHandle = null;
    
    // Commit after clearing temporary sizes so TokenRenderer's store subscriber
    // applies the final size instead of deferring to a temp override.
    if (pendingUpdates.length > 0) {
      this.store.getState().updateTokens(pendingUpdates);
    }

    // Show other UI elements again after resize completes
    window.dispatchEvent(new CustomEvent(TOKEN_RESIZE_ENDED, {
      detail: { tokenIds: resizedTokenIds }
    }));
    
    // Reset cursor
    this.viewport.cursor = 'default';
    for (const handles of this.resizeHandles.values()) {
      handles.left.cursor = 'ew-resize';
      handles.right.cursor = 'ew-resize';
      for (const handle of [handles.left, handles.right]) {
        handle.setEmphasised(false);
        handle.setHeld(false);
      }
    }
    
    // Remove event listeners
    this.viewport.off('pointermove', this.onResizeMove);
    this.viewport.off('pointerup', this.onResizeEnd);
    this.viewport.off('pointerupoutside', this.onResizeEnd);
    this.viewport.off('pointercancel', this.onResizeCancel);
  };
  
  /**
   * Handle resize update events
   */
  private onResizeUpdate = (): void => {
    // Update handle positions when tokens resize
    this.updateHandlePositions();
  };
  
  /**
   * Handle token drag update events
   */
  private onTokenDragUpdate = (): void => {
    // Update handle positions when tokens are dragged
    this.updateHandlePositions();
  };
  
  /**
   * Handle rotation started events - hide resize handles
   */
  private onRotationStarted = (): void => {
    this.isHiddenDuringRotation = true;
    this.hideAllHandles();
  };
  
  /**
   * Handle rotation ended events - show resize handles if tokens are selected
   */
  private onRotationEnded = (): void => {
    this.isHiddenDuringRotation = false;
    // Note: TokenRenderer will handle re-showing handles with proper token containers
  };
  
  /** Paints the handles in the theme's colours. */
  public updateTheme(): void {
    for (const handle of this.getHandles()) handle.paint();
  }
  
  public getHandles(): MapButton[] {
    return [...this.resizeHandles.values()].flatMap(({ left, right }) => [left, right]);
  }

  /**
   * Clean up and destroy
   */
  public destroy(): void {
    this.hideAllHandles();
    this.readout.destroy();
    
    // Remove event listeners
    window.removeEventListener(TOKENS_RESIZE_UPDATE, this.onResizeUpdate);
    window.removeEventListener(TOKENS_DRAG_UPDATE, this.onTokenDragUpdate);
    window.removeEventListener(TOKEN_TURN_STARTED, this.onRotationStarted);
    window.removeEventListener(TOKEN_TURN_ENDED, this.onRotationEnded);
    
    // No container to destroy anymore since handles are children of token containers
  }

  /**
   * Compatibility method for UIManager - shows handles for a single token
   */
  public show(tokenId: string, tokenSize: number): void {
    // Find the token container in the viewport
    const tokenContainer = findTokenGroup(this.viewport, tokenId);
    if (tokenContainer) {
      this.showHandles([tokenId], { [tokenId]: tokenContainer });
    } else {
      console.warn(`[TokenResizeUI] Could not find token container for ${tokenId}`);
    }
  }
  
  /**
   * Compatibility method for UIManager - hides all handles
   */
  public hide(): void {
    this.hideAllHandles();
  }
}
