import { ResourceBarHitArea } from './ResourceBarHitArea';
import { colorNumber } from './token-renderer/resources/gaugeLook';
import type { AtlasSettings } from '../services/SettingsService';
import { Container, Graphics, Text, type Texture, type Ticker } from 'pixi.js';
import type { Character, BaseToken } from '../types';
import type { ViewAtlasState } from '../storeFactory';
import type { StoreApi } from 'zustand';
import { barDimensions } from '../styles/designTokens';
import { TokenConditionsUI, type TokenConditionsLayout } from './token-renderer/TokenConditionsUI';
import { HeightChip } from './token-renderer/HeightChip';
import { CONDITION_BADGE_REACH } from './token-renderer/ConditionBadge';
import { heightChipText, tokenHeight } from '../measure/tokenHeight';
import type { MeasurementSettings } from '../grid/measurementFormat';
import { isNameplateVisible, nameplateShownToPlayers } from './token-renderer/nameplateVisibility';
import { tokenDisplayName } from './token-renderer/tokenDisplayName';
import { nameplateStyle } from './token-renderer/nameplateStyle';
import type { ConditionDefinition } from '../types/collectionSettingsTypes';
import type { TokenGestureEventDetail } from '../types/atlasWindowEvents';
import { ResourceStack, type ResourceSlot } from './token-renderer/resources/ResourceStack';
import { ResourceWheels, STEPPER_WINGS } from './token-renderer/resources/ResourceWheels';
import { wheelAnchor } from './token-renderer/resources/wheelAnchor';
import type { ResourceDefsProvider, ResourceViewer, VisibleResource } from '../resources/resourceTypes';
import { shapeOf, visibleResources } from '../resources/visibleResources';
import { destroyTree } from './utils/destroyTree';
import { canvasBadgeColors, canvasBadgeTheme, watchCanvasTheme } from './utils/canvasBadgeColors';
import { computeTokenStrokeWidth, NAMEPLATE_COVER, NAMEPLATE_HEIGHT, NAMEPLATE_TEXT, readingTokenUIScale, RESIZE_HANDLE_SIZE, restingTokenUIScale, selectedHudScale, selectedTextResolution, TOKEN_TEXT_RESOLUTION, tokenHandlePlace, tokenTextResolution, tokenUIScale } from './token-renderer/tokenSizing';
import { getTokenRingCenterRadius } from './token-renderer/tokenRingMetrics';
import { ValueTransition } from './utils/ValueTransition';
import { MOTION_NORMAL_MS, MOTION_SLOW_MS, prefersReducedMotion } from '../utils/motion';
import { t } from '../i18n';
import { squareCorners, uiCorner } from './utils/squareCorners';
import { drawRaised, type PartBox } from './utils/uiParts';
import { SELECTION_LOOK } from './selection/selectionGeometry';
import { fitText } from './token-renderer/hud/fitText';
import { NameEditor } from './token-renderer/hud/NameEditor';
import { bandAbove, crossing, type Band } from './token-renderer/hud/aboveHead';
import { HudPanel } from './token-renderer/hud/HudPanel';
import type { HudAnchors, HudInRoom, PanelRoom } from './token-renderer/hud/hudParts';
import { ValueDelta } from './token-renderer/hud/ValueDelta';
import { aboveHeight, hudLayout, type HudLayout } from './token-renderer/hud/hudLayout';
import { LARGE_NAME, LARGE_WHEEL_NUMBER, PANEL, PANEL_NAME_SCALE, panelHalfWidth, panelNameWidth } from './token-renderer/hud/panelSize';
import { WHEEL_COLUMN, WHEELS_HEIGHT } from './token-renderer/resources/wheelGeometry';
import { HintChip } from './token-renderer/hud/HintChip';
import { panelStandsAway, type PanelNeighbour } from './token-renderer/hud/panelPlace';
import { OwnerPortrait, PORTRAIT_ROOM } from './token-renderer/hud/OwnerPortrait';
import type { Box } from '../vision/polygonBounds';
import type { Point } from '../types/visionTypes';
import { TOKEN_RESIZE_ENDED, TOKEN_RESIZE_STARTED, TOKEN_TURN_ENDED, TOKEN_TURN_STARTED } from './tokenTurnEvents';

/** How long the pointer rests on a token before its panel opens: sweeping over the map opens none. */
const HOVER_DWELL_MS = 120;
/** The widest nameplate's text at rest, in UI units: about two cells. */
const RESTING_NAME_WIDTH = 118;
/** A resting bar stays inside a medium token's cell, and grows with a larger one as this share of it, up to a limit, in UI units. */
const RESTING_BAR = { share: 0.78, least: 57, most: 112 } as const;
/**
 * A resting name is never written smaller than this on screen, in pixels, and is as wide as two cells or
 * this many, as its neighbours leave room (`setNameRoom`). On a token smaller than this it waits for the pointer.
 */
const NAME_ON_SCREEN = { size: 10, width: 96, token: 24 } as const;
/** Where nobody sees to its room, a name keeps its token's scale, down to this size on screen. */
const LEAST_NAME_ON_SCREEN = 5;
/** Fewer letters than this say nothing: such a name waits for the pointer too. */
const LEAST_NAME_LETTERS = 3;

/** What the selection's highlight takes outside a token's ring, and the map left showing between it and the panel, in screen pixels. */
const RING_ROOM = SELECTION_LOOK.gap + SELECTION_LOOK.stroke + 2 * SELECTION_LOOK.keyline + 5;
/** From a token's handles and badges to a panel above or beside it, in screen pixels. */
const HANDLE_GAP = 12;
/** A panel this far from its token's edge, in screen pixels, has others in between. */
const AWAY_FROM = 40;

/** Height of the field round the name on the panel, in UI units: the caret stands in it with room above and below. */
const FIELD_HEIGHT = 8.2;
/** The corner of a field on the panel, in UI units. */
const FIELD_CORNER = 3.5;
/** And its quiet well, a share of the ink. */
const FIELD_WELL = 0.07;

/** How far the frame round several selected tokens stands from their bars, in screen pixels, and the chip under it. */
const SELECTION_FRAME = 8;
const GROUP_HINT_GAP = SELECTION_FRAME + 8;

/** Above the bars, whose views stand at 10. */
const RESOURCE_MARK_Z_INDEX = 11;

/**
 * Every token's UI lies in one layer, whole, in the order of the tokens' pile (`pilePlaces`). A selected
 * token's lies above all of them, so a neighbour never covers the bars and wheels being edited: it is
 * raised by more places than a map holds tokens.
 */
const SELECTED_RAISE = 1_000_000;

export class TokenUIRenderer implements HudInRoom {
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
  /** Opens the panel of a hovered token as a small card to read, 0 to 1. */
  private reading: ValueTransition;
  private dwell: number | null = null;
  /** The panel under the name and bars of a hovered or selected token. */
  private readonly panel = new HudPanel();
  /** Where the parts below the token stand now. */
  private layout: HudLayout = { nameY: 0, barTops: [], panel: null, bottom: 0 };
  /** Where the panel stands from its usual place under the token, in world units: where it was, where it goes, and how far it is. */
  private shift = { from: { x: 0, y: 0 }, to: { x: 0, y: 0 } };
  private readonly shiftMove = new ValueTransition(1, MOTION_NORMAL_MS, () => this.layoutUIScale());
  /** Finds the place for a panel that opens, among the tokens around; without it a panel opens under its token. */
  public placePanel: ((room: PanelRoom) => Point) | null = null;
  /** Hears that this token's panel closed. */
  public onPanelClosed: (() => void) | null = null;
  private panelOpen = false;
  /** The gauges the panel had as it found its place: they make its size. */
  private housed = '';
  /** The panel opened away from its token, others in between: it carries the token's portrait. */
  private standsAway = false;
  private readonly portrait = new OwnerPortrait();
  /** The token's own art, for that portrait. */
  public artProvider: () => Texture | null = () => null;
  /** The colour round it: that of the view's selection, where it is not the theme's accent. */
  public portraitRim: () => number | undefined = () => undefined;
  /** Another token stands right below: the resting bars lie on this one's own lower edge, without the name. 0 to 1. */
  private roomAbove = false;
  private readonly tuck = new ValueTransition(0, MOTION_NORMAL_MS, () => this.layoutUIScale());
  /** What hangs below the token gives way to another token's open panel. 1 to 0. */
  private readonly presence = new ValueTransition(1, MOTION_NORMAL_MS, () => this.layoutUIScale());
  /** Says what a press on a bar of several selected tokens changes. */
  private hint: HintChip | null = null;
  /** What the hit points last lost or won, over the art. */
  private readonly delta: ValueDelta;
  /** How far up over the token's middle its handle, badges and height reach, in world units. */
  private crown = 0;
  /** The hit points as last shown, by which a change is told; the token they are of besides. */
  private lastVital: { token: string; key: string; current: number; max: number } | null = null;
  /** The name as the token has it; what is written may be cut to its room. */
  private fullName = '';
  /** How wide the resting nameplate may be between the token's neighbours, in world units; null where nobody sees to it. */
  private nameRoom: number | null = null;
  /** The resting name finds no room for more than a letter or two. */
  private nameCrowded = false;
  /** The resources of the bar slots, one view per resource. */
  private resources: ResourceStack;
  /** Anchor of the right wheels' column (`wheelAnchor`), scaled like `belowToken`; holds the wheels of the right side. */
  private besideToken: Container;
  /** The mirror of `besideToken` on the token's left; holds the wheels of the left side. */
  private leftOfToken: Container;
  /** The resources of the wheel slots, shown on hover and selection; in the players' view at rest. */
  private wheels: ResourceWheels;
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
  private stopThemeWatch: (() => void) | null = null;
  private currentToken: (BaseToken & Partial<Character>) | null = null;
  private currentTokenSize: number = 0;
  private isHovered: boolean = false;
  private isSelected: boolean = false;
  /** It is the whole selection: only such a token gets its panel and controls. */
  private isSelectedAlone = false;
  private pilePlace = 0;
  /** The pointer is down on this token (a press or drag), which keeps its UI at rest. */
  private isHeld = false;
  /** Hovered without Cmd/Ctrl, which is reserved for the statblock preview. */
  private isPlainHover = false;
  private revealAlpha = 0;
  private readonly reveal = new ValueTransition(0, MOTION_NORMAL_MS, (alpha) => this.setRevealAlpha(alpha));
  private store: StoreApi<ViewAtlasState> | undefined;
  private lastUpdateData: string = ''; // Cache for checking if update is needed
  /** Gestures (resize, turn) this token is in, during which its UI steps aside. */
  private gestures = 0;
  /** The zoom changed while nothing this UI shows followed it (`refreshScale`). */
  private zoomMissed = false;

  // Name badge elements
  private nameBadge: Graphics;
  private nameText: Text;
  
  /** Writes the name in place. */
  private readonly nameEditor: NameEditor;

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
  /** Whether the panel is a finger's: its rows as tall as one needs. The view says so (by the device, or by what chose the token). */
  public finger: () => boolean = () => false;
  /** The resting name is written whole, however long, as for a token under the mouse whose name lies above its neighbours'. Read on `update`. */
  public wholeName = false;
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
    this.wheels = new ResourceWheels(ticker);
    this.besideToken = new Container();
    this.besideToken.addChild(this.wheels.right);
    this.leftOfToken = new Container();
    this.leftOfToken.addChild(this.wheels.left);
    this.delta = new ValueDelta(ticker, () => 1 / (this.zoomProvider?.() ?? 1), () => this.crown);
    // Conditions come last, so the hover card lies above this token's own bars and wheels
    this.container.addChild(this.belowToken, this.besideToken, this.leftOfToken, this.heightChip.view, this.delta.view, this.conditionUI.container);
    this.emphasis = new ValueTransition(0, MOTION_SLOW_MS, () => this.layoutUIScale());
    this.reading = new ValueTransition(0, MOTION_NORMAL_MS, () => this.layoutUIScale());
    
    this.resources = new ResourceStack(ticker);
    this.resources.view.zIndex = 10; // Above the nameplate, below the defeated overlay

    // Create name badge elements
    this.nameBadge = new Graphics();
    this.nameBadge.zIndex = 1; // Name badge at very bottom
    
    this.nameText = new Text({ text: '', style: nameplateStyle(0xffffff), autoGenerateMipmaps: true });
    this.nameText.scale.set(NAMEPLATE_TEXT.textScale);
    this.nameText.resolution = TOKEN_TEXT_RESOLUTION;
    this.nameText.zIndex = 2; // Name text above name badge background
    
    // Add all elements below the token in the correct order (no sorting needed)
    this.belowToken.addChild(this.panel.view); // z: 0 - the panel under all of it
    this.belowToken.addChild(this.nameBadge); // z: 1 - name badge
    this.belowToken.addChild(this.nameText); // z: 2 - name text
    this.portrait.view.zIndex = 3;
    this.belowToken.addChild(this.portrait.view);
    this.nameEditor = new NameEditor({
      doc, text: this.nameText, parent: this.belowToken, done: (name) => this.nameWritten(name),
      laidOut: (accent) => { this.drawNameplate(accent); this.layoutUIScale(); },
    });
    this.belowToken.addChild(this.resources.view); // z: 10
    
    // Initially visible
    this.container.visible = true;
    this.container.alpha = 1;
    
    
    // Set up theme observer
    this.setupThemeObserver();

    this.setupGestureListeners();
  }

  private setupGestureListeners(): void {
    // Listen for token resize events to hide/show UI elements
    window.addEventListener(TOKEN_RESIZE_STARTED, this.onGestureStarted);
    window.addEventListener(TOKEN_RESIZE_ENDED, this.onGestureEnded);
    
    // Listen for token rotation events to hide/show UI elements
    window.addEventListener(TOKEN_TURN_STARTED, this.onGestureStarted);
    window.addEventListener(TOKEN_TURN_ENDED, this.onGestureEnded);
  }
  
  /** The token is resized or turned: all of its UI but its handles steps aside. */
  private readonly onGestureStarted = (e: CustomEvent<TokenGestureEventDetail>): void => {
    if (!this.currentToken || !e.detail.tokenIds.includes(this.currentToken.id)) return;
    this.gestures++;
    this.resources.view.visible = false;
    this.panel.view.renderable = false;
    this.setWheelsVisible(false);
    this.nameBadge.visible = false;
    this.nameText.visible = false;
    this.conditionUI.setHidden(true);
    this.updateHeightChipVisibility();
  };

  private readonly onGestureEnded = (e: CustomEvent<TokenGestureEventDetail>): void => {
    if (!this.currentToken || !e.detail.tokenIds.includes(this.currentToken.id)) return;
    this.gestures = Math.max(0, this.gestures - 1);
    if (this.currentTokenSize <= 0) return;
    this.lastUpdateData = ''; // What stepped aside shows again
    this.update(this.currentToken, this.currentTokenSize);
  };

  /** The UI takes the light or dark theme's colours (`canvasBadgeColors`): a switch redraws it. */
  private setupThemeObserver(): void {
    this.stopThemeWatch?.();
    this.stopThemeWatch = watchCanvasTheme(this.doc.body, () => {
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
    // The ring's size setting moves the resize buttons, and with them the wheels
    const ringScale = tokenSettings?.tokenRingSize ?? 1;
    const updateKey = `${resourcesKey}_${forPlayers}_${spriteWidth}_${ringScale}_${token.name || ''}_${showNameplate}_${token.statblockName || ''}_${conditionsKey}_${heightText}_${squareCorners()}_${this.wholeName}`;

    // Skip update if nothing has changed
    if (this.lastUpdateData === updateKey) {
      return;
    }

    this.lastUpdateData = updateKey;

    // Clear previous graphics; a name being written stays on show
    const { writing } = this.nameEditor;
    if (!writing) {
      this.nameBadge.clear();
      this.nameText.text = '';
      this.nameplateHalfWidth = 0;
    }
    
    // Check if we have any data to display
    const hasResources = bars.length > 0 || wheels.length > 0;
    // showNameplate is already calculated above for change detection

    const hasConditions = (token.conditions?.length ?? 0) > 0;

    // Store current token data for theme updates
    this.currentToken = token;
    this.currentTokenSize = spriteWidth;

    // Anchor the UI on the token's edges; everything below is laid out from there in UI units
    this.refreshConditions();
    this.conditionUI.setHidden(this.gestures > 0);
    this.heightChip.write(heightText);
    this.heightText = heightText;
    this.updateHeightChipVisibility();

    // Before the early return: the controls lay out from the stack's slots, which must empty with it
    this.resources.update(bars, this.canAnimateValues());
    this.wheels.update(wheels, this.canAnimateValues());
    this.wheelsAtRest = forPlayers;
    this.tellVitalChange(token.id, shown, !forPlayers && this.canAnimateValues());
    this.setRevealAlpha(this.revealAlpha);

    this.hasContent = hasResources || showNameplate || hasConditions || heightText !== '';
    this.container.visible = this.hasContent && !this.hiddenWithToken;
    if (!this.hasContent) {
      this.followBars();
      this.layoutUIScale();
      return;
    }

    // Name badge - only show if showNameplate is true AND there's a meaningful name
    const displayName = tokenDisplayName(token);

    this.fullName = showNameplate ? displayName ?? '' : '';
    if (this.fullName && !writing) this.writeName();
    
    // Hide unused elements (but respect resize and rotation hidden state)
    const isHidden = this.gestures > 0;
    this.resources.view.visible = bars.length > 0 && !isHidden;
    this.setWheelsVisible(!isHidden);
    this.panel.view.renderable = !isHidden;
    const hasDisplayName = (showNameplate && !!displayName) || writing;
    this.nameBadge.visible = hasDisplayName && !isHidden; // Only show if enabled, has name, and not hidden
    this.nameText.visible = hasDisplayName && !isHidden; // Only show if enabled, has name, and not hidden
    this.followBars();
    // The wheels stand clear of the bars and nameplate just drawn
    this.layoutUIScale();
  }
  
  /** Lets a change of the hit points rise off the token; a new maximum or another token is none. */
  private tellVitalChange(token: string, shown: readonly VisibleResource[], tell: boolean): void {
    const vital = shown.find(({ definition }) => definition.defeatedWhenSpent === true && definition.direction !== 'static');
    const last = this.lastVital;
    this.lastVital = vital ? { token, key: vital.definition.key, ...vital.value } : null;
    if (!vital || !tell || last?.token !== token || last.key !== vital.definition.key || last.max !== vital.value.max) return;
    const amount = vital.value.current - last.current;
    this.delta.add(amount, vital.definition.direction === 'drains' ? amount < 0 : amount > 0);
  }

  /**
   * Draws the nameplate about its own middle: a pill round the name at rest, and on the panel nothing
   * but, while the name is written, a field in `accent`.
   */
  private drawNameplate(accent: number | null = null): void {
    const onPanel = this.opensPanel();
    const width = Math.max(this.nameText.getLocalBounds().width * NAMEPLATE_TEXT.textScale + NAMEPLATE_TEXT.padding * 2, 40);
    const height = onPanel ? FIELD_HEIGHT : NAMEPLATE_HEIGHT;
    const nameWidth = this.nameWidth();
    this.nameplateHalfWidth = onPanel ? 0 : width / 2;
    const plate: PartBox = { x: -(onPanel ? nameWidth : width) / 2, y: -height / 2, width: onPanel ? nameWidth : width, height };
    this.nameBadge.clear();
    if (!onPanel) drawRaised(this.nameBadge, plate);
    if (accent !== null) {
      this.nameBadge.roundRect(plate.x, plate.y, plate.width, plate.height, uiCorner(onPanel ? FIELD_CORNER : plate.height / 2))
        .fill({ color: canvasBadgeColors().stroke, alpha: onPanel ? FIELD_WELL : 0 }).stroke({ width: 0.5, color: accent });
    }
  }

  /** Writes the name as it fits where it stands: on the panel, or on the nameplate at the token's edge. */
  private writeName(): void {
    const style = nameplateStyle(canvasBadgeColors().stroke);
    if (this.nameText.style !== style) this.nameText.style = style;
    if (!this.nameEditor.writing) {
      const text = fitText(this.fullName, style, this.opensPanel() ? this.nameWidth() / PANEL_NAME_SCALE : this.restingNameRoom());
      if (!this.opensPanel()) this.nameCrowded = text !== this.fullName && text.length <= LEAST_NAME_LETTERS;
      this.nameText.text = text;
    }
    this.nameText.alpha = NAMEPLATE_TEXT.alpha;
    this.nameText.anchor.set(0.5, 0.5);
    this.drawNameplate();
  }

  /** The room for the resting name, in the pixels of its style. */
  private restingNameRoom(): number {
    if (this.wholeName) return Infinity;
    const resting = this.restingScale();
    const usual = Math.max(RESTING_NAME_WIDTH * resting, this.currentTokenSize);
    const room = this.nameRoom === null ? usual : Math.min(this.nameRoom, Math.max(usual, NAME_ON_SCREEN.width / (this.zoomProvider?.() ?? 1)));
    const growth = this.nameGrowth(resting);
    return (room / resting / growth - 2 * NAMEPLATE_TEXT.padding) / NAMEPLATE_TEXT.textScale;
  }

  /** How much larger than the rest of the UI, drawn at `scale`, a resting name is written to stay readable on screen. */
  private nameGrowth(scale: number): number {
    const zoom = this.zoomProvider?.();
    if (this.nameRoom === null || !zoom) return 1;
    return Math.max(1, NAME_ON_SCREEN.size / (NAMEPLATE_TEXT.fontSize * NAMEPLATE_TEXT.textScale * scale * zoom));
  }

  /** The room the token's neighbours leave its name, in world units (`HudRoom`). */
  public setNameRoom(room: number): void {
    if (this.nameRoom !== null && Math.abs(this.nameRoom - room) < 0.5) return;
    this.nameRoom = room;
    if (!this.fullName || this.nameEditor.writing) return;
    this.writeName();
    this.layoutUIScale();
  }

  /** Where the name and bars of a token with another right below may stand instead (`bandAbove`); null for a token without, or whose height stands there. */
  public bandAboveHead(): Band | null {
    if (!this.container.visible || this.heightText || (!this.fullName && this.resources.keys.length === 0)) return null;
    const scale = this.restingScale();
    const height = aboveHeight(this.resources.keys.length, this.restingNameShows() ? this.nameGrowth(scale) : 0) * scale;
    return bandAbove(this.ringReach(), this.currentToken?.conditions?.length ? tokenUIScale(this.currentTokenSize) : 0, height, 1 / (this.zoomProvider?.() ?? 1));
  }

  /** Where the resting nameplate lies above and below, in world units from the token's middle; null without one. */
  public nameBand(): Band | null {
    if (!this.fullName || !this.container.visible) return null;
    const scale = this.restingScale();
    const height = NAMEPLATE_HEIGHT * this.nameGrowth(scale) * scale;
    const above = this.tuck.targetValue === 1 ? this.raisedBand() : undefined;
    if (above !== undefined) return above && { minY: above.minY, maxY: above.minY + height };
    const minY = this.currentTokenSize / 2 - NAMEPLATE_COVER * scale;
    return { minY, maxY: minY + height };
  }

  private raisedBand(): Band | null {
    return this.roomAbove ? this.bandAboveHead() : null;
  }

  private restingScale(): number {
    return restingTokenUIScale(this.store?.getState().grid?.size ?? 70);
  }

  /** The room for the name on the panel: all of it but its corners. */
  private nameWidth(): number {
    return panelNameWidth(this.isSelectedAlone ? 1 : 0) - (this.standsAway && this.opensPanel() ? PORTRAIT_ROOM : 0);
  }

  /** The panel shows, or is on its way: this token is selected alone or read under the pointer, and has bars to put on it. */
  private opensPanel(): boolean {
    return this.resources.keys.length > 0 && (this.emphasis.targetValue === 1 || this.reading.targetValue === 1);
  }

  /** Where each shown resource sits: bars in units of the bottom-edge anchor, wheels in units of their side's anchor. */
  public getResourceSlots(): readonly ResourceSlot[] {
    const { barTops } = this.isSelectedAlone ? this.layoutAt(1, 1, this.selectedScale()) : this.layout;
    const width = this.isSelectedAlone ? PANEL.barWidth : this.restingBarWidth();
    const height = this.isSelectedAlone ? PANEL.row : barDimensions.token.height;
    return [
      ...(this.resources.view.visible ? this.resources.keys.map((key, i): ResourceSlot => ({ key, kind: 'bar', top: barTops[i] ?? 0, left: -width / 2, width, height })) : []),
      ...(this.besideToken.visible && !this.inGroup() ? this.wheels.layout() : []),
    ];
  }

  /** Whether the token is one of several selected: its HUD keeps its resting size, without wheels, so neighbours' never lie on one another. */
  private inGroup(): boolean {
    return this.isSelected && !this.isSelectedAlone;
  }

  /** The panel of the selected token and where the name lies on it, in UI units below the token's bottom edge; null while it has none. */
  public getPanel(): { box: PartBox; name: PartBox | null } | null {
    if (!this.isSelectedAlone) return null;
    const { panel, nameY } = this.layoutAt(1, 1, this.selectedScale());
    if (!panel) return null;
    return { box: panel, name: this.fullName ? { x: -this.nameWidth() / 2, y: nameY - PANEL.nameRow / 2, width: this.nameWidth(), height: PANEL.nameRow } : null };
  }

  /** `header`: the panel has a row for a name, or for the portrait of the token it stands away from. */
  private layoutAt(panel: number, buttons: number, scale: number, tuck = this.tuck.value, header = this.fullName !== '' || this.standsAway): HudLayout {
    const ring = this.ringReach() - this.currentTokenSize / 2 + RING_ROOM / (this.zoomProvider?.() ?? 1);
    const above = this.roomAbove && crossing(tuck * (1 - panel)).over ? this.raisedBand() : null;
    return hudLayout({
      above: above && (above.maxY - this.currentTokenSize / 2) / scale,
      clearance: Math.max(PANEL.clearance, ring / scale),
      bars: this.resources.keys.length, named: header, restingName: this.restingNameShows() ? this.nameGrowth(scale) : 0,
      panel, buttons, scale, restingScale: this.restingScale(), finger: this.finger(), tuck: this.roomAbove ? 0 : tuck,
    });
  }

  /** The width of a resting bar, in UI units. */
  private restingBarWidth(): number {
    const own = (this.currentTokenSize / this.restingScale()) * RESTING_BAR.share;
    return Math.min(RESTING_BAR.most, Math.max(RESTING_BAR.least, own));
  }

  /** The name and bars that hang below the resting token, in world units from its middle; null for a token without. */
  public restingBox(): Box | null {
    return this.stackBox(this.tuck.targetValue);
  }

  /** `restingBox` as it is with nobody right below. */
  public untuckedBox(): Box | null {
    return this.stackBox(0);
  }

  private stackBox(tuck: number): Box | null {
    if (!this.container.visible || (this.resources.keys.length === 0 && !this.fullName)) return null;
    const scale = this.restingScale();
    const above = tuck === 1 ? this.raisedBand() : null;
    const { bottom } = this.layoutAt(0, 0, scale, tuck);
    if (bottom <= 0 && !above) return null;
    const half = (Math.max(this.resources.keys.length > 0 ? this.restingBarWidth() : 0, 2 * this.nameplateHalfWidth * this.nameGrowth(scale)) / 2) * scale;
    const edge = this.currentTokenSize / 2;
    return { minX: -half, maxX: half, ...(above ?? { minY: edge, maxY: edge + bottom * scale }) };
  }

  /** Another token stands right below this one, or no longer does. */
  public setTucked(tucked: boolean): void {
    this.ease(this.tuck, tucked ? 1 : 0);
  }

  /** While another stands right below, there is room for this one's name and bars over its head. */
  public setRoomAbove(free: boolean): void {
    if (this.roomAbove === free) return;
    this.roomAbove = free;
    this.layoutUIScale();
  }

  /** What hangs below this token gives way to another's panel over it, or comes back. */
  public setAside(aside: boolean): void {
    this.ease(this.presence, aside ? 0 : 1);
  }

  private ease(transition: ValueTransition, target: number): void {
    if (transition.targetValue === target) return;
    if (prefersReducedMotion(this.doc.body)) transition.jumpTo(target);
    else transition.animateTo(target);
  }

  /** The bars of a token that is selected or read came or went: its panel opens, closes or finds another place with them. */
  private followBars(): void {
    const open = this.opensPanel();
    // Without bars no panel opens, and what is left hangs from the token again, also where the panel had closed before
    if (this.resources.keys.length === 0) {
      this.standsAway = false;
      this.shiftTo({ x: 0, y: 0 });
    }
    if (open === this.panelOpen && (!open || this.gaugesHeld() === this.housed)) return;
    this.housePanel();
    if (this.hasContent && this.fullName && !this.nameEditor.writing) this.writeName();
  }

  /** What makes the panel's size: how many bars, and whether wheels stand beside them. */
  private gaugesHeld(): string {
    return `${this.resources.keys.length} ${this.wheels.layout().length > 0}`;
  }

  /** Opens the panel where it has room, once as it opens; told that it closed, whoever gave way comes back. */
  private housePanel(): void {
    const open = this.opensPanel();
    if (!open) {
      if (this.panelOpen) this.onPanelClosed?.();
      this.panelOpen = false;
      return;
    }
    this.housed = this.gaugesHeld();
    const room = this.panelRoom();
    const to = this.placePanel?.(room) ?? { x: 0, y: 0 };
    if (!this.panelOpen) this.shift = { from: to, to };
    else this.shiftTo(to);
    this.panelOpen = true;
    const { radius, clearance, halfWidth, height } = room;
    const top = radius + clearance + to.y;
    this.standsAway = panelStandsAway({ minX: to.x - halfWidth, maxX: to.x + halfWidth, minY: top, maxY: top + height }, radius + AWAY_FROM / (this.zoomProvider?.() ?? 1));
  }

  private shiftTo(to: Point): void {
    if (to.x === this.shift.to.x && to.y === this.shift.to.y) return;
    // Nobody sees a closed panel move
    this.shift = { from: this.emphasis.value === 0 && this.reading.value === 0 ? to : this.shiftNow(), to };
    this.shiftMove.jumpTo(0);
    this.ease(this.shiftMove, 1);
  }

  /** Measured as the selected token's, for a hovered one too: a click on it then moves nothing. */
  private panelRoom(): PanelRoom {
    const scale = this.selectedScale();
    const zoom = this.zoomProvider?.() ?? 1;
    const { panel } = this.layoutAt(1, 1, scale, 0, this.fullName !== '');
    const ringRadius = this.ringRadius();
    const handle = tokenHandlePlace(this.currentTokenSize, ringRadius, zoom);
    const radius = this.currentTokenSize / 2;
    const reach = handle.radius + (RESIZE_HANDLE_SIZE / 2) * handle.scale - radius;
    const badges = (this.currentToken?.conditions?.length ?? 0) > 0 ? ringRadius + CONDITION_BADGE_REACH * tokenUIScale(this.currentTokenSize) - radius : 0;
    const clear = HANDLE_GAP / zoom;
    return {
      radius, clearance: (panel?.y ?? 0) * scale, reachUp: Math.max(reach, badges) + clear + (this.heightText ? HeightChip.room / zoom : 0), reachSide: reach + clear,
      halfWidth: ((panel?.width ?? 0) / 2 + (this.wheels.layout().length > 0 ? WHEEL_COLUMN * this.wheelGrowth(panel) : 0)) * scale, height: (panel?.height ?? 0) * scale, header: this.fullName ? 0 : (PANEL.nameRow + PANEL.nameGap) * scale,
      wings: this.wheels.layout().length > 0 && !this.finger() ? STEPPER_WINGS * scale : 0,
    };
  }

  /** How much larger than on a mouse's panel the wheels stand beside `panel`. */
  private wheelGrowth(panel: PartBox | null): number {
    return panel ? Math.max(1, panel.height / WHEELS_HEIGHT) : 1;
  }

  private shiftNow(): Point {
    const { from, to } = this.shift;
    const share = this.shiftMove.value;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  }

  /** Where the bars and the wheels of each side hang from, in world units from the token's middle: its controls hang from there too. */
  public getAnchors(): HudAnchors {
    const at = ({ position: { x, y } }: Container): Point => ({ x, y });
    return { below: at(this.belowToken), right: at(this.besideToken), left: at(this.leftOfToken), wheelScale: this.besideToken.scale.x, open: this.emphasis.value };
  }

  /** This token as something another's panel should not cover. */
  public asNeighbour(x: number, y: number): PanelNeighbour {
    const below = this.restingBox();
    return { x, y, radius: this.currentTokenSize / 2, below: below && { minX: x + below.minX, maxX: x + below.maxX, minY: y + below.minY, maxY: y + below.maxY } };
  }

  /**
   * How far this token's bars reach below it while it is selected, in world units, its panel
   * included; the frame around a selection of two or more encloses them. The wheels stand outside
   * the frame. Taken at the size the UI is growing to, so the frame drawn when the selection changes fits.
   */
  public getBarsReach(): number {
    if (!this.resources.view.visible || this.resources.keys.length === 0) return 0;
    const [share, scale] = this.settledSize();
    // A panel that opened elsewhere than under the token is no part of what hangs below it
    if (share === 1 && (this.shift.to.x !== 0 || this.shift.to.y !== 0)) return 0;
    return Math.max(0, this.layoutAt(share, share, scale).bottom * scale);
  }

  /** How far its name and bars reach up over it at rest, where another token stands right below, in world units. */
  public barsRise(): number {
    const above = this.tuck.targetValue === 1 ? this.raisedBand() : null;
    return above ? -above.minY - this.currentTokenSize / 2 : 0;
  }

  /** How far this token's bars reach to either side of its centre while it is selected, in world units; 0 without bars. */
  public getBarsHalfWidth(): number {
    if (!this.resources.view.visible || this.resources.keys.length === 0) return 0;
    const [share, scale] = this.settledSize();
    return (share === 1 ? panelHalfWidth(this.finger(), 1) : this.restingBarWidth() / 2) * scale;
  }

  /** The panel's share and the scale the selected token's UI settles at: its panel's alone, at rest in a group. */
  private settledSize(): [share: number, scale: number] {
    return this.inGroup() ? [0, this.restingScale()] : [1, this.selectedScale()];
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
      const area = new ResourceBarHitArea(color ? colorNumber(color) : 0xffffff, canvasBadgeTheme().accent);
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

  /** Says `text` under this token's bars (what a press on them changes), or nothing. */
  public sayUnderBars(said: { text: string; color: string } | null): void {
    if (said === null) {
      this.hint?.write('');
      return;
    }
    if (!this.hint) {
      this.hint = new HintChip();
      this.hint.view.zIndex = RESOURCE_MARK_Z_INDEX;
      this.belowToken.addChild(this.hint.view);
    }
    this.hint.write(said.text, colorNumber(said.color));
    // Clear of the frame round the selection, too
    this.hint.place(0, this.layout.bottom, 1 / ((this.zoomProvider?.() ?? 1) * this.belowToken.scale.x), GROUP_HINT_GAP);
  }

  /** The middle of the bars' lower end on the screen, past the frame round a selection. */
  public stackFoot(): Point {
    const { x, y } = this.belowToken.toGlobal({ x: 0, y: this.layout.bottom });
    return { x, y: y + SELECTION_FRAME + 2 };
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
  public refreshScale(settled = false): void {
    if (settled && this.panelOpen) this.housePanel();
    if (this.currentTokenSize <= 0) return;
    const { ringRadius, cardScale } = this.conditionsLayout();
    this.conditionUI.setScreenScale(ringRadius, cardScale);
    // A name that keeps a size on screen has another room, and may come or go, once the view rests
    if (settled && this.nameRoom !== null && this.fullName && !this.nameEditor.writing) this.writeName();
    this.showReadableName();
    this.zoomMissed = !this.followsZoom();
    if (this.zoomMissed) {
      this.followRestingName(settled);
      return;
    }
    this.layoutUIScale();
  }

  /** Keeps a resting name readable as the map zooms out: only what hangs below the token has another place, which others hear of once the view rests. */
  private followRestingName(settled: boolean): void {
    const scale = this.restingScale();
    const growth = this.nameGrowth(scale);
    if (growth === this.nameBadge.scale.x && !settled) return;
    if (growth !== 1 || this.nameBadge.scale.x !== 1) this.placeBelow(0, 0, scale);
    if (settled) this.onExtentChange?.();
  }

  /** Whether something this UI shows follows the zoom: a selected token's size, the height chip, the conditions card. */
  private followsZoom(): boolean {
    return this.emphasis.value > 0 || this.emphasis.targetValue > 0 || this.reading.value > 0 || this.heightChip.view.visible || this.conditionUI.cardShown;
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

  /** How far the token's ring reaches from its middle, in world units. */
  private ringReach(): number {
    const { grid, tokenSettings } = this.store?.getState() ?? {};
    return this.ringRadius() + (computeTokenStrokeWidth(grid?.size ?? 70) * (tokenSettings?.tokenRingSize ?? 1)) / 2;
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
    this.heightChip.view.visible = this.heightText !== '' && this.gestures === 0 && !this.isHeld;
    this.shownChanged();
  }

  /**
   * Eases the UI to a selected token's size on screen, to the card a token under the resting pointer
   * is read on, or back to rest while it is neither, is held, or is one of several selected.
   */
  private updateEmphasis(): void {
    const selected = this.isSelectedAlone && !this.isHeld ? 1 : 0;
    const read = this.isPlainHover && !this.isSelected && !this.isHeld && !this.playersView ? 1 : 0;
    if (this.dwell !== null) window.clearTimeout(this.dwell);
    this.dwell = null;
    if (read === 1 && this.reading.targetValue === 0) {
      this.dwell = window.setTimeout(() => {
        this.dwell = null;
        this.moveTo(this.reading, 1);
      }, HOVER_DWELL_MS);
    } else if (read === 0) this.moveTo(this.reading, 0);
    this.moveTo(this.emphasis, selected);
  }

  private moveTo(transition: ValueTransition, target: number): void {
    if (target === transition.targetValue) return;
    if (prefersReducedMotion(this.doc.body)) transition.jumpTo(target);
    else transition.animateTo(target);
    this.housePanel();
    // The name has another room there
    if (this.fullName && !this.nameEditor.writing) this.writeName();
    this.updateRevealed();
    this.shownChanged();
  }

  /** The scale of a selected token's UI: its constant size on screen, never below the resting size. */
  private selectedScale(): number {
    const resting = this.restingScale();
    const zoom = this.zoomProvider?.();
    return zoom ? selectedHudScale(resting, this.currentTokenSize, zoom) : resting;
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
    const zoom = this.zoomProvider?.() ?? 1;
    const selected = this.emphasis.value;
    const read = resting + (readingTokenUIScale(resting, zoom) - resting) * this.reading.value;
    const scale = read + (this.selectedScale() - read) * selected;
    const open = Math.max(selected, this.reading.value);
    this.placeBelow(open, selected, scale);
    const shift = this.shiftNow();
    this.belowToken.position.set(shift.x * open, this.currentTokenSize / 2 + shift.y * open);
    this.belowToken.alpha = Math.max(this.presence.value, open);
    this.belowToken.scale.set(scale);
    // Beside a finger's taller panel the wheels are larger too, their edges still level with its own
    const grown = 1 + (this.wheelGrowth(this.layout.panel) - 1) * selected;
    const wheelScale = scale * grown;
    this.wheels.setNumberShare(Math.min(1, LARGE_WHEEL_NUMBER / grown));
    this.besideToken.scale.set(wheelScale);
    this.leftOfToken.scale.set(wheelScale);
    const anchor = wheelAnchor({
      spriteSize: this.currentTokenSize,
      gridSize,
      ringScale,
      uiScale: scale,
      barsBottom: this.resources.keys.length > 0 ? this.layout.bottom : 0,
      nameplateHalfWidth: this.nameplateHalfWidth * this.nameGrowth(scale),
      panel: this.layout.panel && { top: this.layout.panel.y, bottom: this.layout.bottom, halfWidth: this.layout.panel.width / 2, share: Math.max(selected, this.reading.value) },
    });
    this.besideToken.position.set(anchor.x + shift.x * open, anchor.y + shift.y * open);
    this.leftOfToken.position.set(-anchor.x + shift.x * open, anchor.y + shift.y * open);
    // The chip keeps one size on screen, like the condition card. At rest it stands over the ring's
    // outer edge, above its badges where the token has conditions (they fan out up to the top), and
    // rises over the rotate button while the token is selected; both grow with the token
    const tokenScale = tokenUIScale(this.currentTokenSize);
    const restingReach = (this.currentToken?.conditions?.length ?? 0) > 0
      ? CONDITION_BADGE_REACH * tokenScale
      : (computeTokenStrokeWidth(gridSize) * ringScale) / 2;
    const ringRadius = this.ringRadius();
    const handle = tokenHandlePlace(this.currentTokenSize, ringRadius, zoom);
    const handleReach = handle.radius - ringRadius + (RESIZE_HANDLE_SIZE / 2) * handle.scale;
    const reach = restingReach + this.emphasis.value * Math.max(0, handleReach - restingReach);
    this.heightChip.place(ringRadius, 1 / zoom, reach);
    // What rises from the token starts over all of it, a panel above it included
    const above = open > 0 && this.layout.panel && Math.abs(shift.x) < (this.layout.panel.width / 2) * scale ? -(this.currentTokenSize / 2 + shift.y + this.layout.panel.y * scale) : 0;
    this.crown = Math.max(above, this.barsRise() * (1 - open) + this.currentTokenSize / 2, ringRadius + reach + (this.heightText ? HeightChip.room / zoom : 0));
    // Asked of the selection, not of the growing scale: the text is rasterised once, not at every step
    const constantSize = (this.emphasis.targetValue === 1 || this.reading.targetValue === 1) && this.selectedScale() > resting;
    this.setTextResolution(constantSize ? selectedTextResolution(this.doc.defaultView?.devicePixelRatio || 1) : tokenTextResolution(resting));
    this.onScaleChange?.(scale);
    this.onExtentChange?.();
  }

  /** Puts the token's portrait before the name of a panel that stands away from it, the two centred together. */
  private showPortrait({ panel, nameY }: HudLayout, open: number): void {
    const art = panel && open > 0 && this.standsAway ? this.artProvider() : null;
    this.nameText.position.x = art && this.fullName ? (PORTRAIT_ROOM / 2) * open : 0;
    if (!art || !panel) {
      this.portrait.hide();
      return;
    }
    const half = (this.nameText.getLocalBounds().width * this.nameText.scale.x) / 2;
    this.portrait.show(art, nameY, this.fullName ? this.nameText.position.x - half : null, this.portraitRim());
    this.portrait.view.alpha = open;
  }

  /** Puts the panel, the name and the bars where the HUD has them, `panel` and `buttons` of the way there. */
  private placeBelow(panel: number, buttons: number, scale: number): void {
    const layout = this.layout = this.layoutAt(panel, buttons, scale);
    this.panel.show(layout.panel, panel);
    const large = this.finger() ? buttons : 0;
    const away = this.tuck.value * (1 - (layout.panel ? panel : 0));
    const { over, alpha } = this.roomAbove ? crossing(away) : { over: false, alpha: 1 };
    this.resources.view.alpha = alpha;
    this.resources.place(layout.barTops, over ? 0 : panel, this.restingBarWidth(), over ? 1 : this.roomAbove ? 0 : this.tuck.value, large);
    const onPanel = layout.panel ? panel : 0;
    const panelName = PANEL_NAME_SCALE * (1 + (LARGE_NAME - 1) * large);
    const growth = this.nameGrowth(scale);
    const textScale = NAMEPLATE_TEXT.textScale * growth + (panelName - NAMEPLATE_TEXT.textScale * growth) * onPanel;
    this.nameBadge.scale.set(growth + (1 - growth) * onPanel);
    // A name being written shows whole, as small as its field needs
    const room = this.nameEditor.writing && onPanel > 0 ? Math.min(1, this.nameWidth() / (this.nameText.getLocalBounds().width * textScale + 4)) : 1;
    this.nameText.scale.set(textScale * room);
    this.showPortrait(layout, onPanel);
    for (const part of [this.nameBadge, this.nameText]) part.position.y = layout.nameY;
    this.nameBadge.alpha = this.roomAbove ? alpha : 1 - away;
    this.nameText.alpha = NAMEPLATE_TEXT.alpha * this.nameBadge.alpha;
    this.showReadableName();
  }

  /** Whether the resting name is there to be read: large enough, and with room for more than a letter or two. */
  private restingNameShows(): boolean {
    if (!this.fullName) return false;
    const zoom = this.zoomProvider?.();
    if (zoom === undefined) return true;
    if (this.nameRoom !== null) return !this.nameCrowded && this.currentTokenSize * zoom >= NAME_ON_SCREEN.token;
    return NAMEPLATE_TEXT.fontSize * NAMEPLATE_TEXT.textScale * this.restingScale() * zoom >= LEAST_NAME_ON_SCREEN;
  }

  /** A resting name that cannot be read is only in the way: it waits for the pointer. */
  private showReadableName(): void {
    const readable = this.nameEditor.writing || this.opensPanel() || this.emphasis.targetValue === 1 || this.reading.targetValue === 1 || this.restingNameShows();
    if (this.nameText.renderable === readable) return;
    this.nameText.renderable = readable;
    this.nameBadge.renderable = readable;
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
    this.isPlainHover = hovered && !modifierKeyDown;
    this.updateEmphasis();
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

  /** `alone`: the token is all that is selected, and gets its panel and controls. */
  public setSelectionState(selected: boolean, alone = selected): void {
    if (this.isSelected === selected && this.isSelectedAlone === alone) return;
    this.isSelected = selected;
    this.isSelectedAlone = alone;
    this.restack();
    this.updateEmphasis();
    this.updateConditionCard();
    this.updateRevealed();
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

  /** Shows or hides the wheels of both sides, e.g. during a resize. */
  private setWheelsVisible(visible: boolean): void {
    this.besideToken.visible = visible;
    this.leftOfToken.visible = visible;
  }

  /** Wheels and the height chip show on the panel's token; in the players' view at rest always. */
  private setRevealAlpha(alpha: number): void {
    this.revealAlpha = alpha;
    const wheelAlpha = this.wheelsAtRest ? 1 : alpha;
    this.wheels.setAlpha(wheelAlpha);
    this.heightChip.view.alpha = Math.max(wheelAlpha, this.isSelected ? 1 : 0);
  }

  /** Fades what a token shows only while its panel is open. */
  private updateRevealed(): void {
    const target = this.emphasis.targetValue === 1 || this.reading.targetValue === 1 ? 1 : 0;
    if (target === this.reveal.targetValue) return;
    if (prefersReducedMotion(this.doc.body)) this.reveal.jumpTo(target);
    else this.reveal.animateTo(target);
  }
  
  destroy(): void {
    // End any active editing
    this.nameEditor.destroy();
    this.portrait.destroy();
    this.emphasis.cancel();
    for (const motion of [this.reading, this.reveal, this.shiftMove, this.tuck, this.presence]) motion.cancel();
    this.hint?.destroy();
    if (this.dwell !== null) window.clearTimeout(this.dwell);
    this.resources.destroy();
    this.wheels.destroy();
    this.delta.destroy();
    
    // Clean up theme observers
    this.stopThemeWatch?.();
    this.stopThemeWatch = null;
    // Clean up window listeners
    window.removeEventListener(TOKEN_RESIZE_STARTED, this.onGestureStarted);
    window.removeEventListener(TOKEN_RESIZE_ENDED, this.onGestureEnded);
    window.removeEventListener(TOKEN_TURN_STARTED, this.onGestureStarted);
    window.removeEventListener(TOKEN_TURN_ENDED, this.onGestureEnded);
    
    this.conditionUI.destroy();

    // Clear references
    this.currentToken = null;
    this.currentTokenSize = 0;

    // Destroy container and children
    destroyTree(this.container);
  }
  
  /** Lets the GM write the token's name where it stands, while its nameplate shows. */
  public startNameEdit(): void {
    if (this.nameEditor.writing || !this.currentToken || !this.store) return;
    if (!isNameplateVisible(this.currentToken, this.store.getState().tokenSettings?.showNameplates ?? false)) return;
    const name = this.currentToken.name || '';
    // Whole, where it was cut to its room
    this.nameText.text = name || t('token.clickToName');
    this.nameText.visible = true;
    this.nameEditor.start(name);
  }

  private nameWritten(name: string | null): void {
    if (!this.currentToken) return;
    if (name !== null) {
      this.store?.getState().updateToken(this.currentToken.id, { name: name === '' ? undefined : name });
      this.currentToken = { ...this.currentToken, name };
    }
    this.lastUpdateData = '';
    if (this.currentTokenSize > 0) this.update(this.currentToken, this.currentTokenSize);
  }
}
