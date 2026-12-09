import type { ResourceDefsProvider } from '../../resources/resourceTypes';
import type { AtlasSettings } from '../../services/SettingsService';
import type { LayerVisibility } from '../playerSafeFrame';
/**
 * Token UI Manager
 * 
 * Coordinates all UI elements for tokens including health bars, nameplates,
 * controls, rotation handles, and resize handles.
 */

import { Container } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import type { BarsSpan, TokenGroupContainer } from './types';
import type { TokenEntity } from '../../types';
import type { ViewAtlasState, ViewAtlasStore } from '../../storeFactory';
import { TokenUIRenderer } from '../TokenUIRenderer';
import { TOKEN_UI_Z_INDEX, TokenControlsUI } from '../TokenControlsUI';
import { TokenRotationUI } from '../TokenRotationUI';
import { TokenResizeUI } from '../TokenResizeUI';
import type { ConditionDefinition } from '../../types/collectionSettingsTypes';
import type { MeasurementSettings } from '../../grid/measurementFormat';
import { destroyTree } from '../utils/destroyTree';
import { viewportDocument } from '../utils/viewportDocument';
import { restingTokenUIScale } from './tokenSizing';
import { levelObjects } from '../../levels/levelObjects';
import { mapTokens } from '../../tokens/offMap';

export class UIManager {
  private viewport: Viewport;
  private store: ViewAtlasStore;
  private viewId: string;
  private isPlayerView: boolean;
  
  // UI containers and renderers
  private uiContainer: Container;
  private playerUIContainer: Container | null = null;
  private playerTokenUIs: Record<string, TokenUIRenderer> = {};
  private playerFrameZoom = 1;
  private tokenUIs: Record<string, TokenUIRenderer> = {};
  /** Each token's place in the pile (`TokenRenderer`), which its UIs, the GM's and the players', follow. */
  private readonly pilePlaces = new Map<string, number>();
  /** The canvas shows the players' view (session view, the peek): token UIs draw what players see. */
  private playersView = false;
  private tokenControlsUI?: TokenControlsUI;
  private readonly selectionBar: { hovered: string | null; active: string | null } = { hovered: null, active: null };
  /** The token whose bars show their +/- buttons, whose wheels make room for them. */
  private barButtonsTokenId: string | null = null;
  private barButtonsSpan: number | undefined;
  private tokenRotationUI?: TokenRotationUI;
  private tokenResizeUI?: TokenResizeUI;
  
  // Condition definitions provider — forwarded to each TokenUIRenderer
  public conditionDefsProvider: (() => ConditionDefinition[]) | null = null;
  /** The resources of the map's collection; read on every draw, so set it before tokens are created. */
  public resourceDefsProvider: ResourceDefsProvider = () => [];
  /** What the map measures in, for the tokens' height chips. */
  public measurementProvider: (() => MeasurementSettings) | null = null;
  /** Whether players see names while the canvas is the table's picture (`TokenUIRenderer.tableNameplates`). */
  public tableNameplates: (() => boolean | undefined) | null = null;
  /** Called once the handles and controls of a new selection stand: the selection highlight passes behind them. */
  public onSelectionUIChange: (() => void) | null = null;
  /** A token's UI may reach elsewhere in the world (`TokenUIRenderer.onExtentChange`). */
  public onUIExtentChange: ((tokenId: string) => void) | null = null;

  // Hover handlers for UI elements
  private uiHoverHandlers: Record<string, { over: () => void; out: () => void }> = {};
  private _prevHoverId: string | null = null;
  private _prevModifier = false;
  
  // Store unsubscribe functions
  private unsubscribeSelection?: () => void;
  private unsubscribeSettings?: () => void;
  private unsubscribeGrid?: () => void;
  private unsubscribeViewport?: () => void;

  constructor(
    viewport: Viewport,
    store: ViewAtlasStore,
    viewId: string,
    isPlayerView: boolean = false
  ) {
    this.viewport = viewport;
    this.store = store;
    this.viewId = viewId;
    this.isPlayerView = isPlayerView;
    
    // Create UI container for non-rotating elements: a render group, as the tokens' (`TokenRenderer`)
    this.uiContainer = new Container({ isRenderGroup: true });
    this.uiContainer.sortableChildren = true;
    this.uiContainer.eventMode = 'passive'; // UI should not block token interactions
    this.uiContainer.interactiveChildren = true;
    this.uiContainer.zIndex = TOKEN_UI_Z_INDEX;
    this.viewport.addChild(this.uiContainer);
    
    // Force viewport to sort children to ensure proper z-ordering
    this.viewport.sortChildren();
    
    // Token controls are DM-only
    if (!this.isPlayerView) {
      this.tokenControlsUI = new TokenControlsUI(this.viewport, this.store);
      this.tokenControlsUI.resourceDefsProvider = () => this.resourceDefsProvider();
      this.tokenControlsUI.slotsProvider = (tokenId) => this.tokenUIs[tokenId]?.getResourceSlots() ?? [];
      this.tokenControlsUI.wheelAnchorProvider = (tokenId) => this.tokenUIs[tokenId]?.getWheelAnchor() ?? null;
      this.tokenControlsUI.onBarButtonsChange = (tokenId, span) => this.setBarButtonsToken(tokenId, span);
      this.tokenRotationUI = new TokenRotationUI(this.viewport, this.store);
      this.tokenResizeUI = new TokenResizeUI(this.viewport, this.store);
      
      // Set up cross-references between rotation and resize UI
      this.tokenRotationUI.setResizeUI(this.tokenResizeUI);
    }
    
    // Set up subscriptions
    this.setupSubscriptions();
  }

  private setupSubscriptions(): void {
    // Subscribe to selection changes
    this.unsubscribeSelection = this.store.subscribe(
      (state: ViewAtlasState) => state.selectedIds,
      (selectedIds: string[]) => this.updateSelectionUI(selectedIds)
    );
    
    // Subscribe to token settings changes
    this.unsubscribeSettings = this.store.subscribe(
      (state: ViewAtlasState) => state.tokenSettings,
      () => this.updateAllTokenSettings()
    );
    
    // Subscribe to grid changes to reposition selection controls/handles
    this.unsubscribeGrid = this.store.subscribe(
      (state: ViewAtlasState) => state.grid,
      () => this.refreshSelectionControls()
    );

    // A selected token's bars keep their size on screen, so they follow the zoom like map pins
    const onZoom = (): void => {
      for (const ui of Object.values(this.tokenUIs)) ui.refreshScale();
    };
    this.viewport.on('zoomed', onZoom);
    this.viewport.on('zoomed-end', onZoom);
    this.unsubscribeViewport = (): void => {
      this.viewport.off('zoomed', onZoom);
      this.viewport.off('zoomed-end', onZoom);
    };
  }

  createTokenUI(tokenId: string, container: TokenGroupContainer, token: TokenEntity): TokenUIRenderer | null {
    // Only create UI for character tokens
    if (token.kind !== 'character') {
      return null;
    }
    
    const ui = new TokenUIRenderer(this.store, this.viewport.options?.ticker, viewportDocument(this.viewport));
    ui.conditionDefsProvider = this.conditionDefsProvider;
    ui.resourceDefsProvider = () => this.resourceDefsProvider();
    ui.measurementProvider = this.measurementProvider;
    ui.tableNameplates = this.tableNameplates;
    ui.zoomProvider = () => this.viewport.scale.x;
    ui.onScaleChange = (scale) => this.tokenControlsUI?.setScaleFor(tokenId, scale);
    ui.onExtentChange = () => this.onUIExtentChange?.(tokenId);
    ui.setPlayersView(this.playersView);
    this.tokenUIs[tokenId] = ui;
    ui.setPilePlace(this.pilePlaces.get(tokenId) ?? 0);
    
    const uiElement = ui.getContainer();
    this.uiContainer.addChild(uiElement);
    
    // Initial update, where the token is drawn
    ui.update(token, container.tokenSize || 70);
    uiElement.position.copyFrom(container.position);
    
    // Set up hover handlers for the UI
    this.setupUIHoverHandlers(tokenId, container);
    
    return ui;
  }

  updateTokenUI(tokenId: string, token: TokenEntity): void {
    const ui = this.tokenUIs[tokenId];
    if (!ui || token.kind !== 'character') {
      return;
    }
    
    const tokenSprite = this.getTokenSprite(tokenId);
    if (!tokenSprite) {
      return;
    }
    
    // The token's diameter, not its art's: unframed art has its own shape and reaches past it
    ui.update(token, tokenSprite.tokenSize || 70);
  }

  updateSelectionUI(selectedTokenIds: string[]): void {
    this.markSelectionBars();
    // Update TokenControlsUI based on selection
    if (this.tokenControlsUI) {
      if (selectedTokenIds.length === 1) {
        const tokenId = selectedTokenIds[0];
        if (tokenId) {
          const tokenSprite = this.getTokenSprite(tokenId);
          if (tokenSprite) {
            const tokenSize = tokenSprite.tokenSize || 70;
            this.tokenControlsUI.show(
              tokenId,
              tokenSprite.position.x,
              tokenSprite.position.y,
              tokenSize,
              this.barScale(tokenId)
            );
          }
        }
      } else {
        this.tokenControlsUI.hide();
      }
    }
    
    // Update rotation UI based on selection
    if (this.tokenRotationUI) {
      if (selectedTokenIds.length === 1) {
        const tokenId = selectedTokenIds[0];
        if (tokenId) {
          const tokenSprite = this.getTokenSprite(tokenId);
          if (tokenSprite) {
            const tokenSize = tokenSprite.tokenSize || 70;
            this.tokenRotationUI.show(tokenId, tokenSize);
          }
        }
      } else {
        this.tokenRotationUI.hide();
      }
    }
    
    // Update resize UI based on selection
    if (this.tokenResizeUI) {
      if (selectedTokenIds.length === 1) {
        const tokenId = selectedTokenIds[0];
        if (tokenId) {
          const tokenSprite = this.getTokenSprite(tokenId);
          if (tokenSprite) {
            const tokenSize = tokenSprite.tokenSize || 70;
            this.tokenResizeUI.show(tokenId, tokenSize);
          }
        }
      } else {
        this.tokenResizeUI.hide();
      }
    }
    
    // Update selection state for all token UIs
    for (const tokenId in this.tokenUIs) {
      const ui = this.tokenUIs[tokenId];
      if (ui) {
        const isSelected = selectedTokenIds.includes(tokenId);
        ui.setSelectionState(isSelected);
      }
    }
    this.onSelectionUIChange?.();
  }

  /** Re-trigger selection UI to reposition controls/handles after grid changes. */
  private refreshSelectionControls(): void {
    const selectedIds = this.store.getState().selectedIds;
    if (selectedIds.length > 0) {
      this.updateSelectionUI(selectedIds);
    }
  }

  setPilePlace(tokenId: string, place: number): void {
    this.pilePlaces.set(tokenId, place);
    this.tokenUIs[tokenId]?.setPilePlace(place);
    this.playerTokenUIs[tokenId]?.setPilePlace(place);
  }

  destroyTokenUI(tokenId: string): void {
    this.pilePlaces.delete(tokenId);
    const playerUI = this.playerTokenUIs[tokenId];
    if (playerUI) {
      playerUI.getContainer().removeFromParent();
      playerUI.destroy();
      delete this.playerTokenUIs[tokenId];
    }
    const ui = this.tokenUIs[tokenId];
    if (ui) {
      const uiElement = ui.getContainer();
      if (uiElement.parent) {
        uiElement.parent.removeChild(uiElement);
      }
      ui.destroy();
      delete this.tokenUIs[tokenId];
    }
    
    // Clean up hover handlers
    if (this.uiHoverHandlers[tokenId]) {
      delete this.uiHoverHandlers[tokenId];
    }
  }

  /**
   * Destroy all token-specific UIs while preserving singleton controls
   * Used when switching maps to clear token UIs without losing control UI instances
   */
  destroyAllTokenUIs(): void {
    // Destroy all token UIs
    for (const tokenId in this.tokenUIs) {
      this.destroyTokenUI(tokenId);
    }
    // Controls (tokenControlsUI, tokenRotationUI, tokenResizeUI) remain intact
  }

  destroyAll(): void {
    // Destroy all token UIs
    for (const tokenId in this.tokenUIs) {
      this.destroyTokenUI(tokenId);
    }
    
    // Destroy control UIs
    this.tokenControlsUI?.destroy();
    this.tokenRotationUI?.destroy();
    this.tokenResizeUI?.destroy();
    
    // Unsubscribe from stores
    this.unsubscribeSelection?.();
    this.unsubscribeSettings?.();
    this.unsubscribeGrid?.();
    this.unsubscribeViewport?.();
    
    // Remove and destroy UI container
    if (this.uiContainer.parent) {
      this.uiContainer.parent.removeChild(this.uiContainer);
    }
    destroyTree(this.uiContainer);
    if (this.playerUIContainer) destroyTree(this.playerUIContainer);
    this.playerUIContainer = null;
  }

  // Helper methods

  /** Puts a token's UI where its sprite is drawn, and the +/- controls with it while it is the one token selected (`TokenPlaces`). */
  moveWithToken(tokenId: string, x: number, y: number): void {
    this.tokenUIs[tokenId]?.getContainer().position.set(x, y);
    const { selectedIds } = this.store.getState();
    if (selectedIds.length === 1 && selectedIds[0] === tokenId) this.tokenControlsUI?.updatePosition(x, y, this.getTokenSprite(tokenId)?.tokenSize || 70);
  }

  syncUIScale(tokenId: string, tokenSize: number): void {
    const ui = this.tokenUIs[tokenId];
    if (ui) {
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      if (token && token.kind === 'character') {
        ui.update(token, tokenSize);
      }
    }
    const tokenGroup = this.getTokenSprite(tokenId);
    if (tokenGroup) {
      this.tokenControlsUI?.followTokenSize(tokenId, tokenGroup.position.x, tokenGroup.position.y, tokenSize);
    }
  }

  /** Keeps the UI of `tokenIds` at rest while the pointer holds or drags them; the rest are released. */
  setTokensHeld(tokenIds: string[]): void {
    for (const [tokenId, ui] of Object.entries(this.tokenUIs)) ui.setHeld(tokenIds.includes(tokenId));
  }

  /** Scale of `tokenId`'s bars, which its +/- controls match. */
  private setBarButtonsToken(tokenId: string | null, span?: number): void {
    if (tokenId === this.barButtonsTokenId && span === this.barButtonsSpan) return;
    if (tokenId !== this.barButtonsTokenId && this.barButtonsTokenId) this.tokenUIs[this.barButtonsTokenId]?.setBarButtonsShown(false);
    this.barButtonsTokenId = tokenId;
    this.barButtonsSpan = span;
    if (tokenId) this.tokenUIs[tokenId]?.setBarButtonsShown(true, span);
  }

  private barScale(tokenId: string): number {
    return this.tokenUIs[tokenId]?.getUIScale() ?? restingTokenUIScale(this.store.getState().grid?.size ?? 70);
  }

  updateHandlePositions(): void {
    this.tokenRotationUI?.updateHandlePositions();
    this.tokenResizeUI?.updateHandlePositions();
  }

  /**
   * Whether the canvas shows the players' view (session view, the peek): every token's UI then
   * draws the resources players see, its wheels at rest, as the player window does.
   */
  setPlayersView(on: boolean): void {
    if (this.playersView === on) return;
    this.playersView = on;
    for (const ui of Object.values(this.tokenUIs)) ui.setPlayersView(on);
    // The +/- controls sit on the resources just redrawn
    this.updateSelectionUI(this.store.getState().selectedIds);
  }

  /** Shows or hides a token's UI with its token; while hidden, no later update of the token shows it again. */
  setTokenUIVisibility(tokenId: string, visible: boolean): void {
    this.tokenUIs[tokenId]?.setHiddenWithToken(!visible);
  }

  private setupUIHoverHandlers(tokenId: string, tokenGroup: Container): void {
    const ui = this.tokenUIs[tokenId];
    if (!ui) return;
    
    const uiContainer = ui.getContainer();
    
    // UI container must NOT be interactive — it sits at z=100 above tokens
    // and would intercept pointerdown events, blocking click and drag.
    uiContainer.eventMode = 'passive';
    uiContainer.interactiveChildren = false;

    // No pointer event listeners needed — hover state is driven by
    // the map's pointer (`MapPointer`) → UIManager.setHoverState().
  }

  /** Viewport-driven hover state update. Pass null to clear all hover. */
  /** The resource the pointer is on in a selection of two or more; lights it on every selected token. */
  public hoverSelectionBar(key: string | null): void {
    if (this.selectionBar.hovered === key) return;
    this.selectionBar.hovered = key;
    this.markSelectionBars();
  }

  /** The resource whose change for the selection is open; it stays lit until it closes. */
  public setSelectionBarActive(key: string | null): void {
    this.selectionBar.active = key;
    this.markSelectionBars();
  }

  private markSelectionBars(): void {
    const { selectedIds } = this.store.getState();
    const lit = new Set(selectedIds.length > 1 ? selectedIds : []);
    const key = this.selectionBar.active ?? this.selectionBar.hovered;
    for (const [tokenId, ui] of Object.entries(this.tokenUIs)) {
      ui.markResource(lit.has(tokenId) ? key : null, this.selectionBar.active !== null);
    }
  }

  /** The key of the resource one of `tokenIds` draws at `point` on the screen, or null. */
  public resourceAt(tokenIds: readonly string[], point: { x: number; y: number }): string | null {
    for (const tokenId of tokenIds) {
      const key = this.tokenUIs[tokenId]?.resourceAt(point);
      if (key) return key;
    }
    return null;
  }

  public setHoverState(tokenId: string | null, modifierKeyDown = false): void {
    const changed = tokenId !== this._prevHoverId;
    const modChanged = modifierKeyDown !== this._prevModifier;
    this._prevModifier = modifierKeyDown;

    if (!changed && !modChanged) return;

    // Clear previous hover (only if the hovered token changed)
    if (changed && this._prevHoverId) {
      const prevUi = this.tokenUIs[this._prevHoverId];
      if (prevUi) {
        prevUi.setHoverState(false, false);
      }
    }

    if (changed) this._prevHoverId = tokenId;

    // Set / update hover on current token
    if (tokenId) {
      const ui = this.tokenUIs[tokenId];
      if (ui) {
        ui.setHoverState(true, modifierKeyDown);
      }
    }
  }

  /** Redraws every token's condition badges, after the collection's condition definitions changed. */
  public refreshConditions(): void {
    for (const ui of [...Object.values(this.tokenUIs), ...Object.values(this.playerTokenUIs)]) ui.refreshConditions();
  }

  /** Redraws every token's resources, after the collection's resource definitions changed. */
  public refreshResources(): void {
    this.updateAllTokenSettings();
  }

  /** A token is being resized or turned by its handles. */
  public transforming(): boolean {
    return this.tokenResizeUI?.isCurrentlyResizing === true || this.tokenRotationUI?.isCurrentlyRotating === true;
  }

  /** How far a selected token's bars stand out from it, in world units. */
  public bars(tokenId: string): BarsSpan {
    const ui = this.tokenUIs[tokenId];
    return { halfWidth: ui?.getBarsHalfWidth() ?? 0, reach: ui?.getBarsReach() ?? 0 };
  }

  private updateAllTokenSettings(): void {
    // Update all token UIs when settings change
    for (const tokenId in this.tokenUIs) {
      const ui = this.tokenUIs[tokenId];
      const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
      if (ui && token && token.kind === 'character') {
        this.updateTokenUI(tokenId, token);
      }
    }
    // The +/- controls sit on the resources just redrawn
    this.updateSelectionUI(this.store.getState().selectedIds);
  }

  private getTokenSprite(tokenId: string): TokenGroupContainer | null {
    // This will need to be provided by TokenRenderer
    // For now, return null - will be fixed in integration
    return null;
  }

  // Public API for TokenRenderer integration

  setTokenSpriteProvider(provider: (tokenId: string) => TokenGroupContainer | null): void {
    this.getTokenSprite = provider;
  }

  /** The GM's token UI, shown for every token that has any (also those session view hides), and never the players' copy of it. */
  getGmViewLayers(): LayerVisibility[] {
    return [
      { layer: this.uiContainer, visible: true },
      ...(this.playerUIContainer ? [{ layer: this.playerUIContainer, visible: false }] : []),
      ...Object.values(this.tokenUIs).map((ui) => ({ layer: ui.getContainer(), visible: ui.showsContent })),
    ];
  }

  /** Sizes the players' token UIs for a frame at `zoom`, leaving the GM's own UIs untouched. */
  playerUIFor(zoom: number): () => void {
    const next = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    if (next !== this.playerFrameZoom) {
      this.playerFrameZoom = next;
      for (const ui of Object.values(this.playerTokenUIs)) ui.refreshScale();
    }
    return (): void => undefined;
  }

  /** Cached player overlays keep player preferences independent of the DM UI. */
  getPlayerViewLayers(
    settings: Pick<AtlasSettings['localPlayerView'], 'showTokenNameplates'>,
    isSeen: (tokenId: string) => boolean = () => true,
  ): LayerVisibility[] {
    if (!this.playerUIContainer) {
      this.playerUIContainer = new Container({ zIndex: this.uiContainer.zIndex, sortableChildren: true, eventMode: 'none', visible: false });
      this.viewport.addChild(this.playerUIContainer);
    }
    const state = this.store.getState();
    for (const tokenId of Object.keys(this.tokenUIs)) {
      const token = mapTokens(levelObjects(state))[tokenId];
      const sprite = this.getTokenSprite(tokenId);
      if (!token || token.kind !== 'character' || !sprite) continue;
      let ui = this.playerTokenUIs[tokenId];
      if (!ui) {
        ui = new TokenUIRenderer(this.store, this.viewport.options?.ticker, viewportDocument(this.viewport));
        ui.zoomProvider = () => this.playerFrameZoom;
        this.playerTokenUIs[tokenId] = ui;
        ui.setPilePlace(this.pilePlaces.get(tokenId) ?? 0);
        this.playerUIContainer.addChild(ui.getContainer());
      }
      // A token the view's culler leaves out is in no picture: its players' UI is brought up to date once it comes into view.
      if (!sprite.renderable) {
        ui.getContainer().renderable = false;
        continue;
      }
      ui.conditionDefsProvider = this.conditionDefsProvider;
      ui.resourceDefsProvider = () => this.resourceDefsProvider();
      ui.measurementProvider = this.measurementProvider;
      ui.update(token, sprite.tokenSize || 70, settings);
      ui.getContainer().position.copyFrom(sprite.position);
      ui.getContainer().renderable = sprite.visible && !token.isHidden && isSeen(tokenId);
      // The card the GM's hover shows names the token's conditions to the players too
      ui.showConditionCard(this.tokenUIs[tokenId]?.showsConditionCard() ?? false);
    }
    const dmControls: Container[] = [
      ...(this.tokenControlsUI ? [this.tokenControlsUI.getContainer()] : []),
      ...(this.tokenRotationUI?.getHandles() ?? []),
      ...(this.tokenResizeUI?.getHandles() ?? []),
    ];
    return [
      { layer: this.uiContainer, visible: false },
      { layer: this.playerUIContainer, visible: true },
      ...dmControls.map(layer => ({ layer, visible: false })),
    ];
  }

  getUIContainer(): Container {
    return this.uiContainer;
  }

  getTokenUIs(): Record<string, TokenUIRenderer> {
    return this.tokenUIs;
  }

  getControlsUI(): TokenControlsUI | undefined {
    return this.tokenControlsUI;
  }

  getRotationUI(): TokenRotationUI | undefined {
    return this.tokenRotationUI;
  }

  getResizeUI(): TokenResizeUI | undefined {
    return this.tokenResizeUI;
  }
}
