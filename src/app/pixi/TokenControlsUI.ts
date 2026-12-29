import { Container, Graphics } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import type { Character } from '../types';
import type { ViewAtlasState } from '../storeFactory';
import type { TokenUpdates } from '../types/viewState';
import type { StoreApi } from 'zustand';
import type { TokenGestureEventDetail } from '../types/atlasWindowEvents';
import { openResourceEditor, type BarAnchor, type ResourceEditor, type ResourceValue } from './tokenValueEditor';
import type { ResourceBarHitArea } from './ResourceBarHitArea';
import { destroyTree } from './utils/destroyTree';
import type { ResourceSlot } from './token-renderer/resources/ResourceStack';
import { GaugeControls } from './token-renderer/hud/GaugeControls';
import type { HudAnchors, SelectedPanel } from './token-renderer/hud/hudParts';
import { drawNameField } from './token-renderer/hud/nameField';
import { canvasBadgeColors } from './utils/canvasBadgeColors';
import { squareCorners } from './utils/squareCorners';
import { deviceProfile } from '../platform/deviceProfile';
import type { ResourceDefsProvider } from '../resources/resourceTypes';
import { resourceUpdate, withCurrent } from '../resources/resourceValues';
import { visibleResources } from '../resources/visibleResources';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';
import { actsOnPress } from './input/pressTargets';
import { TOKEN_RESIZE_ENDED, TOKEN_RESIZE_STARTED, TOKEN_TURN_ENDED, TOKEN_TURN_STARTED } from './tokenTurnEvents';

/** What a press on a resource works with: its value as it was laid out, its name, and the way back into the store. */
interface EditedResource {
  readonly value: ResourceValue;
  readonly name: string;
  readonly edit: (change: (stored: ResourceValue) => ResourceValue) => void;
}

/** Token UI layer: above every token (zIndex 0), so a neighbour never covers a selected token's controls. */
export const TOKEN_UI_Z_INDEX = 100;

/** What of a panel its controls are laid out and drawn for. */
function panelKey(panel: SelectedPanel | null): string {
  const { box, name, writing } = panel ?? {};
  const numbers = [box?.x, box?.y, box?.height, name?.y, name?.height].map((n) => n?.toFixed(2) ?? '');
  return [...numbers, writing, squareCorners(), canvasBadgeColors().stroke].join('|');
}

export class TokenControlsUI {
  private container: Container;
  private viewport: Viewport;
  private store: StoreApi<ViewAtlasState>;
  private currentTokenId: string | null = null;
  private isHiddenDuringResize: boolean = false;
  private isHiddenDuringRotation: boolean = false;

  /** The resources of the token shown that a press changes. */
  private readonly edited = new Map<string, EditedResource>();
  private editor: ResourceEditor | null = null;
  private followEditor: (() => void) | null = null;
  /** The resources of the map's collection, in the order they show. */
  public resourceDefsProvider: ResourceDefsProvider = () => [];
  /** Where a token's resources are drawn, from its `TokenUIRenderer`, so each control sits on its resource. */
  public slotsProvider: (tokenId: string) => readonly ResourceSlot[] = () => [];
  /** Where a token's bars and its wheels hang from, from its `TokenUIRenderer`: its controls hang from there too. */
  public anchorsProvider: (tokenId: string) => HudAnchors | null = () => null;
  /** The panel a token's bars lie on, from its `TokenUIRenderer`: a press on it is not one on the map under it. */
  public panelProvider: (tokenId: string) => SelectedPanel | null = () => null;
  /** Whether the buttons are a finger's: larger, and laid out to fit (`stepperLayout`). Follows the device's pointer. */
  public fingerButtons: () => boolean = () => deviceProfile().pointer === 'coarse';
  private readonly stopPointerWatch: () => void;

  /** The +/- buttons and overlays, in the token UI's anchors. */
  private readonly gauges = new GaugeControls({
    slots: () => (this.currentTokenId ? this.slotsProvider(this.currentTokenId) : []),
    anchors: () => (this.currentTokenId ? this.anchorsProvider(this.currentTokenId) : null),
    panel: () => (this.currentTokenId ? this.panelProvider(this.currentTokenId) : null),
    finger: () => this.fingerButtons(),
    zoom: () => this.viewport.scale.x,
    viewWidth: () => this.viewport.screenWidth,
    nameOf: (key) => {
      const definition = this.resourceDefsProvider().find((candidate) => candidate.key === key);
      const value = this.currentTokenId ? mapTokens(levelObjects(this.store.getState()))[this.currentTokenId]?.resources?.[key] : undefined;
      return definition && value ? { ...definition, value } : null;
    },
    stepped: ({ resource, by }, e) => {
      e.stopPropagation();
      this.edited.get(resource)?.edit((stored) => withCurrent(stored, stored.current + by));
    },
    // Clicking a resource opens the popover for its value under it
    pressed: (slot, hit, e) => {
      e.preventDefault(); // Keep the canvas's default focus from stealing the popover's focus.
      e.stopPropagation();
      this.openEditor(hit, slot);
    },
    grounded: (e) => e.stopPropagation(),
  });
  /** The name on the panel, which a press writes anew. */
  private readonly nameField = actsOnPress(new Graphics({ label: 'hudName', eventMode: 'static', cursor: 'text', alpha: 0 }));
  private nameHovered = false;
  /** The panel the controls were last laid out on. */
  private laidOutOn = '';
  /** Starts writing the name of a token on its panel. */
  public onNamePress: (tokenId: string) => void = () => undefined;

  constructor(viewport: Viewport, store: StoreApi<ViewAtlasState>) {
    this.viewport = viewport;
    this.store = store;
    
    // Create main container
    this.container = new Container();
    this.container.visible = false;
    this.container.eventMode = 'passive'; // Allow events to pass through to tokens
    this.container.sortableChildren = true;
    this.container.zIndex = TOKEN_UI_Z_INDEX;
    this.container.addChild(this.gauges.below, this.gauges.beside, this.gauges.leftOf);
    this.gauges.below.addChild(this.nameField);
    this.nameField.on('pointerover', () => this.lightName(true));
    this.nameField.on('pointerout', () => this.lightName(false));
    this.nameField.on('pointerdown', (e) => {
      e.preventDefault(); // Keep the canvas's default focus from stealing the name's
      e.stopPropagation();
      if (this.currentTokenId) this.onNamePress(this.currentTokenId);
    });

    // Don't stop propagation at container level - let individual buttons handle it
    
    // Add to viewport
    this.viewport.addChild(this.container);
    
    // A mouse attached or taken away: the buttons take the other pointer's size and places
    this.stopPointerWatch = deviceProfile().onPointerChange(() => this.layOutButtons());

    // Listen for resize events to hide/show controls
    window.addEventListener(TOKEN_RESIZE_STARTED, this.onResizeStarted);
    window.addEventListener(TOKEN_RESIZE_ENDED, this.onResizeEnded);
    
    // Listen for rotation events to hide/show controls
    window.addEventListener(TOKEN_TURN_STARTED, this.onRotationStarted);
    window.addEventListener(TOKEN_TURN_ENDED, this.onRotationEnded);
  }
  
  /** Paints the shown buttons in the theme's colours. */
  public updateTheme(): void {
    this.gauges.paint();
  }

  private openEditor(hit: ResourceBarHitArea, slot: ResourceSlot): void {
    const resource = this.edited.get(slot.key);
    if (!resource) return;
    this.editor?.close();
    // The editor takes over from a wheel's buttons
    this.gauges.resetPlaces();
    hit.setActive(true);
    const follow = (): void => this.editor?.reposition(this.slotAnchor(slot));
    this.followEditor = follow;
    this.viewport.on('moved', follow);
    this.viewport.on('zoomed', follow);
    this.editor = openResourceEditor({
      anchorEl: this.viewport.options.events.domElement,
      anchor: this.slotAnchor(slot),
      value: resource.value,
      resourceLabel: resource.name,
      steppers: this.fingerButtons(),
      onCommit: (next) => resource.edit(() => next),
      onClose: () => {
        this.viewport.off('moved', follow);
        this.viewport.off('zoomed', follow);
        this.editor = null;
        this.followEditor = null;
        if (!hit.destroyed) hit.setActive(false);
      },
    });
  }

  /** Screen-space anchor of the resource drawn in `slot`, in canvas-local pixels. */
  private slotAnchor(slot: ResourceSlot): BarAnchor {
    const anchor = this.gauges.anchorOf(slot);
    const topLeft = anchor.toGlobal({ x: slot.left, y: slot.top });
    const bottomRight = anchor.toGlobal({ x: slot.left + slot.width, y: slot.top + slot.height });
    // Below the whole panel and in its middle, so the other resources stay in sight while one is typed; it names its own
    const panel = this.currentTokenId ? this.panelProvider(this.currentTokenId) : null;
    const panelBottom = panel ? this.gauges.below.toGlobal({ x: 0, y: panel.box.y + panel.box.height }).y : 0;
    return { x: panel ? this.gauges.below.toGlobal({ x: 0, y: 0 }).x : (topLeft.x + bottomRight.x) / 2, top: topLeft.y, bottom: Math.max(bottomRight.y, panelBottom) };
  }

  /** Shows the controls of a token whose bars and wheels are drawn at `uiScale`. */
  public show(tokenId: string, worldX: number, worldY: number, tokenSize: number, uiScale: number): void {
    const state = this.store.getState();
    const token = mapTokens(levelObjects(state))[tokenId] as Character | undefined;
    
    if (!token || this.slotsProvider(tokenId).length === 0) {
      this.hide();
      return;
    }
    
    this.currentTokenId = tokenId;
    this.place(worldX, worldY, tokenSize);
    this.setScale(uiScale);

    // Update button visibility and handlers
    this.layOutButtons();
    
    // Make container visible (unless hidden during resize or rotation)
    this.container.visible = !this.isHiddenDuringResize && !this.isHiddenDuringRotation;
  }
  
  public hide(): void {
    this.currentTokenId = null;
    this.container.visible = false;
    // Hidden under the pointer, it never hears it leave
    this.lightName(false);
    this.editor?.close();
    this.gauges.hide();
    this.edited.clear();
  }

  public updatePosition(worldX: number, worldY: number, tokenSize: number): void {
    if (!this.isVisible) return;
    
    this.place(worldX, worldY, tokenSize);
    this.followEditor?.();
  }

  /** Lays the controls out for `tokenId`'s new size, also while a resize gesture hides them. */
  public followTokenSize(tokenId: string, worldX: number, worldY: number, tokenSize: number): void {
    if (tokenId !== this.currentTokenId) return;
    this.place(worldX, worldY, tokenSize);
    this.followEditor?.();
  }

  /** Matches the controls to the scale of `tokenId`'s bars as it changes. */
  public setScaleFor(tokenId: string, uiScale: number): void {
    if (tokenId !== this.currentTokenId) return;
    this.setScale(uiScale);
    // A name written anew, or shown whole where it was cut, may have made the panel another
    if (panelKey(this.panelProvider(tokenId)) !== this.laidOutOn) this.layOutButtons();
    this.followEditor?.();
  }

  private get isVisible(): boolean {
    return this.container.visible;
  }

  /** Puts the anchors where the token UI has its own: below the token centred at (`worldX`, `worldY`), and where its wheels hang. */
  private place(worldX: number, worldY: number, tokenSize: number): void {
    this.container.position.set(worldX, worldY);
    this.gauges.below.position.set(0, tokenSize / 2);
    this.followAnchors();
  }

  /** The wheels' columns move as the UI grows, so they are placed again with every scale. */
  private setScale(uiScale: number): void {
    this.gauges.below.scale.set(uiScale);
    this.followAnchors();
  }

  private followAnchors(): void {
    const open = this.gauges.followAnchors();
    // They come and go with the panel they stand on
    if (open !== null) this.container.alpha = open;
  }

  /** Lays the shown token's controls out anew. */
  private layOutButtons(): void {
    const tokenId = this.currentTokenId;
    const token = tokenId ? mapTokens(levelObjects(this.store.getState()))[tokenId] as Character | undefined : undefined;
    if (!tokenId || !token) return;
    const panel = this.panelProvider(tokenId);
    this.laidOutOn = panelKey(panel);
    this.nameField.visible = Boolean(panel?.name);
    if (panel?.name) drawNameField(this.nameField, panel.name);
    this.lightName(this.nameHovered);
    this.updateButtons(token);
  }

  /** Lights the name under the pointer; while it is written its field shows by itself (`TokenUIRenderer`). */
  private lightName(hovered: boolean): void {
    this.nameHovered = hovered;
    const writing = this.currentTokenId !== null && this.panelProvider(this.currentTokenId)?.writing === true;
    this.nameField.alpha = hovered && !writing ? 1 : 0;
  }

  /** Binds the controls of every resource `token` shows. */
  private updateButtons(token: Character): void {
    this.edited.clear();
    // A static value does not change in play: its number is set in Edit Token
    const shown = visibleResources(token, this.resourceDefsProvider(), 'dm').filter(({ definition }) => definition.direction !== 'static');
    for (const { definition: { key, name }, value } of shown) {
      // The token may have changed since the controls were shown (dashboard, Kill, Edit Token), so
      // every edit starts from the stored token: it must not write old values over other resources.
      const edit = (change: (stored: ResourceValue) => ResourceValue): void => {
        const live = this.currentTokenId ? mapTokens(levelObjects(this.store.getState()))[this.currentTokenId] : undefined;
        const stored = live?.resources?.[key];
        if (!live || !stored) return;
        const next = change(stored);
        this.setTokenValue(resourceUpdate(live, key, next, next.max !== stored.max));
      };
      this.edited.set(key, { value, name, edit });
    }
    this.gauges.layOut(shown.map(({ definition }) => definition));
  }

  /** Writes the update to the store and re-lays out controls from the fresh token. */
  private setTokenValue(updates: TokenUpdates): void {
    if (!this.currentTokenId) return;
    this.store.getState().updateToken(this.currentTokenId, updates);
    const updatedToken = mapTokens(levelObjects(this.store.getState()))[this.currentTokenId] as Character | undefined;
    if (updatedToken) this.updateButtons(updatedToken);
  }
  
  /**
   * Handle resize started events - hide controls
   */
  private onResizeStarted = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const resizingTokenIds = e.detail.tokenIds;
    
    // Only hide controls if this token is being resized
    if (this.currentTokenId && resizingTokenIds.includes(this.currentTokenId)) {
      this.isHiddenDuringResize = true;
      this.container.visible = false;
    }
  };
  
  /**
   * Handle resize ended events - show controls if they should be visible
   */
  private onResizeEnded = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const resizedTokenIds = e.detail.tokenIds;
    
    // Only restore controls if this token was being resized
    if (this.currentTokenId && resizedTokenIds.includes(this.currentTokenId)) {
      this.isHiddenDuringResize = false;
      // Restore visibility if not hidden by other operations
      if (!this.isHiddenDuringRotation) {
        this.container.visible = true;
      }
    }
  };
  
  /**
   * Handle rotation started events - hide controls
   */
  private onRotationStarted = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const rotatingTokenIds = e.detail.tokenIds;
    
    // Only hide controls if this token is being rotated
    if (this.currentTokenId && rotatingTokenIds.includes(this.currentTokenId)) {
      this.isHiddenDuringRotation = true;
      this.container.visible = false;
    }
  };
  
  /**
   * Handle rotation ended events - show controls if they should be visible
   */
  private onRotationEnded = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const rotatedTokenIds = e.detail.tokenIds;
    
    // Only restore controls if this token was being rotated
    if (this.currentTokenId && rotatedTokenIds.includes(this.currentTokenId)) {
      this.isHiddenDuringRotation = false;
      // Restore visibility if not hidden by other operations
      if (!this.isHiddenDuringResize) {
        this.container.visible = true;
      }
    }
  };
  
  public getContainer(): Container {
    return this.container;
  }

  public destroy(): void {
    this.stopPointerWatch();
    this.gauges.destroy();

    // Remove resize event listeners
    window.removeEventListener(TOKEN_RESIZE_STARTED, this.onResizeStarted);
    window.removeEventListener(TOKEN_RESIZE_ENDED, this.onResizeEnded);
    
    // Remove rotation event listeners
    window.removeEventListener(TOKEN_TURN_STARTED, this.onRotationStarted);
    window.removeEventListener(TOKEN_TURN_ENDED, this.onRotationEnded);
    
    this.editor?.close();

    // Destroy graphics
    destroyTree(this.container);
  }
}
