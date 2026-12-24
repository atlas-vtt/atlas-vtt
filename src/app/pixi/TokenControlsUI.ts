import { Container, Graphics, Rectangle, type FederatedPointerEvent } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import type { Character } from '../types';
import type { ViewAtlasState } from '../storeFactory';
import type { TokenUpdates } from '../types/viewState';
import type { StoreApi } from 'zustand';
import type { TokenGestureEventDetail } from '../types/atlasWindowEvents';
import { openResourceEditor, type BarAnchor, type ResourceEditor, type ResourceValue } from './tokenValueEditor';
import { MapButton } from './MapButton';
import { ResourceBarHitArea } from './ResourceBarHitArea';
import { destroyTree } from './utils/destroyTree';
import type { ResourceSlot } from './token-renderer/resources/ResourceStack';
import { fingerBarReach, stepperCapsule, stepperLayout, underWheel, type BarReach, type StepperLayout } from './token-renderer/resources/stepperLayout';
import { HoverPlace } from './token-renderer/hud/HoverPlace';
import { panelButtonSize } from './token-renderer/hud/panelSize';
import type { HudAnchors } from './TokenUIRenderer';
import { canvasBadgeColors } from './utils/canvasBadgeColors';
import { uiCorner } from './utils/squareCorners';
import { drawRaised, UI_HAIRLINE, type PartBox } from './utils/uiParts';
import { HintChip } from './token-renderer/hud/HintChip';
import { deviceProfile } from '../platform/deviceProfile';
import { HandleHitArea } from './utils/handleHitArea';
import { colorNumber } from './token-renderer/resources/gaugeLook';
import type { ResourceDefinition, ResourceDefsProvider } from '../resources/resourceTypes';
import { resourceUpdate, withCurrent } from '../resources/resourceValues';
import { visibleResources } from '../resources/visibleResources';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';
import { actsOnPress } from './input/pressTargets';
import { TOKEN_RESIZE_ENDED, TOKEN_RESIZE_STARTED, TOKEN_TURN_ENDED, TOKEN_TURN_STARTED } from './tokenTurnEvents';

/** The click-to-edit overlay and the +/- buttons of one resource. */
interface ResourceControl {
  hit: ResourceBarHitArea;
  minus: MapButton;
  plus: MapButton;
  /** The gauge and its buttons under the pointer. */
  place: HoverPlace;
  capsule: Graphics | null;
}

/** Token UI layer: above every token (zIndex 0), so a neighbour never covers a selected token's controls. */
export const TOKEN_UI_Z_INDEX = 100;

/** The well of a wheel's - or +, as a share of the place it is pressed in. */
const STEPPER_WELL = 0.88;
/** How wide and tall the place a wheel's - or + is taken in is, in UI units. */
const STEPPER_REACH = 10.8;
/** How long the pointer rests on a gauge before it is named. */
const NAME_DWELL_MS = 180;

export class TokenControlsUI {
  private container: Container;
  private viewport: Viewport;
  private store: StoreApi<ViewAtlasState>;
  private currentTokenId: string | null = null;
  private buttons: MapButton[] = [];
  private isHiddenDuringResize: boolean = false;
  private isHiddenDuringRotation: boolean = false;

  /** Controls per resource key, created when the resource first shows and reused after. */
  private resourceControls = new Map<string, ResourceControl>();
  /** The press handler each control has now. */
  private readonly presses = new Map<Container, (event: FederatedPointerEvent) => void>();
  private editor: ResourceEditor | null = null;
  private followEditor: (() => void) | null = null;
  /** The resources of the map's collection, in the order they show. */
  public resourceDefsProvider: ResourceDefsProvider = () => [];
  /** Where a token's resources are drawn, from its `TokenUIRenderer`, so each control sits on its resource. */
  public slotsProvider: (tokenId: string) => readonly ResourceSlot[] = () => [];
  /** Where a token's bars and its wheels hang from, from its `TokenUIRenderer`: its controls hang from there too. */
  public anchorsProvider: (tokenId: string) => HudAnchors | null = () => null;
  /** The panel a token's bars lie on, from its `TokenUIRenderer`: a press on it is not one on the map under it. */
  public panelProvider: (tokenId: string) => { box: PartBox; name: PartBox | null } | null = () => null;
  /** Whether the buttons are a finger's: larger, and laid out to fit (`stepperLayout`). Follows the device's pointer. */
  public fingerButtons: () => boolean = () => deviceProfile().pointer === 'coarse';
  private readonly stopPointerWatch: () => void;

  /** The token UI's anchors again, scaled and placed like them: below the token for bars, `wheelAnchor` and its mirror on the left for wheels. Controls live in the anchor of what they edit. */
  private readonly below = new Container();
  private readonly beside = new Container();
  private readonly leftOf = new Container();
  /** Takes the presses on the panel that no control takes. */
  private readonly ground = new Container({ label: 'hudGround', eventMode: 'static', cursor: 'default' });
  /** The name on the panel, which a press writes anew. */
  private readonly nameField = actsOnPress(new Graphics({ label: 'hudName', eventMode: 'static', cursor: 'text', alpha: 0 }));
  /** Starts writing the name of a token on its panel. */
  public onNamePress: (tokenId: string) => void = () => undefined;
  /** Names the gauge under the pointer. */
  private readonly hint = new HintChip();
  private hintTimer: number | null = null;
  /** The gauge named, or about to be. */
  private named: { readonly key: string; readonly hit: ResourceBarHitArea } | null = null;

  constructor(viewport: Viewport, store: StoreApi<ViewAtlasState>) {
    this.viewport = viewport;
    this.store = store;
    
    // Create main container
    this.container = new Container();
    this.container.visible = false;
    this.container.eventMode = 'passive'; // Allow events to pass through to tokens
    this.container.sortableChildren = true;
    this.container.zIndex = TOKEN_UI_Z_INDEX;
    this.container.addChild(this.below, this.beside, this.leftOf);
    this.below.addChild(actsOnPress(this.ground));
    this.ground.on('pointerdown', (e) => e.stopPropagation());
    this.below.addChild(this.nameField);
    this.nameField.on('pointerover', () => { this.nameField.alpha = 1; });
    this.nameField.on('pointerout', () => { this.nameField.alpha = 0; });
    this.nameField.on('pointerdown', (e) => {
      e.preventDefault(); // Keep the canvas's default focus from stealing the name's
      e.stopPropagation();
      // The field being written in has a well of its own
      this.nameField.alpha = 0;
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
  
  private createButton(glyph: 'plus' | 'minus'): MapButton {
    const radius = panelButtonSize(false) / 2;
    // Its press changes the value at once: a finger's is a tap's, so one that is the first of a pinch changes nothing
    const button = actsOnPress(new MapButton(glyph, radius, { onPanel: true })).followPointer();
    // A finger takes the button as far out as a finger needs, however small the map draws it
    button.hitArea = new HandleHitArea(button, radius);
    button.eventMode = 'static';
    button.cursor = 'pointer';
    this.buttons.push(button);
    return button;
  }

  /** Paints the shown buttons in the theme's colours. */
  public updateTheme(): void {
    for (const button of this.buttons) button.paint();
  }

  /** What a press on a control does until it is laid out anew. */
  private onPress(part: Container, act: (event: FederatedPointerEvent) => void): void {
    this.presses.set(part, act);
    part.on('pointerdown', act);
  }

  /** Wires a resource overlay so clicking it opens the popover for `value` under that resource. */
  private bindEditor(hit: ResourceBarHitArea, slot: ResourceSlot, reach: BarReach | null, value: ResourceValue, resourceLabel: string, onCommit: (next: ResourceValue) => void): void {
    hit.layout(slot, reach);
    this.onPress(hit, (e) => {
      e.preventDefault(); // Keep the canvas's default focus from stealing the popover's focus.
      e.stopPropagation();
      this.openEditor(hit, slot, value, resourceLabel, onCommit);
    });
  }

  private openEditor(hit: ResourceBarHitArea, slot: ResourceSlot, value: ResourceValue, resourceLabel: string, onCommit: (next: ResourceValue) => void): void {
    this.editor?.close();
    // The editor takes over from a wheel's buttons
    for (const { place } of this.resourceControls.values()) place.reset();
    hit.setActive(true);
    const follow = (): void => this.editor?.reposition(this.slotAnchor(slot));
    this.followEditor = follow;
    this.viewport.on('moved', follow);
    this.viewport.on('zoomed', follow);
    this.editor = openResourceEditor({
      anchorEl: this.viewport.options.events.domElement,
      anchor: this.slotAnchor(slot),
      value,
      resourceLabel,
      steppers: this.fingerButtons(),
      onCommit,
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
    const anchor = this.anchorOf(slot);
    const topLeft = anchor.toGlobal({ x: slot.left, y: slot.top });
    const bottomRight = anchor.toGlobal({ x: slot.left + slot.width, y: slot.top + slot.height });
    // Below the whole panel and in its middle, so the other resources stay in sight while one is typed; it names its own
    const panel = this.currentTokenId ? this.panelProvider(this.currentTokenId) : null;
    const panelBottom = panel ? this.below.toGlobal({ x: 0, y: panel.box.y + panel.box.height }).y : 0;
    return { x: panel ? this.below.toGlobal({ x: 0, y: 0 }).x : (topLeft.x + bottomRight.x) / 2, top: topLeft.y, bottom: Math.max(bottomRight.y, panelBottom) };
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
    this.dropHint();
    this.currentTokenId = null;
    this.container.visible = false;
    this.editor?.close();
    for (const control of this.resourceControls.values()) this.hideControl(control);
    // Hidden under the pointer, a button never hears it leave
    for (const button of this.buttons) {
      button.setEmphasised(false);
      button.setPressed(false);
    }
    for (const { place } of this.resourceControls.values()) place.reset();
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
    this.followEditor?.();
  }

  private get isVisible(): boolean {
    return this.container.visible;
  }

  /** Puts the anchors where the token UI has its own: below the token centred at (`worldX`, `worldY`), and where its wheels hang. */
  private place(worldX: number, worldY: number, tokenSize: number): void {
    this.container.position.set(worldX, worldY);
    this.below.position.set(0, tokenSize / 2);
    this.followAnchors();
  }

  /** The wheels' columns move as the UI grows, so they are placed again with every scale. */
  private setScale(uiScale: number): void {
    this.below.scale.set(uiScale);
    this.followAnchors();
  }

  private followAnchors(): void {
    const anchors = this.currentTokenId ? this.anchorsProvider(this.currentTokenId) : null;
    if (!anchors) return;
    this.below.position.copyFrom(anchors.below);
    this.beside.position.copyFrom(anchors.right);
    this.leftOf.position.copyFrom(anchors.left);
    // They come and go with the panel they stand on
    this.container.alpha = anchors.open;
    this.beside.scale.set(anchors.wheelScale);
    this.leftOf.scale.set(anchors.wheelScale);
  }

  /** A bar's controls hang from the token's bottom edge, a wheel's from the anchor of its side. */
  private anchorOf(slot: ResourceSlot): Container {
    return { bar: this.below, wheel: this.beside, 'wheel-left': this.leftOf }[slot.kind];
  }

  /** Lays the shown token's controls out anew. */
  private layOutButtons(): void {
    const tokenId = this.currentTokenId;
    const token = tokenId ? mapTokens(levelObjects(this.store.getState()))[tokenId] as Character | undefined : undefined;
    if (!tokenId || !token) return;
    const panel = this.panelProvider(tokenId);
    this.ground.visible = panel !== null;
    this.ground.hitArea = panel && new Rectangle(panel.box.x, panel.box.y, panel.box.width, panel.box.height);
    this.nameField.visible = Boolean(panel?.name);
    if (panel?.name) {
      const { x, y, width, height } = panel.name;
      this.nameField.clear().roundRect(x, y, width, height, uiCorner(height / 2)).fill({ color: canvasBadgeColors().stroke, alpha: 0.09 });
    }
    this.updateButtons(token);
  }

  /** Binds the controls of every resource `token` shows. */
  private updateButtons(token: Character): void {
    for (const control of this.resourceControls.values()) this.hideControl(control, true);
    if (!this.currentTokenId) return;
    const finger = this.fingerButtons();

    // Same resources and places as TokenUIRenderer drew them, so each overlay sits on its resource
    const slots = this.slotsProvider(this.currentTokenId);
    // A static value does not change in play: its number is set in Edit Token
    const edited = visibleResources(token, this.resourceDefsProvider(), 'dm').filter(({ definition }) => definition.direction !== 'static');
    for (const { definition, value } of edited) {
      const slot = slots.find((candidate) => candidate.key === definition.key);
      if (!slot) continue;
      // The token may have changed since the controls were shown (dashboard, Kill, Edit Token), so
      // every edit starts from the stored token: it must not write old values over other resources.
      const edit = (change: (stored: ResourceValue) => ResourceValue): void => {
        const live = this.currentTokenId ? mapTokens(levelObjects(this.store.getState()))[this.currentTokenId] : undefined;
        const stored = live?.resources?.[definition.key];
        if (!live || !stored) return;
        const next = change(stored);
        this.setTokenValue(resourceUpdate(live, definition.key, next, next.max !== stored.max));
      };
      // A bar is half as tall as a finger needs: its overlay takes its whole row
      const reach = finger && slot.kind === 'bar' ? fingerBarReach(slot) : null;
      this.bindResource(this.controlFor(definition, slot.kind === 'bar'), slot, stepperLayout(slot, finger), reach, value, definition.name,
        (delta) => edit((stored) => withCurrent(stored, stored.current + delta)),
        (next) => edit(() => next));
    }
    for (const { hit } of this.resourceControls.values()) if (!hit.visible) hit.hide();
    // Pressed again and again, its number goes along
    if (this.named && this.hintTimer === null) this.showHint(this.named.hit, this.named.key);
  }

  /** Names the gauge `hit` lies on once the pointer rests on it: a wheel shows a number, not what it counts. */
  private nameSoon(hit: ResourceBarHitArea, key: string): void {
    if (this.named?.key === key) return;
    this.dropHint();
    this.named = { key, hit };
    this.hintTimer = window.setTimeout(() => {
      this.hintTimer = null;
      this.showHint(hit, key);
    }, NAME_DWELL_MS);
  }

  /** Takes the name away, or only `key`'s where another's came since. */
  private dropHint(key?: string): void {
    if (key !== undefined && key !== this.named?.key) return;
    this.named = null;
    if (this.hintTimer !== null) window.clearTimeout(this.hintTimer);
    this.hintTimer = null;
    this.hint.write('');
  }

  private showHint(hit: ResourceBarHitArea, key: string): void {
    const tokenId = this.currentTokenId;
    const slots = tokenId ? this.slotsProvider(tokenId) : [];
    const slot = slots.find((candidate) => candidate.key === key);
    const definition = this.resourceDefsProvider().find((candidate) => candidate.key === key);
    const value = tokenId ? mapTokens(levelObjects(this.store.getState()))[tokenId]?.resources?.[key] : undefined;
    if (!tokenId || !slot || !definition || !value || !hit.parent) return;
    // A bar has its numbers beside it; an arrow marks what fills up as it is used
    const range = slot.kind === 'bar' ? '' : `  ${value.current} / ${value.max}`;
    this.hint.write(`${definition.name}${range}${definition.direction === 'fills' ? ' \u2191' : ''}`, colorNumber(definition.color));
    hit.parent.addChild(this.hint.view);
    const panel = this.panelProvider(tokenId);
    const { x, y } = slot.kind === 'bar' && panel ? { x: slot.left + slot.width / 2, y: panel.box.y + panel.box.height } : underWheel(slot, slots);
    this.hint.place(x, y, 1 / (this.viewport.scale.x * hit.parent.scale.x));
    this.hint.keepWithin(this.viewport.screenWidth);
  }

  /** The controls of `definition`; created once per resource and shape, since the GM may move one from a bar to a wheel. */
  private controlFor(definition: ResourceDefinition, bar: boolean): ResourceControl {
    const key = `${definition.key}|${definition.color}|${bar}`;
    let control = this.resourceControls.get(key);
    if (!control) {
      const hit = actsOnPress(new ResourceBarHitArea(colorNumber(definition.color)));
      const [minus, plus] = [this.createButton('minus'), this.createButton('plus')];
      // A wheel's two stand on a small panel of their own
      const capsule = bar ? null : new Graphics({ label: 'wheelSteppers', eventMode: 'static' });
      capsule?.on('pointerdown', (e) => e.stopPropagation());
      const { key: resource } = definition;
      // The gauge and its buttons are one place: on any of them the gauge stays lit and named. A bar's buttons stand on the panel, a wheel's come and go
      const place = new HoverPlace(capsule ? [capsule, minus, plus] : [], (shown, leaving) => {
        hit.setHovered(shown);
        if (!shown) return this.dropHint(resource);
        for (const { place: other } of this.resourceControls.values()) if (other !== place) other.reset();
        // A gauge only brushed is not named
        if (!leaving) this.nameSoon(hit, resource);
        else if (this.hintTimer !== null) this.dropHint(resource);
      });
      for (const part of [hit, minus, plus, ...(capsule ? [capsule] : [])]) place.follow(part);
      hit.on('pointerdown', () => this.dropHint(resource));
      control = { hit, minus, plus, place, capsule };
      this.resourceControls.set(key, control);
    }
    return control;
  }

  /** Shows one resource's +/- buttons beside it and its click-to-edit overlay on top of it. */
  private bindResource(
    { hit, minus, plus, capsule }: ResourceControl, slot: ResourceSlot, layout: StepperLayout, reach: BarReach | null,
    value: ResourceValue, resourceLabel: string, onDelta: (delta: number) => void, onCommit: (next: ResourceValue) => void,
  ): void {
    // Reordering the collection's resources can move one between bar and wheel, so the anchor is chosen here
    const anchor = this.anchorOf(slot);
    if (capsule) {
      anchor.addChild(capsule);
      const box = stepperCapsule(layout);
      drawRaised(capsule.clear(), box, { corner: box.width / 2 });
      // A hairline says where one ends and the other begins
      capsule.rect(box.x + box.width / 4, slot.top + slot.height / 2 - UI_HAIRLINE / 2, box.width / 2, UI_HAIRLINE).fill({ color: canvasBadgeColors().stroke, alpha: 0.3 });
      capsule.visible = !this.fingerButtons();
    }
    anchor.addChild(hit, minus, plus);
    const positions = [[minus, -1, layout.minusX, layout.minusY], [plus, 1, layout.plusX, layout.plusY]] as const;
    for (const [button, delta, x, y] of positions) {
      // A finger has no way to point at a wheel: it presses the wheel, and finds - and + in the editor
      button.visible = capsule === null || !this.fingerButtons();
      // On a wheel's narrow panel its well leaves an edge, so the two read as two
      button.setRadius((layout.size / 2) * (capsule ? STEPPER_WELL : 1));
      if (button.hitArea instanceof HandleHitArea) button.hitArea.radius = layout.size / 2;
      // A wheel's two are close: each is taken from where they meet outward, to 24 screen pixels
      if (capsule) button.hitArea = new Rectangle(-STEPPER_REACH / 2, delta > 0 ? layout.size / 2 - STEPPER_REACH : -layout.size / 2, STEPPER_REACH, STEPPER_REACH);
      button.position.set(x, y);
      this.onPress(button, (e) => {
        e.stopPropagation();
        onDelta(delta);
      });
    }
    this.bindEditor(hit, slot, reach, value, resourceLabel, onCommit);
  }

  /** `relaid`: it is about to be laid out anew under the same pointer, whose light it keeps. */
  private hideControl({ hit, minus, plus, capsule }: ResourceControl, relaid = false): void {
    if (capsule) capsule.visible = false;
    for (const part of [hit, minus, plus]) {
      const act = this.presses.get(part);
      if (act) part.off('pointerdown', act);
      this.presses.delete(part);
    }
    minus.visible = false;
    plus.visible = false;
    if (relaid) hit.visible = false;
    else hit.hide();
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
    this.dropHint();
    if (!this.hint.view.parent) this.hint.destroy();
    for (const { place } of this.resourceControls.values()) place.destroy();
    
    // Remove resize event listeners
    window.removeEventListener(TOKEN_RESIZE_STARTED, this.onResizeStarted);
    window.removeEventListener(TOKEN_RESIZE_ENDED, this.onResizeEnded);
    
    // Remove rotation event listeners
    window.removeEventListener(TOKEN_TURN_STARTED, this.onRotationStarted);
    window.removeEventListener(TOKEN_TURN_ENDED, this.onRotationEnded);
    
    this.editor?.close();

    for (const button of this.buttons) button.removeAllListeners();
    
    // Destroy graphics
    destroyTree(this.container);
  }
}
