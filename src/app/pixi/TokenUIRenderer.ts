import { ResourceBarHitArea } from './ResourceBarHitArea';
import { colorNumber } from './token-renderer/resources/ResourceBarView';
import type { AtlasSettings } from '../services/SettingsService';
import { Container, Graphics, Text, type Ticker } from 'pixi.js';
import type { Character, BaseToken } from '../types';
import type { ViewAtlasState } from '../storeFactory';
import type { StoreApi } from 'zustand';
import { barDimensions } from '../styles/designTokens';
import { TokenConditionsUI, type TokenConditionsLayout } from './token-renderer/TokenConditionsUI';
import { HeightChip } from './token-renderer/HeightChip';
import { CONDITION_BADGE_RADIUS } from './token-renderer/ConditionBadge';
import { heightChipText, tokenHeight } from '../measure/tokenHeight';
import type { MeasurementSettings } from '../grid/measurementFormat';
import { isNameplateVisible, nameplateShownToPlayers } from './token-renderer/nameplateVisibility';
import { tokenDisplayName } from './token-renderer/tokenDisplayName';
import { nameplateStyle } from './token-renderer/nameplateStyle';
import type { ConditionDefinition } from '../types/collectionSettingsTypes';
import type { TokenGestureEventDetail } from '../types/atlasWindowEvents';
import { ResourceStack, type ResourceSlot } from './token-renderer/resources/ResourceStack';
import { ResourceWheels } from './token-renderer/resources/ResourceWheels';
import { wheelAnchor } from './token-renderer/resources/wheelAnchor';
import type { ResourceDefsProvider, ResourceViewer, VisibleResource } from '../resources/resourceTypes';
import { isDefeated, isSpent } from '../resources/resourceValues';
import { shapeOf, visibleResources } from '../resources/visibleResources';
import { destroyTree } from './utils/destroyTree';
import { canvasBadgeColors, isDarkTheme, watchDarkTheme } from './utils/canvasBadgeColors';
import { computeTokenStrokeWidth, NAMEPLATE_HEIGHT, NAMEPLATE_TEXT, RESIZE_HANDLE_SIZE, restingTokenUIScale, selectedTokenUIScale, TOKEN_TEXT_RESOLUTION, tokenTextResolution, tokenUIScale } from './token-renderer/tokenSizing';
import { getTokenRingCenterRadius } from './token-renderer/tokenRingMetrics';
import { ValueTransition } from './utils/ValueTransition';
import { MOTION_SLOW_MS, prefersReducedMotion } from '../utils/motion';
import { t } from '../i18n';
import { actsOnPress } from './input/pressTargets';
import { squareCorners, uiCorner } from './utils/squareCorners';
import { TOKEN_RESIZE_ENDED, TOKEN_RESIZE_STARTED, TOKEN_TURN_ENDED, TOKEN_TURN_STARTED } from './tokenTurnEvents';

/** Above the bars, whose views stand at 10. */
const RESOURCE_MARK_Z_INDEX = 11;

/**
 * Every token's UI lies in one layer, whole, in the order of the tokens' pile (`pilePlaces`). A selected
 * token's lies above all of them, so a neighbour never covers the bars and wheels being edited: it is
 * raised by more places than a map holds tokens.
 */
const SELECTED_RAISE = 1_000_000;

export class TokenUIRenderer {
  private container: Container;
  /** `update` found a bar, nameplate or condition to show. */
  private hasContent = true;
  private hiddenWithToken = false;
  /** The light on a resource of a selection (`markResource`), made when first shown. */
  private resourceMark: { key: string; area: ResourceBarHitArea } | null = null;
  /** Bars and nameplate, anchored at the token's bottom edge and scaled with the token. */
  private belowToken: Container;
  /** Eases the UI between its resting scale (0) and a selected token's on-screen size (1). */
  private emphasis: ValueTransition;
  /**
   * Room the wheels leave beside the bars for their +/- buttons: 1 from the moment this token's
   * controls show them, easing to 0 with the shrinking UI once they go.
   */
  private barButtonRoom: ValueTransition;
  /** How far the +/- buttons stand out beyond the bars' ends, in UI units (`barButtonSpan`); a mouse's while unset. */
  private barButtonSpan: number | undefined;
  /** The resources of the bar slots, one view per resource. */
  private resources: ResourceStack;
  /** Anchor of the right wheels' column (`wheelAnchor`), scaled like `belowToken`; holds the wheels of the right side. */
  private besideToken: Container;
  /** The mirror of `besideToken` on the token's left; holds the wheels of the left side. */
  private leftOfToken: Container;
  /** The resources of the wheel slots, shown on hover and selection; in the players' view at rest. */
  private wheels = new ResourceWheels();
  /** The GM's canvas shows the players' view (session view, the peek): resources as players see them. */
  private playersView = false;
  /**
   * Whether players see names while this canvas is their picture for good (Table mode): the player
   * view's Show nameplates. Undefined in session view and a peek, where the GM looks at their view.
   */
  public tableNameplates: (() => boolean | undefined) | null = null;
  /** The wheels stand at rest instead of answering hover and selection: the players' view has neither. */
  private wheelsAtRest = false;
  /** Half the width of the nameplate shown, in UI units; 0 without one. The wheels stand clear of it. */
  private nameplateHalfWidth = 0;
  private difficultyBadge: Container;
  private defeatedOverlay: Graphics;
  private stopThemeWatch: (() => void) | null = null;
  private editThemeObserver: MutationObserver | null = null;
  private currentToken: (BaseToken & Partial<Character>) | null = null;
  private currentTokenSize: number = 0;
  private isHovered: boolean = false;
  private isSelected: boolean = false;
  private pilePlace = 0;
  /** The pointer is down on this token (a press or drag), which keeps its UI at rest. */
  private isHeld = false;
  /** Hovered without Cmd/Ctrl, which is reserved for the statblock preview. */
  private isPlainHover = false;
  private fadeAnimation: number | null = null;
  private store: StoreApi<ViewAtlasState> | undefined;
  private lastUpdateData: string = ''; // Cache for checking if update is needed
  private isHiddenDuringResize: boolean = false;
  private isHiddenDuringRotation: boolean = false;
  /** The zoom changed while nothing this UI shows followed it (`refreshScale`). */
  private zoomMissed = false;

  // Name badge elements
  private nameBadge: Graphics;
  private nameText: Text;
  
  // Inline editing state
  private isEditingName: boolean = false;
  private editInput: HTMLInputElement | null = null;
  private removeEditInputListeners: (() => void) | null = null;
  private originalName: string = '';
  private editCursor: Graphics;
  private cursorBlinkInterval: number | null = null;

  /** Condition badges on the token's ring and the card naming them on hover. */
  private conditionUI = new TokenConditionsUI();
  public conditionDefsProvider: (() => ConditionDefinition[]) | null = null;
  /** How far off the floor the token stands, over the top of its ring; nothing on the floor. */
  private heightChip = new HeightChip();
  private heightText = '';
  /** What the map measures in, for the height chip's distance; without it no height is shown. */
  public measurementProvider: (() => MeasurementSettings) | null = null;
  /** The resources of the map's collection, in the order they show. */
  public resourceDefsProvider: ResourceDefsProvider = () => [];
  /** Zoom of the view rendering this UI, for screen-sized parts (selected UI, condition card, height chip). */
  public zoomProvider: (() => number) | null = null;
  /** Receives every new UI scale, so the +/- controls can match the bars. */
  public onScaleChange: ((scale: number) => void) | null = null;
  /**
   * Hears that the UI may reach elsewhere in the world: its scale changed (a selected token's
   * follows the zoom) or a part of it showed or hid. Whoever finds tokens by where they are drawn
   * measures this one again.
   */
  public onExtentChange: (() => void) | null = null;
  

  /** Bar value changes animate on `ticker`, in step with the frames it renders; `doc` is the document of the canvas it is drawn on. */
  constructor(store?: StoreApi<ViewAtlasState>, ticker: Ticker | null = null, private readonly doc: Document = activeDocument) {
    this.store = store;

    // The container sits at the token centre in world units; the UI itself lives in
    // anchors on the token's edges, laid out in UI units and scaled with the token.
    this.container = new Container();
    this.belowToken = new Container();
    this.belowToken.sortableChildren = true;
    this.besideToken = new Container();
    this.besideToken.addChild(this.wheels.right);
    this.leftOfToken = new Container();
    this.leftOfToken.addChild(this.wheels.left);
    // Conditions come last, so the hover card lies above this token's own bars and wheels
    this.container.addChild(this.belowToken, this.besideToken, this.leftOfToken, this.heightChip.view, this.conditionUI.container);
    this.emphasis = new ValueTransition(0, MOTION_SLOW_MS, () => this.layoutUIScale());
    this.barButtonRoom = new ValueTransition(0, MOTION_SLOW_MS, () => this.layoutUIScale());
    
    this.resources = new ResourceStack(ticker);
    this.resources.view.zIndex = 10; // Above the nameplate, below the defeated overlay

    // Create difficulty badge
    this.difficultyBadge = new Container();
    this.difficultyBadge.zIndex = 5; // Not used anymore but keeping for compatibility
    // Event mode not set - let events propagate naturally
    
    // Create defeated overlay
    this.defeatedOverlay = new Graphics();
    this.defeatedOverlay.zIndex = 30; // Defeated overlay on top of everything
    // Event mode not set - let events propagate naturally
    
    // Create name badge elements
    this.nameBadge = new Graphics();
    this.nameBadge.zIndex = 1; // Name badge at very bottom
    this.nameBadge.eventMode = 'static'; // Make it interactive
    this.nameBadge.cursor = 'text'; // Show text cursor on hover
    
    this.nameText = new Text({ text: '', style: nameplateStyle(0xffffff) });
    this.nameText.scale.set(NAMEPLATE_TEXT.textScale);
    this.nameText.resolution = TOKEN_TEXT_RESOLUTION;
    this.nameText.zIndex = 2; // Name text above name badge background
    
    // Add click handler to name badge
    actsOnPress(this.nameBadge).on('pointerdown', (e) => {
      e.stopPropagation(); // Prevent token dragging
      this.startNameEdit();
    });
    
    // Create edit cursor (initially hidden)
    this.editCursor = new Graphics();
    this.editCursor.zIndex = 3; // Above name text
    this.editCursor.visible = false;
    
    // Add all elements below the token in the correct order (no sorting needed)
    this.belowToken.addChild(this.nameBadge); // z: 1 - name badge at bottom
    this.belowToken.addChild(this.nameText); // z: 2 - name text
    this.belowToken.addChild(this.editCursor); // z: 3 - edit cursor
    this.belowToken.addChild(this.resources.view); // z: 10
    this.belowToken.addChild(this.difficultyBadge); // z: 20
    this.belowToken.addChild(this.defeatedOverlay); // z: 30 - on top
    
    // Initially visible
    this.container.visible = true;
    this.container.alpha = 1;
    
    
    // Set up theme observer
    this.setupThemeObserver();

    this.setupGestureListeners();
  }

  private setupGestureListeners(): void {
    // Listen for token resize events to hide/show UI elements
    window.addEventListener(TOKEN_RESIZE_STARTED, this.onResizeStarted);
    window.addEventListener(TOKEN_RESIZE_ENDED, this.onResizeEnded);
    
    // Listen for token rotation events to hide/show UI elements
    window.addEventListener(TOKEN_TURN_STARTED, this.onRotationStarted);
    window.addEventListener(TOKEN_TURN_ENDED, this.onRotationEnded);
  }
  
  /**
   * Handle resize started events - hide UI elements except resize handles
   */
  private onResizeStarted = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const resizingTokenIds = e.detail.tokenIds;
    
    // Only hide UI if this token is being resized
    if (this.currentToken && resizingTokenIds.includes(this.currentToken.id)) {
      this.isHiddenDuringResize = true;
      
      // Hide resources and status badges during resize
      this.resources.view.visible = false;
      this.setWheelsVisible(false);
      this.nameBadge.visible = false;
      this.nameText.visible = false;
      this.conditionUI.setHidden(true);
      this.updateHeightChipVisibility();
    }
  };

  /**
   * Handle resize ended events - show UI elements again
   */
  private onResizeEnded = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const resizedTokenIds = e.detail.tokenIds;
    
    // Only restore UI if this token was being resized
    if (this.currentToken && resizedTokenIds.includes(this.currentToken.id)) {
      this.isHiddenDuringResize = false;
      
      // Force a re-render to show UI elements with correct visibility
      if (this.currentTokenSize > 0) {
        this.lastUpdateData = ''; // Clear cache to force update
        this.update(this.currentToken, this.currentTokenSize);
      }
    }
  };
  
  /**
   * Handle rotation started events - hide UI elements except rotation handles
   */
  private onRotationStarted = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const rotatingTokenIds = e.detail.tokenIds;
    
    // Only hide UI if this token is being rotated
    if (this.currentToken && rotatingTokenIds.includes(this.currentToken.id)) {
      this.isHiddenDuringRotation = true;
      
      // Hide resources and status badges during rotation
      this.resources.view.visible = false;
      this.setWheelsVisible(false);
      this.defeatedOverlay.visible = false;
      this.nameBadge.visible = false;
      this.nameText.visible = false;
      this.conditionUI.setHidden(true);
      this.updateHeightChipVisibility();
    }
  };
  
  /**
   * Handle rotation ended events - show UI elements again
   */
  private onRotationEnded = (e: CustomEvent<TokenGestureEventDetail>): void => {
    const rotatedTokenIds = e.detail.tokenIds;
    
    // Only restore UI if this token was being rotated
    if (this.currentToken && rotatedTokenIds.includes(this.currentToken.id)) {
      this.isHiddenDuringRotation = false;
      
      // Force a re-render to show UI elements with correct visibility
      if (this.currentTokenSize > 0) {
        this.lastUpdateData = ''; // Clear cache to force update
        this.update(this.currentToken, this.currentTokenSize);
      }
    }
  };
  
  /** The UI takes the light or dark theme's colours (`canvasBadgeColors`): a switch redraws it. */
  private setupThemeObserver(): void {
    this.stopThemeWatch?.();
    this.stopThemeWatch = watchDarkTheme(this.doc.body, () => {
      if (!this.currentToken || this.currentTokenSize <= 0) return;
      this.lastUpdateData = '';
      this.update(this.currentToken, this.currentTokenSize);
    });
  }
  
  
  /**
   * Redraws the UI for `token`, whose sprite is `spriteWidth` world pixels wide. With
   * `playerSettings` it is the players' copy of the UI, drawn for the player window.
   */
  public update(token: BaseToken & Partial<Character>, spriteWidth: number, playerSettings?: Pick<AtlasSettings['localPlayerView'], 'showTokenNameplates'>): void {
    const tokenSettings = this.store?.getState().tokenSettings;
    const forPlayers = playerSettings !== undefined || this.playersView;
    // Players see the resources their definitions allow, whatever the DM hides on this map.
    const viewer: ResourceViewer = forPlayers ? 'player' : 'dm';
    const definitions = this.resourceDefsProvider();
    // The map's own switches hide resources from the GM; the players' view never reads them
    const hidden = forPlayers ? [] : tokenSettings?.hiddenResources ?? [];
    const shown = visibleResources(token, definitions, viewer).filter(({ definition }) => !hidden.includes(definition.key));

    const bars = shown.filter(({ slot }) => shapeOf(slot) === 'bar');
    const wheels = shown.filter(({ slot }) => shapeOf(slot) === 'wheel');

    const resourcesKey = shown.map(({ definition, value, slot }) =>
      `${definition.key}:${slot}:${definition.name}:${definition.color}:${value.current}/${value.max}`).join('|');
    const mapShowsNameplates = tokenSettings?.showNameplates ?? false;
    // The player window's copy, and the canvas as the table's picture, name tokens as the player view's settings say
    const playersSeeNames = playerSettings?.showTokenNameplates ?? (this.playersView ? this.tableNameplates?.() : undefined);
    const showNameplate = playersSeeNames === undefined ? isNameplateVisible(token, mapShowsNameplates) : nameplateShownToPlayers(token, mapShowsNameplates, playersSeeNames);
    const conditionsKey = `${token.conditions?.join(',') ?? ''}${JSON.stringify(token.conditionValues ?? {})}`;
    // The map's rules are asked only for a token that stands off the floor
    const heightText = tokenHeight(token) !== 0 && this.measurementProvider ? heightChipText(token, this.measurementProvider()) : '';
    const defeated = isDefeated(token, definitions);
    // The ring's size setting moves the resize buttons, and with them the wheels
    const ringScale = tokenSettings?.tokenRingSize ?? 1;
    const updateKey = `${resourcesKey}_${forPlayers}_${defeated}_${spriteWidth}_${ringScale}_${this.isHovered}_${this.isSelected}_${token.name || ''}_${showNameplate}_${token.statblockName || ''}_${conditionsKey}_${heightText}_${squareCorners()}`;

    // Skip update if nothing has changed
    if (this.lastUpdateData === updateKey) {
      return;
    }

    this.lastUpdateData = updateKey;

    // Clear previous graphics
    this.difficultyBadge.removeChildren();
    this.defeatedOverlay.clear();
    this.nameBadge.clear();
    this.nameText.text = '';
    this.nameplateHalfWidth = 0;
    
    // Check if we have any data to display
    const hasResources = bars.length > 0 || wheels.length > 0;
    // showNameplate is already calculated above for change detection

    const hasConditions = (token.conditions?.length ?? 0) > 0;

    // Store current token data for theme updates
    this.currentToken = token;
    this.currentTokenSize = spriteWidth;

    // Anchor the UI on the token's edges; everything below is laid out from there in UI units
    this.belowToken.position.set(0, spriteWidth / 2);
    this.refreshConditions();
    this.conditionUI.setHidden(this.isHiddenDuringResize || this.isHiddenDuringRotation);
    this.heightChip.write(heightText);
    this.heightText = heightText;
    this.updateHeightChipVisibility();

    // Before the early return: the controls lay out from the stack's slots, which must empty with it
    const baseGap = 2; // Gap between token and first bar
    this.resources.update(bars, baseGap, this.canAnimateValues());
    this.wheels.update(wheels);
    this.wheelsAtRest = forPlayers;
    this.setRevealAlpha(this.resources.getTextAlpha());

    this.hasContent = hasResources || showNameplate || hasConditions || heightText !== '';
    this.container.visible = this.hasContent && !this.hiddenWithToken;
    if (!this.hasContent) {
      this.layoutUIScale();
      return;
    }

    // A defeated token's first defeating bar is darkened
    const defeatedSlot = defeated ? this.defeatedSlot(shown) : undefined;
    if (defeatedSlot) {
      this.defeatedOverlay.roundRect(defeatedSlot.left, defeatedSlot.top, defeatedSlot.width, defeatedSlot.height, uiCorner(barDimensions.token.radius))
        .fill({ color: 0x000000, alpha: 0.4 });
    }

    // Name badge - only show if showNameplate is true AND there's a meaningful name
    const displayName = tokenDisplayName(token);

    // Only show nameplate if enabled AND we have a name to display
    if (showNameplate && displayName) {
      const isDarkMode = isDarkTheme();
      const { background: bgColor, stroke: strokeColor } = canvasBadgeColors();
      const style = nameplateStyle(strokeColor);
      if (this.nameText.style !== style) this.nameText.style = style;
      this.nameText.text = displayName;
      // In PIXI v8, text updates automatically when setting the text property
      const textBounds = this.nameText.getLocalBounds();
      
      this.nameText.alpha = NAMEPLATE_TEXT.alpha;
      
      // Badge dimensions - use fixed sizes  
      const scaledTextScale = NAMEPLATE_TEXT.textScale;
      const scaledWidth = textBounds.width * scaledTextScale;
      const padding = NAMEPLATE_TEXT.padding;
      const badgeWidth = Math.max(scaledWidth + padding * 2, 40); // Fixed min width
      const badgeHeight = NAMEPLATE_HEIGHT;
      this.nameplateHalfWidth = badgeWidth / 2;
      const badgeRadius = uiCorner(badgeHeight / 2);
      
      // Position the name badge so its bottom edge aligns with the token's bottom edge
      const nameY = -badgeHeight / 2;
      
      // Draw rounded rectangle background
      this.nameBadge.clear();
      this.nameBadge.roundRect(-badgeWidth/2, nameY - badgeHeight/2, badgeWidth, badgeHeight, badgeRadius)
        .fill({ color: bgColor, alpha: 1 }); // Fully opaque background
      
      // Add border — softened so it doesn't overpower the nameplate
      this.nameBadge.roundRect(-badgeWidth/2, nameY - badgeHeight/2, badgeWidth, badgeHeight, badgeRadius)
        .stroke({ width: 0.5, color: strokeColor, alpha: isDarkMode ? 0.4 : 0.3 });
      
      // Position text in center of badge
      this.nameText.anchor.set(0.5, 0.5);
      this.nameText.position.set(0, nameY);
      this.nameText.scale.set(NAMEPLATE_TEXT.textScale);
    }
    
    // Hide unused elements (but respect resize and rotation hidden state)
    const isHidden = this.isHiddenDuringResize || this.isHiddenDuringRotation;
    this.resources.view.visible = bars.length > 0 && !isHidden;
    this.setWheelsVisible(!isHidden);
    this.difficultyBadge.visible = false; // Never show difficulty badge
    this.defeatedOverlay.visible = defeatedSlot !== undefined && !isHidden;
    const hasDisplayName = showNameplate && !!displayName;
    this.nameBadge.visible = hasDisplayName && !isHidden; // Only show if enabled, has name, and not hidden
    this.nameText.visible = hasDisplayName && !isHidden; // Only show if enabled, has name, and not hidden
    // The wheels stand clear of the bars and nameplate just drawn
    this.layoutUIScale();
  }
  
  /** The bar of the first shown resource whose spending defeated the token. */
  private defeatedSlot(shown: readonly VisibleResource[]): ResourceSlot | undefined {
    const key = shown.find(({ definition, value, slot }) => definition.defeatedWhenSpent && shapeOf(slot) === 'bar'
      && isSpent(definition, value))?.definition.key;
    return key === undefined ? undefined : this.resources.layout().find((slot) => slot.key === key);
  }

  /** Where each shown resource sits: bars in units of the bottom-edge anchor, wheels in units of their side's anchor. */
  public getResourceSlots(): readonly ResourceSlot[] {
    return [
      ...(this.resources.view.visible ? this.resources.layout() : []),
      ...(this.besideToken.visible ? this.wheels.layout() : []),
    ];
  }

  /**
   * How far this token's bars reach below it while it is selected, in world units; the frame
   * around a selection of two or more encloses them. The wheels stand outside the frame. Taken at
   * the selected size itself, not at the size the UI is still growing from, so the frame drawn
   * when the selection changes fits.
   */
  public getBarsReach(): number {
    return (this.resources.view.visible ? this.barsBottom() : 0) * this.selectedScale();
  }

  /** How far this token's bars reach to either side of its centre while it is selected, in world units; 0 without bars. */
  public getBarsHalfWidth(): number {
    if (!this.resources.view.visible) return 0;
    const half = Math.max(0, ...this.resources.layout().map((slot) => Math.max(Math.abs(slot.left), Math.abs(slot.left + slot.width))));
    return half * this.selectedScale();
  }

  /** Where the lowest bar ends below the token's bottom edge, in UI units; 0 without bars. */
  private barsBottom(): number {
    return Math.max(0, ...this.resources.layout().map((slot) => slot.top + slot.height));
  }

  /**
   * Lights resource `key` as its own overlay does for a single selected token (`TokenControlsUI`):
   * as hovered, or as `active` while its editor is open; null takes the light away. This is the
   * GM's UI: players' pictures draw renderers of their own.
   */
  public markResource(key: string | null, active: boolean): void {
    const slot = key === null ? undefined : this.getResourceSlots().find((candidate) => candidate.key === key);
    if (!slot) {
      this.resourceMark?.area.hide();
      return;
    }
    if (this.resourceMark?.key !== slot.key) {
      if (this.resourceMark) destroyTree(this.resourceMark.area);
      const color = this.resourceDefsProvider().find((definition) => definition.key === slot.key)?.color;
      const area = new ResourceBarHitArea(color ? colorNumber(color) : 0xffffff);
      area.eventMode = 'none';
      area.zIndex = RESOURCE_MARK_Z_INDEX;
      this.resourceMark = { key: slot.key, area };
    }
    const { area } = this.resourceMark;
    ({ bar: this.belowToken, wheel: this.besideToken, 'wheel-left': this.leftOfToken })[slot.kind].addChild(area);
    area.layout(slot);
    area.setHovered(!active);
    area.setActive(active);
  }

  /**
   * Leaves this token's bars and wheels undrawn while another layer draws them in its own places (an online
   * player's selected token, with its +/- buttons); their slots and anchors stay to be read.
   */
  public setResourcesDrawnElsewhere(elsewhere: boolean): void {
    for (const part of [this.resources.view, this.defeatedOverlay, this.besideToken, this.leftOfToken]) part.renderable = !elsewhere;
  }

  /** The key of the resource drawn at `point` on the screen, or null. */
  public resourceAt(point: { x: number; y: number }): string | null {
    const anchors = { bar: this.belowToken, wheel: this.besideToken, 'wheel-left': this.leftOfToken };
    for (const slot of this.getResourceSlots()) {
      const { x, y } = anchors[slot.kind].toLocal(point);
      if (x >= slot.left && x <= slot.left + slot.width && y >= slot.top && y <= slot.top + slot.height) return slot.key;
    }
    return null;
  }

  /** Where the right wheels' column hangs from, in world units from the token's centre; the left one is its mirror. */
  public getWheelAnchor(): { x: number; y: number } {
    return { x: this.besideToken.position.x, y: this.besideToken.position.y };
  }

  private canAnimateValues(): boolean {
    return !prefersReducedMotion(this.doc.body);
  }

  public getContainer(): Container {
    return this.container;
  }

  /** Current scale of the bars, nameplate and condition markers, including mid-transition. */
  public getUIScale(): number {
    return this.belowToken.scale.x;
  }

  /**
   * Re-applies the UI scale after the viewport zoomed. A resting UI keeps its scale at every zoom:
   * only its height chip and conditions card follow the zoom, and they are placed once they show.
   */
  public refreshScale(): void {
    if (this.currentTokenSize <= 0) return;
    this.zoomMissed = !this.followsZoom();
    if (this.zoomMissed) return;
    const { ringRadius, cardScale } = this.conditionsLayout();
    this.conditionUI.setCardScale(ringRadius, cardScale);
    this.layoutUIScale();
  }

  /** Whether something this UI shows follows the zoom: a selected token's size, the height chip, the conditions card. */
  private followsZoom(): boolean {
    return this.emphasis.value > 0 || this.emphasis.targetValue > 0 || this.heightChip.view.visible || this.conditionUI.cardShown;
  }

  /**
   * What shows of the UI changed: places what follows the zoom, if the zoom changed while nothing of
   * it showed, and has the UI measured again (laying it out has it measured). A UI that stays laid
   * out for a zoom gone by shows nothing that follows the zoom, so it reaches no further than measured.
   */
  private shownChanged(): void {
    if (this.zoomMissed) this.refreshScale();
    else this.onExtentChange?.();
  }

  /** Redraws the condition badges from the current definitions, e.g. after an icon or colour was edited. */
  public refreshConditions(): void {
    if (!this.currentToken || this.currentTokenSize <= 0) return;
    this.conditionUI.update(this.currentToken, this.conditionDefsProvider?.() ?? [], this.conditionsLayout());
  }

  /**
   * Condition badges sit on the token's ring and grow with the token, like its resize and rotate
   * buttons, whatever the selection; the hover card keeps a constant screen size, like a tooltip.
   */
  private conditionsLayout(): TokenConditionsLayout {
    const badgeScale = tokenUIScale(this.currentTokenSize);
    const zoom = this.zoomProvider?.();
    return { ringRadius: this.ringRadius(), badgeScale, cardScale: zoom ? 1 / zoom : badgeScale };
  }

  /** Radius of the middle of the token's ring, in world units. */
  private ringRadius(): number {
    const state = this.store?.getState();
    const ringScale = state?.tokenSettings?.tokenRingSize ?? 1;
    return getTokenRingCenterRadius(this.currentTokenSize * ringScale, computeTokenStrokeWidth(state?.grid?.size ?? 70), ringScale);
  }

  /**
   * The canvas leaves the token out (hidden, or unseen by the players in session view): its UI
   * stays hidden through every `update`, until the token shows again.
   */
  public setHiddenWithToken(hidden: boolean): void {
    this.hiddenWithToken = hidden;
    this.container.visible = this.hasContent && !hidden;
  }

  /** Whether the UI has something to show: what the GM's view shows of it. */
  public get showsContent(): boolean {
    return this.hasContent;
  }

  /** Marks the pointer as down on this token; a held or dragged token keeps its UI at rest. */
  public setHeld(held: boolean): void {
    if (this.isHeld === held) return;
    this.isHeld = held;
    this.updateEmphasis();
    this.updateConditionCard();
    this.updateHeightChipVisibility();
  }

  /** The chip steps aside while its token is resized, turned, pressed or dragged, as the conditions card does. */
  private updateHeightChipVisibility(): void {
    this.heightChip.view.visible = this.heightText !== '' && !this.isHiddenDuringResize && !this.isHiddenDuringRotation && !this.isHeld;
    this.shownChanged();
  }

  /** Eases the UI to a selected token's on-screen size, or back to rest while unselected or held. */
  private updateEmphasis(): void {
    const target = this.isSelected && !this.isHeld ? 1 : 0;
    if (target === this.emphasis.targetValue) return;
    if (prefersReducedMotion(this.doc.body)) this.emphasis.jumpTo(target);
    else this.emphasis.animateTo(target);
    this.shownChanged();
  }

  /** The scale of a selected token's UI: its constant size on screen, never below the resting size. */
  private selectedScale(): number {
    const resting = restingTokenUIScale(this.store?.getState().grid?.size ?? 70);
    const zoom = this.zoomProvider?.();
    return zoom ? selectedTokenUIScale(resting, zoom) : resting;
  }

  /**
   * Scales the anchors between `restingTokenUIScale` and `selectedTokenUIScale` by the
   * current emphasis, and moves the wheels' columns clear of what grew. The selected size
   * follows the zoom, so it is recomputed on every call.
   */
  private layoutUIScale(): void {
    const state = this.store?.getState();
    const gridSize = state?.grid?.size ?? 70;
    const ringScale = state?.tokenSettings?.tokenRingSize ?? 1;
    const resting = restingTokenUIScale(gridSize);
    const scale = resting + (this.selectedScale() - resting) * this.emphasis.value;
    this.belowToken.scale.set(scale);
    this.besideToken.scale.set(scale);
    this.leftOfToken.scale.set(scale);
    const anchor = wheelAnchor({
      spriteSize: this.currentTokenSize,
      gridSize,
      ringScale,
      uiScale: scale,
      barsBottom: this.barsBottom(),
      barButtons: this.barButtonRoom.value,
      barButtonSpan: this.barButtonSpan,
      nameplateHalfWidth: this.nameplateHalfWidth,
    });
    this.besideToken.position.set(anchor.x, anchor.y);
    this.leftOfToken.position.set(-anchor.x, anchor.y);
    // The chip keeps one size on screen, like the condition card. At rest it stands over the ring's
    // outer edge, above its badges where the token has conditions (they fan out up to the top), and
    // rises over the rotate button while the token is selected; both grow with the token
    const tokenScale = tokenUIScale(this.currentTokenSize);
    const restingReach = (this.currentToken?.conditions?.length ?? 0) > 0
      ? (CONDITION_BADGE_RADIUS + 1) * tokenScale
      : (computeTokenStrokeWidth(gridSize) * ringScale) / 2;
    const handleReach = (RESIZE_HANDLE_SIZE / 2) * tokenScale;
    const reach = restingReach + this.emphasis.value * Math.max(0, handleReach - restingReach);
    const zoom = this.zoomProvider?.();
    this.heightChip.place(this.ringRadius(), zoom ? 1 / zoom : 1, reach);
    // A selected token's text keeps a constant screen size, which the resting resolution covers
    this.setTextResolution(tokenTextResolution(resting));
    this.onScaleChange?.(scale);
    this.onExtentChange?.();
  }

  /** Re-rasterises the nameplate and bar numbers only when their resolution changes. */
  private setTextResolution(resolution: number): void {
    if (this.nameText.resolution !== resolution) this.nameText.resolution = resolution;
    this.resources.setResolution(resolution);
    this.wheels.setResolution(resolution);
  }
  
  public setVisibility(visible: boolean): void {
    this.container.visible = visible;
  }
  
  public setHoverState(hovered: boolean, modifierKeyDown = false): void {
    this.isHovered = hovered;
    this.updateTextVisibility();
    this.isPlainHover = hovered && !modifierKeyDown;
    this.updateConditionCard();
  }

  /** The conditions card is for looking at a token: selecting, pressing or dragging it hides the card. */
  private updateConditionCard(): void {
    this.conditionUI.setHovered(this.isPlainHover && !this.isSelected && !this.isHeld);
    this.shownChanged();
  }

  /**
   * Shows the conditions card or hides it whatever this UI's own hover: used by an online player
   * view to show the card of the token under a player's pointer while leaving bars and nameplate at rest.
   */
  public showConditionCard(shown: boolean): void {
    this.conditionUI.setHovered(shown);
    this.shownChanged();
  }
  
  /** Where the token lies in the pile, which this UI follows. */
  public setPilePlace(place: number): void {
    this.pilePlace = place;
    this.restack();
  }

  private restack(): void {
    this.container.zIndex = this.pilePlace + (this.isSelected ? SELECTED_RAISE : 0);
  }

  public setSelectionState(selected: boolean): void {
    if (this.isSelected === selected) return;
    this.isSelected = selected;
    this.restack();
    this.updateEmphasis();
    this.updateConditionCard();
    this.updateTextVisibility();
  }
  
  /**
   * The GM's canvas shows the players' view (session view, the peek) or the GM's own: in the
   * players' view it draws the resources players see, its wheels at rest, as the player window does.
   */
  public setPlayersView(on: boolean): void {
    if (this.playersView === on) return;
    this.playersView = on;
    if (!this.currentToken || this.currentTokenSize <= 0) return;
    this.lastUpdateData = '';
    this.update(this.currentToken, this.currentTokenSize);
  }

  /**
   * Whether this token's controls show the bars' +/- buttons. The wheels make room at once, so
   * they never cover a button, and give it back as the UI shrinks.
   */
  public setBarButtonsShown(shown: boolean, span?: number): void {
    // The span is kept while the room is given back, so the wheels close in from where they stood
    if (shown) this.barButtonSpan = span;
    if (shown || prefersReducedMotion(this.doc.body)) this.barButtonRoom.jumpTo(shown ? 1 : 0);
    else this.barButtonRoom.animateTo(0);
  }

  /** Shows or hides the wheels of both sides, e.g. during a resize. */
  private setWheelsVisible(visible: boolean): void {
    this.besideToken.visible = visible;
    this.leftOfToken.visible = visible;
  }

  /** Bar numbers, wheels and the height chip show on hover and selection; wheels and chip at rest always. */
  private setRevealAlpha(alpha: number): void {
    this.resources.setTextAlpha(alpha);
    const wheelAlpha = this.wheelsAtRest ? 1 : alpha;
    this.wheels.setAlpha(wheelAlpha);
    this.heightChip.view.alpha = wheelAlpha;
  }

  private updateTextVisibility(): void {
    const shouldShowText = this.isHovered || this.isSelected;
    const targetAlpha = shouldShowText ? 1 : 0;
    
    // Cancel any existing animation
    if (this.fadeAnimation !== null) {
      window.cancelAnimationFrame(this.fadeAnimation);
      this.fadeAnimation = null;
    }
    
    // Animate the text alpha
    const animate = (): void => {
      const currentAlpha = this.resources.getTextAlpha();
      const diff = targetAlpha - currentAlpha;
      
      // If we're close enough, just set the final value
      if (Math.abs(diff) < 0.05) {
        this.setRevealAlpha(targetAlpha);
        this.fadeAnimation = null;
        return;
      }
      
      // Smooth animation with easing
      const step = diff * 0.15; // Adjust this value to control animation speed
      this.setRevealAlpha(currentAlpha + step);
      
      // Continue animation
      this.fadeAnimation = window.requestAnimationFrame(animate);
    };
    
    animate();
  }
  
  
  private setupTokenRing(): void {
    // Token ring setup functionality would go here
    // This method is not currently implemented
  }
  
  destroy(): void {
    // End any active editing
    this.endNameEdit();
    this.emphasis.cancel();
    this.barButtonRoom.cancel();
    this.resources.destroy();
    this.wheels.destroy();
    
    // Cancel any pending animation
    if (this.fadeAnimation !== null) {
      window.cancelAnimationFrame(this.fadeAnimation);
      this.fadeAnimation = null;
    }
    
    // Clean up theme observers
    this.stopThemeWatch?.();
    this.stopThemeWatch = null;
    if (this.editThemeObserver) {
      this.editThemeObserver.disconnect();
      this.editThemeObserver = null;
    }
    
    // Clean up window listeners
    window.removeEventListener(TOKEN_RESIZE_STARTED, this.onResizeStarted);
    window.removeEventListener(TOKEN_RESIZE_ENDED, this.onResizeEnded);
    window.removeEventListener(TOKEN_TURN_STARTED, this.onRotationStarted);
    window.removeEventListener(TOKEN_TURN_ENDED, this.onRotationEnded);
    
    this.conditionUI.destroy();

    // Clear references
    this.currentToken = null;
    this.currentTokenSize = 0;

    // Destroy container and children
    destroyTree(this.container);
  }
  
  /**
   * Start inline editing of the token name
   */
  public startNameEdit(): void {
    if (this.isEditingName || !this.currentToken || !this.store) return;
    
    // Only allow editing if nameplate is visible
    const mapShowsNameplates = this.store.getState().tokenSettings?.showNameplates ?? false;
    if (!isNameplateVisible(this.currentToken, mapShowsNameplates)) return;
    
    this.isEditingName = true;
    this.originalName = this.currentToken.name || '';
    
    // Keep the PIXI text visible
    this.nameText.visible = true;
    
    // Create a hidden HTML input to capture keyboard events
    const input = this.doc.body.createEl('input');
    input.type = 'text';
    input.value = this.originalName || '';
    input.className = 'atlas-offscreen-input';
    input.setAttribute('tabindex', '-1');
    
    // Add the hidden input to capture keyboard events
    this.editInput = input;
    
    // Focus the hidden input to capture keyboard events
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    
    // Monitor for theme changes during editing
    if (typeof MutationObserver !== 'undefined') {
      if (this.editThemeObserver) {
        this.editThemeObserver.disconnect();
      }

      this.editThemeObserver = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
          if (mutation.type === 'attributes' && 
              (mutation.attributeName === 'class' || mutation.attributeName === 'style')) {
            // Theme or CSS variables might have changed, update colors
            window.setTimeout(updateNameBadgeAndCursor, 0);
          }
        });
      });
      
      // Observe changes to document root and body for theme changes
      this.editThemeObserver.observe(this.doc.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style']
      });
      this.editThemeObserver.observe(this.doc.body, {
        attributes: true,
        attributeFilter: ['class', 'style']
      });
    }
    
    // Function to get Obsidian's accent color
    const getAccentColor = (): number => {
      const accentColor = getComputedStyle(this.doc.documentElement).getPropertyValue('--accent-h');
      const accentS = getComputedStyle(this.doc.documentElement).getPropertyValue('--accent-s');
      const accentL = getComputedStyle(this.doc.documentElement).getPropertyValue('--accent-l');
      
      let hexColor = 0x6366f1; // Default purple if CSS vars not available
      if (accentColor && accentS && accentL) {
        // Create HSL color string and convert to hex
        const hsl = `hsl(${accentColor}, ${accentS}, ${accentL})`;
        const tempDiv = this.doc.body.createDiv();
        tempDiv.style.color = hsl;
        const computedColor = getComputedStyle(tempDiv).color;
        tempDiv.remove();
        
        // Parse rgb() to hex
        const rgbMatch = computedColor.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
        if (rgbMatch && rgbMatch[1] && rgbMatch[2] && rgbMatch[3]) {
          const r = parseInt(rgbMatch[1]);
          const g = parseInt(rgbMatch[2]);
          const b = parseInt(rgbMatch[3]);
          hexColor = (r << 16) | (g << 8) | b;
        }
      }
      return hexColor;
    };
    
    // Function to update both badge size and cursor position
    const updateNameBadgeAndCursor = (): void => {
      const isDarkMode = isDarkTheme();
      const { background: bgColor, stroke: strokeColor } = canvasBadgeColors();
      
      // Get current text bounds
      const textBounds = this.nameText.getLocalBounds();
      
      // Badge dimensions (same as normal badge) - use fixed sizes
      const scaledTextScale = NAMEPLATE_TEXT.textScale;
      const scaledTextWidth = textBounds.width * scaledTextScale;
      const padding = NAMEPLATE_TEXT.padding;
      const badgeWidth = Math.max(scaledTextWidth + padding * 2, 40); // Fixed min width
      const badgeHeight = 14; // Fixed height
      const badgeRadius = uiCorner(badgeHeight / 2);
      // A longer name pushes the wheels out, and their controls with them
      this.nameplateHalfWidth = badgeWidth / 2;
      this.layoutUIScale();
      
      // Get current name badge position
      const nameY = this.nameText.position.y;
      
      // Redraw the name badge with new size and editing glow
      this.nameBadge.clear();
      this.nameBadge.roundRect(-badgeWidth/2, nameY - badgeHeight/2, badgeWidth, badgeHeight, badgeRadius)
        .fill({ color: bgColor, alpha: 1 }); // Fully opaque background
      
      // Add accent color stroke during editing
      if (this.isEditingName) {
        const accentColor = getAccentColor();
        
        // Single accent-colored stroke for editing highlight
        this.nameBadge.roundRect(-badgeWidth/2, nameY - badgeHeight/2, badgeWidth, badgeHeight, badgeRadius)
          .stroke({ width: 1.5, color: accentColor, alpha: 0.8 });
      } else {
        // Normal subtle border when not editing
        this.nameBadge.roundRect(-badgeWidth/2, nameY - badgeHeight/2, badgeWidth, badgeHeight, badgeRadius)
          .stroke({ width: 0.5, color: strokeColor, alpha: isDarkMode ? 0.4 : 0.3 });
      }
      
      // Update cursor position based on actual cursor position in the input
      const textHeight = textBounds.height * scaledTextScale;
      
      // Calculate cursor position based on text cursor position
      const cursorPosition = this.editInput ? this.editInput.selectionStart || 0 : 0;
      const textBeforeCursor = this.nameText.text.substring(0, cursorPosition);
      
      // Create temporary text to measure width up to cursor
      const tempText = new Text({
        text: textBeforeCursor,
        style: this.nameText.style
      });
      // Use the scaledTextScale already defined above
      const textWidthToCursor = tempText.getLocalBounds().width * scaledTextScale;
      
      // Calculate cursor position
      const cursorX = this.nameText.x - (textBounds.width * scaledTextScale) / 2 + textWidthToCursor;
      const cursorY = this.nameText.y;
      
      // Clean up temporary text
      tempText.destroy();
      
      // Get cursor color using the accent color function
      const cursorColor = getAccentColor();
      
      // Draw cursor as rounded rectangle for proper rounded corners
      this.editCursor.clear();
      const cursorHeight = Math.max(textHeight, 12); // Fixed minimum cursor height
      const cursorWidth = 1.5; // Fixed width
      
      // Draw a rounded rectangle for the cursor
      this.editCursor.roundRect(
        cursorX - cursorWidth/2, 
        cursorY - cursorHeight/2, 
        cursorWidth, 
        cursorHeight, 
        cursorWidth/2 // Radius = half width for fully rounded ends
      ).fill({ color: cursorColor, alpha: 1 });
      
    };
    
    // Show and position cursor
    this.editCursor.visible = true;
    this.editCursor.alpha = 1; // Ensure it starts visible
    updateNameBadgeAndCursor();
    
    // Start blinking cursor
    let cursorVisible = true;
    this.cursorBlinkInterval = window.setInterval(() => {
      cursorVisible = !cursorVisible;
      this.editCursor.alpha = cursorVisible ? 1 : 0;
    }, 500);
    
    // Event handlers will be defined and attached later
    
    // Handle saving
    const saveEdit = (): void => {
      if (!this.isEditingName || !this.editInput || !this.currentToken || !this.store) return;
      
      const newName = this.editInput.value.trim();
      
      // Only update if name changed
      if (newName !== this.originalName) {
        this.store.getState().updateToken(this.currentToken.id, { name: newName === '' ? undefined : newName });
        
        // Force a re-render of this UI by clearing the cache
        this.lastUpdateData = '';
        
        // Update our local reference
        if (this.currentToken) {
          this.currentToken = { ...this.currentToken, name: newName };
        }
      }
      
      this.endNameEdit();
      
      // Force update to show the new name
      if (this.currentToken && this.currentTokenSize > 0) {
        this.update(this.currentToken, this.currentTokenSize);
      }
    };
    
    // Handle canceling
    const cancelEdit = (): void => {
      this.endNameEdit();
    };
    
    // Event handlers - be more careful about event handling
    const keydownHandler = (e: KeyboardEvent): void => {
      // Only handle events if we're actually editing
      if (!this.isEditingName) return;
      
      e.stopPropagation();
      e.stopImmediatePropagation();
      
      if (e.key === 'Enter') {
        e.preventDefault();
        saveEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEdit();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
        // Allow arrow keys and home/end for navigation - update cursor position after the event
        window.setTimeout(() => {
          updateNameBadgeAndCursor();
        }, 0);
      }
    };
    
    const blurHandler = (): void => {
      // Small delay to handle click events
      window.setTimeout(() => {
        if (this.isEditingName) {
          saveEdit();
        }
      }, 100);
    };
    
    const clickHandler = (): void => {
      updateNameBadgeAndCursor();
    };
    
    const keyupHandler = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
        updateNameBadgeAndCursor();
      }
    };
    
    const inputHandler = (): void => {
      const displayText = input.value || t('token.clickToName');
      this.nameText.text = displayText;
      // Set text opacity based on whether it's a placeholder (same as normal)
      this.nameText.alpha = input.value ? 0.6 : 0.3;
      // Update both badge size and cursor position after text change
      updateNameBadgeAndCursor();
    };
    
    input.addEventListener('keydown', keydownHandler);
    input.addEventListener('blur', blurHandler);
    input.addEventListener('click', clickHandler);
    input.addEventListener('keyup', keyupHandler);
    input.addEventListener('input', inputHandler);
    
    // Store handlers for cleanup
    this.removeEditInputListeners = (): void => {
      input.removeEventListener('keydown', keydownHandler);
      input.removeEventListener('blur', blurHandler);
      input.removeEventListener('click', clickHandler);
      input.removeEventListener('keyup', keyupHandler);
      input.removeEventListener('input', inputHandler);
    };
  }
  
  /**
   * End inline editing of the token name
   */
  private endNameEdit(): void {
    if (!this.isEditingName) return;
    
    this.isEditingName = false;
    
    // Hide cursor
    this.editCursor.visible = false;
    
    // Stop cursor blinking
    if (this.cursorBlinkInterval !== null) {
      window.clearInterval(this.cursorBlinkInterval);
      this.cursorBlinkInterval = null;
    }
    
    // Remove input element with proper cleanup
    if (this.editInput) {
      this.removeEditInputListeners?.();
      this.removeEditInputListeners = null;
      
      // Remove from DOM
      this.editInput.remove();
      this.editInput = null;
    }
    
    // Stop editing observer only; keep base theme observer active
    if (this.editThemeObserver) {
      this.editThemeObserver.disconnect();
      this.editThemeObserver = null;
    }
    
    // Redraw the name badge without glow effect
    if (this.currentToken && this.currentTokenSize > 0) {
      // Force update to remove glow effect
      this.lastUpdateData = '';
      this.update(this.currentToken, this.currentTokenSize);
    }
    
    // Name text is already visible, no need to show it again
  }
}
