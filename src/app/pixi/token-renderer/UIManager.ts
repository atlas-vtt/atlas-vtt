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
import { HudRoom } from './hud/HudRoom';
import { standsOver } from './hud/panelSide';
import { SelectionBars } from './hud/SelectionBars';
import type { Box } from '../../vision/polygonBounds';
import type { TokenEntity } from '../../types';
import type { ViewAtlasState, ViewAtlasStore } from '../../storeFactory';
import { TokenUIRenderer } from '../TokenUIRenderer';
import { TOKEN_UI_Z_INDEX, TokenControlsUI } from '../TokenControlsUI';
import { TokenRotationUI } from '../TokenRotationUI';
import { TokenResizeUI } from '../TokenResizeUI';
import type { ConditionDefinition } from '../../types/collectionSettingsTypes';
import type { MeasurementSettings } from '../../grid/measurementFormat';
import { deviceProfile } from '../../platform/deviceProfile';
import { destroyTree } from '../utils/destroyTree';
import { viewportDocument } from '../utils/viewportDocument';
import { RESIZE_HANDLE_SIZE, restingTokenUIScale } from './tokenSizing';
import { levelObjects } from '../../levels/levelObjects';
import { mapTokens } from '../../tokens/offMap';

const isFinger = (): boolean => deviceProfile().pointer === 'coarse';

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
  private readonly room: HudRoom;
  /** The tokens drawn where a box is, with their UI. */
  public tokensTouching: (box: Box) => readonly string[] = () => [];
  /** The bars of several selected tokens, which change together. */
  public readonly selectionBars: SelectionBars;
  private readonly handleHost = new Container({ label: 'tokenHandles', zIndex: TOKEN_UI_Z_INDEX, sortableChildren: true, eventMode: 'passive' });
  /** The token whose handles `handleHost` holds. */
  private handleToken: string | null = null;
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
    this.selectionBars = new SelectionBars(store, () => this.tokenUIs, () => this.resourceDefsProvider());
    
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
      this.tokenControlsUI.anchorsProvider = (tokenId) => this.tokenUIs[tokenId]?.getAnchors() ?? null;
      this.tokenControlsUI.onNamePress = (tokenId) => this.tokenUIs[tokenId]?.startNameEdit();
      this.tokenControlsUI.panelProvider = (tokenId) => this.tokenUIs[tokenId]?.getPanel() ?? null;
      this.tokenRotationUI = new TokenRotationUI(this.viewport, this.store);
      this.tokenResizeUI = new TokenResizeUI(this.viewport, this.store);
      
      // The one selected token's handles lie above every token: a neighbour never covers them
      this.viewport.addChild(this.handleHost);
      const hostOf = (tokenId: string, group: Container): Container => {
        this.handleToken = tokenId;
        this.handleHost.position.copyFrom(group.position);
        this.handleHost.visible = group.visible;
        return this.handleHost;
      };
      this.tokenRotationUI.hostOf = hostOf;
      this.tokenResizeUI.hostOf = hostOf;

      // Set up cross-references between rotation and resize UI
      this.tokenRotationUI.setResizeUI(this.tokenResizeUI);
    }
    
    this.room = new HudRoom({
      ui: (tokenId) => this.tokenUIs[tokenId], all: () => Object.keys(this.tokenUIs), touching: (box) => this.tokensTouching(box),
      position: (tokenId) => {
        const sprite = this.getTokenSprite(tokenId);
        return sprite?.visible ? sprite.position : null;
      },
    });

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
      // Handles keep to a size on screen
      this.tokenResizeUI?.updateHandlePositions();
      this.tokenRotationUI?.updateHandlePositions();
    };
    this.viewport.on('zoomed', onZoom);
    this.unsubscribeViewport = (): void => { this.viewport.off('zoomed', onZoom); };
  }

  createTokenUI(tokenId: string, container: TokenGroupContainer, token: TokenEntity): TokenUIRenderer | null {
    // Only create UI for character tokens
    if (token.kind !== 'character') {
      return null;
    }
    
    const ui = new TokenUIRenderer(this.store, this.viewport.options?.ticker, viewportDocument(this.viewport));
    const uiElement = ui.getContainer();
    ui.conditionDefsProvider = this.conditionDefsProvider;
    ui.resourceDefsProvider = () => this.resourceDefsProvider();
    ui.measurementProvider = this.measurementProvider;
    ui.tableNameplates = this.tableNameplates;
    ui.zoomProvider = () => this.viewport.scale.x;
    ui.finger = isFinger;
    ui.onScaleChange = (scale) => this.tokenControlsUI?.setScaleFor(tokenId, scale);
    ui.onExtentChange = () => this.onUIExtentChange?.(tokenId);
    ui.standsOver = (reach) => {
      const { top, bottom, scale } = this.viewport;
      // Above a token chosen by a finger stands its bar of actions
      return !isFinger() && standsOver(uiElement.position.y, reach, { top, bottom, zoom: scale.x || 1 });
    };
    ui.setPlayersView(this.playersView);
    this.tokenUIs[tokenId] = ui;
    ui.setPilePlace(this.pilePlaces.get(tokenId) ?? 0);
    
    this.uiContainer.addChild(uiElement);
    
    // Initial update, where the token is drawn
    ui.update(token, container.tokenSize || 70);
    uiElement.position.copyFrom(container.position);
    
    // Set up hover handlers for the UI
    this.setupUIHoverHandlers(tokenId, container);
    this.room.changed();
    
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
    const gauges = (): string => ui.getResourceSlots().map(({ key, kind }) => `${kind} ${key}`).join();
    const had = gauges();
    ui.update(token, tokenSprite.tokenSize || 70);
    this.room.changed();
    // A selected token's buttons come and go with its bars and wheels
    const { selectedIds } = this.store.getState();
    if (had !== gauges() && selectedIds.length === 1 && selectedIds[0] === tokenId) this.updateSelectionUI(selectedIds);
    if (tokenId === this.handleToken) this.followConditions();
  }

  /** The handles make room for the conditions of the token they are on, which may have come or gone. */
  private followConditions(): void {
    const turn = this.tokenRotationUI?.getHandles()[0];
    const stood = turn?.y;
    this.updateHandlePositions();
    if (turn?.y !== stood) this.onSelectionUIChange?.();
  }

  updateSelectionUI(selectedTokenIds: string[]): void {
    // First what each token shows: the controls lay out from it
    for (const [tokenId, ui] of Object.entries(this.tokenUIs)) {
      const selected = selectedTokenIds.includes(tokenId);
      ui.setSelectionState(selected, selected && selectedTokenIds.length === 1);
    }
    this.selectionBars.mark();
    // The +/- buttons and the handles are the one selected token's
    const alone = selectedTokenIds.length === 1 ? selectedTokenIds[0] : undefined;
    const sprite = alone ? this.getTokenSprite(alone) : null;
    if (alone && sprite) {
      const size = sprite.tokenSize || 70;
      this.tokenControlsUI?.show(alone, sprite.position.x, sprite.position.y, size, this.barScale(alone));
      this.tokenRotationUI?.show(alone, size);
      this.tokenResizeUI?.show(alone, size);
    } else if (!alone) {
      for (const ui of [this.tokenControlsUI, this.tokenRotationUI, this.tokenResizeUI]) ui?.hide();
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
      this.room.changed();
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
    this.room.destroy();
    this.tokenControlsUI?.destroy();
    this.tokenRotationUI?.destroy();
    this.tokenResizeUI?.destroy();
    destroyTree(this.handleHost);
    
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

  /** Tokens moved or are drawn anew on the map. */
  tokensChanged(): void {
    this.room.changed();
  }

  /** Puts a token's UI where its sprite is drawn, and the +/- controls with it while it is the one token selected (`TokenPlaces`). */
  moveWithToken(tokenId: string, x: number, y: number): void {
    this.tokenUIs[tokenId]?.getContainer().position.set(x, y);
    if (tokenId === this.handleToken) this.handleHost.position.set(x, y);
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

  /** The pointer holds `tokenIds`, `moving` once it drags them; the rest are released. */
  setTokensHeld(tokenIds: string[], moving: boolean): void {
    for (const [tokenId, ui] of Object.entries(this.tokenUIs)) ui.setHeld(tokenIds.includes(tokenId), moving);
  }

  /** Scale of `tokenId`'s bars, which its +/- controls match. */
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
    if (tokenId === this.handleToken) this.handleHost.visible = visible;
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
    const handles = tokenId === this.handleToken
      ? [...(this.tokenRotationUI?.getHandles() ?? []), ...(this.tokenResizeUI?.getHandles() ?? [])].filter(({ visible, parent }) => visible && parent !== null)
        .map(({ x, y, scale }) => ({ x, y, radius: (RESIZE_HANDLE_SIZE / 2) * scale.x }))
      : [];
    return { halfWidth: ui?.getBarsHalfWidth() ?? 0, reach: ui?.getBarsReach() ?? 0, handles };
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
  getPlayerViewLayers(settings: Pick<AtlasSettings['localPlayerView'], 'showTokenNameplates'>, isSeen: (tokenId: string) => boolean = () => true): LayerVisibility[] {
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
    }
    const dmControls: Container[] = [
      ...(this.tokenControlsUI ? [this.tokenControlsUI.getContainer()] : []),
      this.handleHost,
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
