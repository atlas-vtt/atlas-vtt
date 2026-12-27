import type { ResourceDefsProvider } from '../../resources/resourceTypes';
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
import { TokenHudLayer, type PlayersMayRead, type TokenHudView } from './hud/TokenHudLayer';
import { standsOver } from './hud/panelSide';
import { SelectionBars } from './hud/SelectionBars';
import type { TokenEntity } from '../../types';
import type { ViewAtlasState, ViewAtlasStore } from '../../storeFactory';
import type { TokenUIRenderer } from '../TokenUIRenderer';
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
import type { Box } from '../../vision/polygonBounds';
import { boxesMeet } from '../utils/shownView';
import { tokenHeight } from '../../measure/tokenHeight';
import { playersHudReach } from './hud/playersHudReach';

const isFinger = (): boolean => deviceProfile().pointer === 'coarse';

export class UIManager {
  private viewport: Viewport;
  private store: ViewAtlasStore;
  private viewId: string;
  private isPlayerView: boolean;
  
  // UI containers and renderers
  private uiContainer: Container;
  /** The tokens' HUDs on the GM's map, and those of the players' frame, made with its first one. */
  private readonly huds: TokenHudLayer;
  private playerHuds: TokenHudLayer | null = null;
  private playerFrameZoom = 1;
  /** Each token's place in the pile (`TokenRenderer`), which its HUDs, the GM's and the players', follow. */
  private readonly pilePlaces = new Map<string, number>();
  /** The canvas shows the players' view (session view, the peek): token UIs draw what players see. */
  private playersView = false;
  private tokenControlsUI?: TokenControlsUI;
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
    this.uiContainer.eventMode = 'passive'; // UI should not block token interactions
    this.uiContainer.interactiveChildren = true;
    this.uiContainer.zIndex = TOKEN_UI_Z_INDEX;
    this.viewport.addChild(this.uiContainer);
    
    this.huds = new TokenHudLayer(this.uiContainer, {
      ...this.hudView(() => this.viewport.scale.x), finger: isFinger,
      standsOver: (y, reach) => {
        const { top, bottom, scale } = this.viewport;
        // Above a token chosen by a finger stands its bar of actions
        return !isFinger() && standsOver(y, reach, { top, bottom, zoom: scale.x || 1 });
      },
      made: (tokenId, ui) => {
        ui.tableNameplates = this.tableNameplates;
        ui.onScaleChange = (scale) => this.tokenControlsUI?.setScaleFor(tokenId, scale);
        ui.onExtentChange = () => this.onUIExtentChange?.(tokenId);
        ui.setPlayersView(this.playersView);
        // It lies above the tokens and would take their presses and drags: the map's pointer says what is hovered (`setHoverState`)
        const container = ui.getContainer();
        container.eventMode = 'passive';
        container.interactiveChildren = false;
      },
    });

    this.selectionBars = new SelectionBars(store, this.huds, () => this.resourceDefsProvider());

    // Force viewport to sort children to ensure proper z-ordering
    this.viewport.sortChildren();
    
    // Token controls are DM-only
    if (!this.isPlayerView) {
      this.tokenControlsUI = new TokenControlsUI(this.viewport, this.store);
      this.tokenControlsUI.resourceDefsProvider = () => this.resourceDefsProvider();
      this.tokenControlsUI.slotsProvider = (tokenId) => this.huds.of(tokenId)?.getResourceSlots() ?? [];
      this.tokenControlsUI.anchorsProvider = (tokenId) => this.huds.of(tokenId)?.getAnchors() ?? null;
      this.tokenControlsUI.onNamePress = (tokenId) => this.huds.of(tokenId)?.startNameEdit();
      this.tokenControlsUI.panelProvider = (tokenId) => this.huds.of(tokenId)?.getPanel() ?? null;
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
    
    this.viewport.addChild(this.huds.front);

    // Set up subscriptions
    this.setupSubscriptions();
  }

  /** What the GM's map and the players' frame say alike of their tokens. */
  private hudView(zoom: () => number): TokenHudView {
    return {
      store: this.store, ticker: this.viewport.options?.ticker ?? null, doc: viewportDocument(this.viewport), zoom,
      resources: () => this.resourceDefsProvider(), conditions: () => this.conditionDefsProvider?.() ?? [], measurement: () => this.measurementProvider?.() ?? null,
      finger: () => false, standsOver: () => false,
    };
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
      this.huds.zoomed();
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
    
    // Where the token is drawn
    const ui = this.huds.draw(token, container.tokenSize || 70, null);
    this.huds.place(tokenId, container.position.x, container.position.y);
    return ui;
  }

  updateTokenUI(tokenId: string, token: TokenEntity): void {
    const ui = this.huds.of(tokenId);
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
    this.huds.draw(token, tokenSprite.tokenSize || 70, null);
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
    for (const [tokenId, ui] of this.huds.entries()) {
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
    this.huds.pile(tokenId, place);
    this.playerHuds?.pile(tokenId, place);
  }

  destroyTokenUI(tokenId: string): void {
    this.pilePlaces.delete(tokenId);
    this.playerHuds?.remove(tokenId);
    this.huds.remove(tokenId);
  }

  /**
   * Destroy all token-specific UIs while preserving singleton controls
   * Used when switching maps to clear token UIs without losing control UI instances
   */
  destroyAllTokenUIs(): void {
    // Destroy all token UIs
    for (const tokenId of this.huds.ids) this.destroyTokenUI(tokenId);
    // Controls (tokenControlsUI, tokenRotationUI, tokenResizeUI) remain intact
  }

  destroyAll(): void {
    // Destroy all token UIs
    this.destroyAllTokenUIs();
    
    // Destroy control UIs
    this.tokenControlsUI?.destroy();
    this.tokenRotationUI?.destroy();
    this.tokenResizeUI?.destroy();
    destroyTree(this.handleHost);
    
    // Unsubscribe from stores
    this.unsubscribeSelection?.();
    this.unsubscribeSettings?.();
    this.unsubscribeGrid?.();
    this.unsubscribeViewport?.();
    
    this.huds.destroy();
    this.playerHuds?.destroy();
    this.playerHuds = null;
  }

  // Helper methods

  /** Tokens moved or are drawn anew on the map. */
  tokensChanged(): void {
    this.huds.settle();
  }

  /** Puts a token's UI where its sprite is drawn, and the +/- controls with it while it is the one token selected (`TokenPlaces`). */
  moveWithToken(tokenId: string, x: number, y: number): void {
    this.huds.place(tokenId, x, y);
    if (tokenId === this.handleToken) this.handleHost.position.set(x, y);
    const { selectedIds } = this.store.getState();
    if (selectedIds.length === 1 && selectedIds[0] === tokenId) this.tokenControlsUI?.updatePosition(x, y, this.getTokenSprite(tokenId)?.tokenSize || 70);
  }

  syncUIScale(tokenId: string, tokenSize: number): void {
    const token = mapTokens(levelObjects(this.store.getState()))[tokenId];
    if (this.huds.of(tokenId) && token?.kind === 'character') this.huds.draw(token, tokenSize, null);
    const tokenGroup = this.getTokenSprite(tokenId);
    if (tokenGroup) {
      this.tokenControlsUI?.followTokenSize(tokenId, tokenGroup.position.x, tokenGroup.position.y, tokenSize);
    }
  }

  /** The pointer holds `tokenIds`, `moving` once it drags them; the rest are released. */
  setTokensHeld(tokenIds: string[], moving: boolean): void {
    for (const [tokenId, ui] of this.huds.entries()) ui.setHeld(tokenIds.includes(tokenId), moving);
  }

  /** Scale of `tokenId`'s bars, which its +/- controls match. */
  private barScale(tokenId: string): number {
    return this.huds.of(tokenId)?.getUIScale() ?? restingTokenUIScale(this.store.getState().grid?.size ?? 70);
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
    for (const [, ui] of this.huds.entries()) ui.setPlayersView(on);
    // The +/- controls sit on the resources just redrawn
    this.updateSelectionUI(this.store.getState().selectedIds);
  }

  /** Shows or hides a token's UI with its token; while hidden, no later update of the token shows it again. */
  setTokenUIVisibility(tokenId: string, visible: boolean): void {
    this.huds.show(tokenId, visible);
    if (tokenId === this.handleToken) this.handleHost.visible = visible;
  }

  /** Viewport-driven hover state update. Pass null to clear all hover. */
  public setHoverState(tokenId: string | null, modifierKeyDown = false): void {
    this.huds.point(tokenId, modifierKeyDown);
  }

  /** Redraws every token's condition badges, after the collection's condition definitions changed. */
  public refreshConditions(): void {
    for (const [, ui] of [...this.huds.entries(), ...(this.playerHuds?.entries() ?? [])]) ui.refreshConditions();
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
    const ui = this.huds.of(tokenId);
    const handles = tokenId === this.handleToken
      ? [...(this.tokenRotationUI?.getHandles() ?? []), ...(this.tokenResizeUI?.getHandles() ?? [])].filter(({ visible, parent }) => visible && parent !== null)
        .map(({ x, y, scale }) => ({ x, y, radius: (RESIZE_HANDLE_SIZE / 2) * scale.x }))
      : [];
    return { halfWidth: ui?.getBarsHalfWidth() ?? 0, reach: ui?.getBarsReach() ?? 0, handles };
  }

  private updateAllTokenSettings(): void {
    // Update all token UIs when settings change
    const tokens = mapTokens(levelObjects(this.store.getState()));
    for (const tokenId of this.huds.ids) {
      const token = tokens[tokenId];
      if (token?.kind === 'character') this.updateTokenUI(tokenId, token);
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
      { layer: this.huds.front, visible: true },
      ...(this.playerHuds ? [{ layer: this.playerHuds.container, visible: false }] : []),
      ...this.huds.entries().map(([, ui]) => ({ layer: ui.getContainer(), visible: ui.showsContent })),
    ];
  }

  /** Sizes the players' token UIs for a frame at `zoom`, leaving the GM's own UIs untouched. */
  playerUIFor(zoom: number): () => void {
    const next = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    if (next !== this.playerFrameZoom) {
      this.playerFrameZoom = next;
      this.playerHuds?.zoomed();
    }
    return (): void => undefined;
  }

  /** The tokens' HUDs for the players' frame of `frame` in the world (all of it for null), as they may read them and of the tokens they see. */
  getPlayerViewLayers(players: NonNullable<PlayersMayRead>, isSeen: (tokenId: string) => boolean = () => true, frame: Box | null = null): LayerVisibility[] {
    const huds = this.playerHuds ??= this.makePlayerHuds();
    const state = this.store.getState();
    const tokens = mapTokens(levelObjects(state));
    const cell = state.grid?.size ?? 70;
    const ringScale = state.tokenSettings?.tokenRingSize ?? 1;
    for (const tokenId of this.huds.ids) {
      const token = tokens[tokenId];
      const sprite = this.getTokenSprite(tokenId);
      if (!token || token.kind !== 'character' || !sprite) continue;
      huds.show(tokenId, sprite.visible && !token.isHidden && isSeen(tokenId));
      const size = sprite.tokenSize || 70;
      const { x, y } = sprite.position;
      const reach = playersHudReach({ tokenSize: size, cell, ringScale, zoom: this.playerFrameZoom, raised: tokenHeight(token) !== 0 });
      // The view's culler measures a token by the GM's HUD; the players' may reach farther (wheels at rest, bars the GM hides). One out of the frame is not drawn, and brought up to date once it may show
      const shown = sprite.renderable || frame === null || boxesMeet(frame, { minX: x - reach, minY: y - reach, maxX: x + reach, maxY: y + reach });
      const ui = (shown ? undefined : huds.of(tokenId)) ?? huds.draw(token, size, players);
      ui.getContainer().renderable = shown;
      huds.place(tokenId, x, y);
    }
    const dmControls: Container[] = [
      ...(this.tokenControlsUI ? [this.tokenControlsUI.getContainer()] : []),
      this.handleHost,
    ];
    return [
      { layer: this.uiContainer, visible: false },
      { layer: this.huds.front, visible: false },
      { layer: huds.container, visible: true },
      ...dmControls.map(layer => ({ layer, visible: false })),
    ];
  }

  private makePlayerHuds(): TokenHudLayer {
    const container = new Container({ zIndex: this.uiContainer.zIndex, eventMode: 'none', visible: false });
    this.viewport.addChild(container);
    const huds = new TokenHudLayer(container, this.hudView(() => this.playerFrameZoom));
    for (const [tokenId, place] of this.pilePlaces) huds.pile(tokenId, place);
    return huds;
  }

  getUIContainer(): Container {
    return this.uiContainer;
  }

  getTokenUI(tokenId: string): TokenUIRenderer | undefined {
    return this.huds.of(tokenId);
  }

  getTokenUIs(): Record<string, TokenUIRenderer> {
    return Object.fromEntries(this.huds.entries());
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
