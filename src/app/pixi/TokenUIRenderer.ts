import { ResourceBarHitArea } from './ResourceBarHitArea';
import { colorNumber } from './token-renderer/resources/gaugeLook';
import type { AtlasSettings } from '../services/SettingsService';
import { Container, Graphics, Text, type Ticker } from 'pixi.js';
import type { Character, BaseToken } from '../types';
import type { ViewAtlasState } from '../storeFactory';
import type { StoreApi } from 'zustand';
import { barDimensions } from '../styles/designTokens';
import { TokenConditionsUI, type TokenConditionsLayout } from './token-renderer/TokenConditionsUI';
import { HeightChip } from './token-renderer/HeightChip';
import { heightChipText, tokenHeight } from '../measure/tokenHeight';
import type { MeasurementSettings } from '../grid/measurementFormat';
import { isNameplateVisible, nameplateShownToPlayers } from './token-renderer/nameplateVisibility';
import { tokenDisplayName } from './token-renderer/tokenDisplayName';
import { nameplateStyle } from './token-renderer/nameplateStyle';
import type { ConditionDefinition } from '../types/collectionSettingsTypes';
import type { TokenGestureEventDetail } from '../types/atlasWindowEvents';
import { ResourceStack, type ResourceSlot } from './token-renderer/resources/ResourceStack';
import { THIN_BAR_SLACK, ThinBars, thinBarSlots } from './token-renderer/resources/ThinBars';
import { ResourceWheels } from './token-renderer/resources/ResourceWheels';
import { wheelAnchor } from './token-renderer/resources/wheelAnchor';
import type { ResourceDefsProvider, ResourceViewer, VisibleResource } from '../resources/resourceTypes';
import { shapeOf, visibleResources } from '../resources/visibleResources';
import { destroyTree } from './utils/destroyTree';
import { canvasBadgeColors, canvasBadgeTheme, watchCanvasTheme } from './utils/canvasBadgeColors';
import { computeTokenStrokeWidth, NAMEPLATE_HEIGHT, NAMEPLATE_TEXT, RESIZE_HANDLE_SIZE, restingTokenUIScale, selectedTextResolution, selectedTokenUIScale, TOKEN_TEXT_RESOLUTION, tokenHandlePlace, tokenTextResolution, tokenUIScale } from './token-renderer/tokenSizing';
import { getTokenRingCenterRadius } from './token-renderer/tokenRingMetrics';
import { ValueTransition } from './utils/ValueTransition';
import { MOTION_NORMAL_MS, prefersReducedMotion } from '../utils/motion';
import { squareCorners, uiCorner } from './utils/squareCorners';
import { drawRaised, type PartBox } from './utils/uiParts';
import { fitText } from './token-renderer/hud/fitText';
import { NameEditor } from './token-renderer/hud/NameEditor';
import { drawNameField } from './token-renderer/hud/nameField';
import { HudPanel } from './token-renderer/hud/HudPanel';
import type { HudAnchors, HudInRoom, SelectedPanel } from './token-renderer/hud/hudParts';
import { ValueDelta } from './token-renderer/hud/ValueDelta';
import { hudLayout, type HudLayout } from './token-renderer/hud/hudLayout';
import { LARGE_WHEEL_NUMBER, PANEL, panelHalfWidth } from './token-renderer/hud/panelSize';
import { WHEELS_HEIGHT } from './token-renderer/resources/wheelGeometry';
import { HintChip } from './token-renderer/hud/HintChip';
import type { PanelReach } from './token-renderer/hud/panelSide';
import type { Box } from '../vision/polygonBounds';
import type { Point } from '../types/visionTypes';
import { TOKEN_RESIZE_ENDED, TOKEN_RESIZE_STARTED, TOKEN_TURN_ENDED, TOKEN_TURN_STARTED } from './tokenTurnEvents';

/** How long the pointer rests on a token before its panel opens: sweeping over the map opens none. */
const HOVER_DWELL_MS = 120;
/** What is left free of a token's cells beside its nameplate, in UI units: names of tokens side by side never meet. */
const NAME_MARGIN = 2;
/** And how wide the plate of a token that is read without a panel may be at least, in the same units: a longer name is written smaller to show whole. */
const READ_NAME_WIDTH = 112;
/** A resting name that misses its room by no more than this is written that much smaller: three dots would take as much as the letters they stand for. */
const NEARLY_FITS = 1.14;
/** One that is read is written up to this much smaller to show whole; one that does not even then is cut, in letters that much smaller only: tiny ones are not worth it for a name that ends in dots. */
const READ_SQUEEZE = { whole: 2.4, cut: 1.4 } as const;
/** A resting bar stays inside a medium token's cell, and grows with a larger one as this share of it, up to a limit, in UI units. */
const RESTING_BAR = { share: 0.78, least: 57, most: 112 } as const;
/**
 * The size on screen, in pixels, under which a name cannot be read: a resting one, which keeps one size on
 * the map, waits for the pointer then, and on an open panel it is never written smaller than this.
 */
const NAME_ON_SCREEN = { resting: 5, panel: 8 } as const;
/** From a token's handles and badges to a panel above or beside it, in screen pixels. */
const HANDLE_GAP = 12;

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
const SELECTED_RAISE = 2_000_000;
/** One that is hovered lies between them: what is read of it lies over its neighbours' names. */
const READ_RAISE = 1_000_000;
/** The thin bars of a token with another right below lie over that one's conditions, which reach up to them: of such tokens the upper one's UI is above. */
const CROWDED_RAISE = 500_000;

export class TokenUIRenderer implements HudInRoom {
  private container: Container;
  /** `update` found a bar, nameplate or condition to show. */
  private hasContent = true;
  private hiddenWithToken = false;
  /** The light on a resource of a selection (`markResource`), made when first shown. */
  private resourceMark: { key: string; area: ResourceBarHitArea } | null = null;
  /** Bars and nameplate, anchored at the token's bottom edge and scaled with the token. */
  private belowToken: Container;
  /**
   * The panel, from the UI at rest (0) to the size, place and gauges it has on screen (1), alike for a
   * token that is hovered and one that is selected alone: a click on a hovered token leaves it as it is.
   */
  private readonly opening = new ValueTransition(0, MOTION_NORMAL_MS, () => this.layoutUIScale());
  /** What the selected token's panel has besides, its - and + (0 to 1). */
  private readonly controls = new ValueTransition(0, MOTION_NORMAL_MS, () => this.layoutUIScale());
  /** Players point at a token to read its name whole and what it suffers from: no panel opens, which would tell its numbers. 0 to 1. */
  private readonly pointed = new ValueTransition(0, MOTION_NORMAL_MS, () => this.layoutUIScale());
  private dwell: number | null = null;
  /** The panel under the name and bars of a hovered or selected token. */
  private readonly panel = new HudPanel();
  /** Where the parts below the token stand now. */
  private layout: HudLayout = { nameY: 0, barTops: [], panel: null, field: null, bottom: 0 };
  /**
   * Asked as the panel opens, with how far it reaches from its token's middle: whether it stands over the
   * token instead of under it (`panelSide`). Without it a panel always hangs under its token.
   */
  public standsOver: ((reach: PanelReach) => boolean) | null = null;
  /** It does, until it closes: a panel changes its side neither with the zoom nor with what moves around it. */
  private over = false;
  private panelOpen = false;
  /** Another token stands right below: at rest the bars stand thin in this one's own cell, without the name. 0 to 1. */
  private readonly crowded = new ValueTransition(0, MOTION_NORMAL_MS, () => this.layoutUIScale());
  /** Another token lies on top of this one, and names the two: 0 to 1. */
  private readonly under = new ValueTransition(0, MOTION_NORMAL_MS, () => this.layoutUIScale());
  /** Where on the map it stood when that was last told. */
  private crowdedAt = 0;
  /** The bars there. */
  private readonly thinBars: ThinBars;
  /** Says what a press on a bar of several selected tokens changes. */
  private hint: HintChip | null = null;
  /** What the hit points last lost or won, over the art. */
  private readonly delta: ValueDelta;
  /** How far up over the token's middle its handle, badges and height reach, in world units. */
  private crown = 0;
  /** The hit points as last shown, by which a change is told; the token they are of besides. */
  private lastVital: { token: string; key: string; slot: number; current: number; max: number } | null = null;
  /** The name as the token has it; what is written may be cut to its room. */
  private fullName = '';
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
  /** What players may read of it, where it was last drawn for them; undefined for the GM. */
  private playerSettings: Pick<AtlasSettings['localPlayerView'], 'showTokenNameplates'> | undefined;
  /** It was last drawn as players may read it. */
  private forPlayers = false;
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
  /** The pointer is down on this token: a press leaves its UI as it is, a drag puts it at rest. */
  private isHeld = false;
  private isDragged = false;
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
  /** The field on the panel while the name is written there. */
  private readonly nameField = new Graphics({ zIndex: 1, visible: false });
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
  public measurementProvider: (() => MeasurementSettings | null) | null = null;
  /** The resources of the map's collection, in the order they show. */
  public resourceDefsProvider: ResourceDefsProvider = () => [];
  /** Whether the panel is a finger's: its rows as tall as one needs. The view says so (by the device, or by what chose the token). */
  public finger: () => boolean = () => false;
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
  /**
   * A token that is hovered and not selected is read above all the map's other UI, the selected token's buttons
   * included (`true`), until its panel has gone again or it is selected itself (`false`).
   */
  public onRead: ((above: boolean) => void) | null = null;
  private readAbove = false;
  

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
    
    this.resources = new ResourceStack(ticker);
    this.thinBars = new ThinBars(ticker);
    this.container.addChildAt(this.thinBars.view, this.container.getChildIndex(this.heightChip.view));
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
    this.belowToken.addChild(this.nameBadge, this.nameField); // z: 1 - name badge
    this.belowToken.addChild(this.nameText); // z: 2 - name text
    this.nameEditor = new NameEditor({
      doc, text: this.nameText, parent: this.belowToken, room: () => this.nameTextRoom(), done: (name) => this.nameWritten(name),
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
    this.thinBars.view.visible = false;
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
    // What stepped aside shows again
    this.redraw();
  };

  /** The UI takes the light or dark theme's colours (`canvasBadgeColors`): a switch redraws it. */
  private setupThemeObserver(): void {
    this.stopThemeWatch?.();
    this.stopThemeWatch = watchCanvasTheme(this.doc.body, () => this.redraw());
  }
  
  
  /**
   * Redraws the UI for `token`, whose sprite is `spriteWidth` world pixels wide. With
   * `playerSettings` it is the players' copy of the UI, drawn for the player window. Says whether anything of it was another than before.
   */
  public update(token: BaseToken & Partial<Character>, spriteWidth: number, playerSettings?: Pick<AtlasSettings['localPlayerView'], 'showTokenNameplates'>): boolean {
    const tokenSettings = this.store?.getState().tokenSettings;
    this.playerSettings = playerSettings;
    const forPlayers = this.forPlayers = playerSettings !== undefined || this.playersView;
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
    const measurement = tokenHeight(token) === 0 ? null : this.measurementProvider?.();
    const heightText = measurement ? heightChipText(token, measurement) : '';
    // The ring's size setting moves the resize buttons, and with them the wheels
    const ringScale = tokenSettings?.tokenRingSize ?? 1;
    const updateKey = `${resourcesKey}_${forPlayers}_${spriteWidth}_${ringScale}_${token.name || ''}_${showNameplate}_${token.statblockName || ''}_${conditionsKey}_${heightText}_${squareCorners()}`;

    // Skip update if nothing has changed
    if (this.lastUpdateData === updateKey) return false;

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
    this.thinBars.update(bars, this.canAnimateValues());
    this.wheels.update(wheels, this.canAnimateValues());
    this.wheelsAtRest = forPlayers;
    // What changed while the token was out of the picture is no blow that falls now
    this.tellVitalChange(token.id, shown, this.container.renderable && this.canAnimateValues());
    this.setRevealAlpha(this.revealAlpha);

    this.hasContent = hasResources || showNameplate || hasConditions || heightText !== '';
    this.container.visible = this.hasContent && !this.hiddenWithToken;
    if (!this.hasContent) {
      this.followBars();
      this.layoutUIScale();
      return true;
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
    return true;
  }
  
  /** Draws the token again, for whom it was last drawn. */
  private redraw(): void {
    this.lastUpdateData = '';
    if (this.currentToken && this.currentTokenSize > 0) this.update(this.currentToken, this.currentTokenSize, this.playerSettings);
  }

  /** Lets a change of the hit points this viewer sees rise off the token; a new maximum, another token or another resource (by its socket too: a key may stand for a place in a list) is none. */
  private tellVitalChange(token: string, shown: readonly VisibleResource[], tell: boolean): void {
    const vital = shown.find(({ definition }) => definition.defeatedWhenSpent === true && definition.direction !== 'static');
    const last = this.lastVital;
    this.lastVital = vital ? { token, key: vital.definition.key, slot: vital.slot, ...vital.value } : null;
    if (!vital || !tell || last?.token !== token || last.key !== vital.definition.key || last.slot !== vital.slot || last.max !== vital.value.max) return;
    const amount = vital.value.current - last.current;
    this.delta.add(amount, vital.definition.direction === 'drains' ? amount < 0 : amount > 0);
  }

  /**
   * Draws the nameplate about its own middle: a pill round the name, whose face is the panel's once that is
   * open, and edged in `accent` while the name is written on it.
   */
  private drawNameplate(accent: number | null = null): void {
    const width = Math.max(this.nameText.getLocalBounds().width * NAMEPLATE_TEXT.textScale * this.nameFit() + NAMEPLATE_TEXT.padding * 2, 40);
    this.nameplateHalfWidth = width / 2;
    this.nameBadge.clear();
    drawRaised(this.nameBadge, { x: -width / 2, y: -NAMEPLATE_HEIGHT / 2, width, height: NAMEPLATE_HEIGHT });
    if (accent !== null) this.nameBadge.roundRect(-width / 2, -NAMEPLATE_HEIGHT / 2, width, NAMEPLATE_HEIGHT, uiCorner(NAMEPLATE_HEIGHT / 2)).stroke({ width: 1, color: accent });
  }

  /** Writes the name: at rest cut to the token's cells, and whole on one that is read, but for what could not be read any more. */
  private writeName(): void {
    const style = nameplateStyle(canvasBadgeColors().stroke);
    if (this.nameText.style !== style) this.nameText.style = style;
    if (!this.nameEditor.writing) {
      const room = this.nameTextRoom();
      const readable = Math.max(1, ((this.nameOnScreen() ?? NAME_ON_SCREEN.panel) * this.nameGrowth(1)) / NAME_ON_SCREEN.panel);
      const [whole, cut] = this.isRead() ? [Math.min(readable, READ_SQUEEZE.whole), Math.min(readable, READ_SQUEEZE.cut)] : [NEARLY_FITS, 1];
      const squeezed = fitText(this.fullName, style, room * whole);
      this.nameText.text = squeezed === this.fullName ? squeezed : fitText(this.fullName, style, room * cut);
    }
    this.nameText.alpha = NAMEPLATE_TEXT.alpha;
    this.nameText.anchor.set(0.5, 0.5);
    this.drawNameplate();
  }

  private writeNameAnew(): void {
    if (this.fullName && !this.nameEditor.writing) this.writeName();
    this.layoutUIScale();
  }

  /** The widest resting nameplate, in UI units: as wide as the token's own cells, so that it is the same whoever stands beside it. */
  private cellRoom(): number {
    const cell = this.store?.getState().grid?.size ?? 70;
    return Math.max(cell, this.currentTokenSize + 2 * computeTokenStrokeWidth(cell)) / this.restingScale() - NAME_MARGIN;
  }

  /** The room for the letters, in the pixels of their style: more on a token that is read, up to the width of a selected token's panel. */
  private nameTextRoom(): number {
    let plate = this.cellRoom();
    if (this.isRead()) plate = Math.max(this.opensPanel() ? plate : READ_NAME_WIDTH, 2 * (panelHalfWidth(false, 1) - PANEL.sidePadding) / this.nameSize(this.selectedScale(), 1));
    return (plate - 2 * NAMEPLATE_TEXT.padding) / NAMEPLATE_TEXT.textScale;
  }

  /** The token is hovered or selected alone, or about to be: its name shows whole. */
  private isRead(): boolean {
    return this.opening.targetValue === 1 || this.pointed.targetValue === 1;
  }

  /** How far the name of a token whose panel is there to `panel` is on its way to being read, 0 to 1. */
  private readShare(panel: number): number {
    return Math.max(panel, this.pointed.value);
  }

  /** How much smaller a name longer than its room is written to show whole. */
  private nameFit(): number {
    return Math.min(1, this.nameTextRoom() / this.nameText.getLocalBounds().width);
  }

  /** The height of a resting name's letters on screen, in pixels; null without a view. */
  private nameOnScreen(): number | null {
    const zoom = this.zoomProvider?.();
    return zoom ? NAMEPLATE_TEXT.fontSize * NAMEPLATE_TEXT.textScale * this.restingScale() * zoom : null;
  }

  /** How much larger than at rest the name is written, `open` of the way to the panel: only there, on a map zoomed out. */
  private nameGrowth(open: number): number {
    const onScreen = this.nameOnScreen();
    return onScreen === null ? 1 : 1 + open * Math.max(0, NAME_ON_SCREEN.panel / onScreen - 1);
  }

  /** How large the nameplate is drawn within a UI of `scale`, `open` of the way to the panel: it keeps its own size while the bars grow under it. */
  private nameSize(scale: number, open: number): number {
    return this.nameGrowth(open) * this.restingScale() / scale;
  }

  /** The resting bars are the thin ones, or on their way there. */
  private showsThinBars(): boolean {
    return this.crowded.targetValue === 1;
  }

  /** A press goes to them, not to the bars of a panel. */
  private takesThinBars(): boolean {
    return this.showsThinBars() && !this.isSelectedAlone && !this.isRead();
  }

  /** Where they stand, in the units of the bottom-edge anchor at rest. */
  private thinSlots(): ResourceSlot[] {
    const scale = this.restingScale();
    return thinBarSlots(this.resources.keys, this.currentTokenSize / scale, computeTokenStrokeWidth(this.store?.getState().grid?.size ?? 70) / scale);
  }

  private restingScale(): number {
    return restingTokenUIScale(this.store?.getState().grid?.size ?? 70);
  }

  /** The panel shows, or is on its way: this token is selected alone or read under the pointer, and has bars to put on it. */
  private opensPanel(): boolean {
    return this.resources.keys.length > 0 && this.opening.targetValue === 1;
  }

  /** Where each shown resource sits: bars in units of the bottom-edge anchor, wheels in units of their side's anchor. */
  public getResourceSlots(): readonly ResourceSlot[] {
    if (this.takesThinBars()) return this.resources.view.visible ? this.thinSlots() : [];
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

  /** The panel of the selected token and where its name is written on it, in UI units below the token's bottom edge; null while it has none. */
  public getPanel(): SelectedPanel | null {
    if (!this.isSelectedAlone) return null;
    const { panel, field } = this.layoutAt(1, 1, this.selectedScale());
    return panel && { box: panel, name: field, writing: this.nameEditor.writing };
  }

  private layoutAt(panel: number, buttons: number, scale: number): HudLayout {
    return hudLayout({
      bars: this.resources.keys.length, name: this.fullName ? this.nameGrowth(this.readShare(panel)) : 0, nameHalf: this.nameplateHalfWidth * this.nameSize(scale, this.readShare(panel)),
      panel, buttons, scale, restingScale: this.restingScale(), finger: this.finger(),
    });
  }

  /** The width of a resting bar, in UI units. */
  private restingBarWidth(): number {
    const own = (this.currentTokenSize / this.restingScale()) * RESTING_BAR.share;
    return Math.min(RESTING_BAR.most, Math.max(RESTING_BAR.least, own));
  }

  /** The name and bars that hang below the resting token with nobody right below, the name at its usual size, in world units from the token's middle; null for a token without. */
  public stackBox(): Box | null {
    const bars = this.resources.keys.length;
    if (!this.container.visible || (bars === 0 && !this.fullName)) return null;
    const scale = this.restingScale();
    const half = (Math.max(bars > 0 ? this.restingBarWidth() : 0, Math.min(2 * this.nameplateHalfWidth, this.cellRoom())) / 2) * scale;
    const band = this.bandBelow(scale);
    return band && { minX: -half, maxX: half, ...band };
  }

  private bandBelow(scale: number): Pick<Box, 'minY' | 'maxY'> | null {
    const { bottom } = hudLayout({
      bars: this.resources.keys.length, name: this.fullName ? 1 : 0, nameHalf: 0, panel: 0, buttons: 0,
      scale, restingScale: scale, finger: false,
    });
    const edge = this.currentTokenSize / 2;
    return bottom > 0 ? { minY: edge, maxY: edge + bottom * scale } : null;
  }

  /** Another token stands right below this one, or no longer does. */
  public setCrowded(crowded: boolean, y: number): void {
    const target = crowded ? 1 : 0;
    this.crowdedAt = y;
    if (this.crowded.targetValue !== target) {
      if (prefersReducedMotion(this.doc.body)) this.crowded.jumpTo(target);
      else this.crowded.animateTo(target);
    }
    this.restack();
  }

  /** Another token lies on top of this one, or no longer does. */
  public setUnder(under: boolean): void {
    const target = under ? 1 : 0;
    if (this.under.targetValue === target) return;
    if (prefersReducedMotion(this.doc.body)) this.under.jumpTo(target);
    else this.under.animateTo(target);
  }

  /** The bars of a token that is selected or read came or went: its panel opens or closes with them. */
  private followBars(): void {
    // Without bars no panel opens, and what is left hangs from the token again
    if (this.resources.keys.length === 0) this.over = false;
    if (this.opensPanel() === this.panelOpen) return;
    this.housePanel();
  }

  /** Has the panel take its side of the token, once as it opens. */
  private housePanel(): void {
    const open = this.opensPanel();
    if (open && !this.panelOpen) this.over = this.standsOver?.(this.panelReach()) ?? false;
    this.panelOpen = open;
  }

  /** Measured as the selected token's, for a hovered one too: a click on it then moves nothing. */
  private panelReach(): PanelReach {
    const scale = this.selectedScale();
    const { panel } = this.layoutAt(1, 1, scale);
    if (!panel) return { down: 0, up: 0 };
    return { down: this.currentTokenSize / 2 + (panel.y + panel.height) * scale, up: this.reachOver() + panel.height * scale };
  }

  /** From the token's middle up past all that stands over it (its rotate handle, height), in world units. */
  private reachOver(): number {
    const zoom = this.zoomProvider?.() ?? 1;
    const handle = tokenHandlePlace(this.currentTokenSize, this.ringRadius(), zoom, this.currentToken?.conditions?.length ?? 0);
    return handle.radius + (RESIZE_HANDLE_SIZE / 2) * handle.scale + (HANDLE_GAP + (this.heightText ? HeightChip.room : 0)) / zoom;
  }

  /** How far the panel stands from its place under the token, in world units: 0, or up to its place over it. */
  private panelRise(panel: PartBox | null, scale: number): number {
    if (!this.over || !panel) return 0;
    return -(this.reachOver() + this.currentTokenSize / 2 + (panel.y + panel.height) * scale);
  }

  /** How much larger than on a mouse's panel the wheels stand beside `panel`, a finger's. */
  private wheelGrowth(panel: PartBox | null): number {
    return panel && this.finger() ? Math.max(1, panel.height / WHEELS_HEIGHT) : 1;
  }

  /** Where the bars and the wheels of each side hang from, in world units from the token's middle: its controls hang from there too. */
  public getAnchors(): HudAnchors {
    const at = ({ position: { x, y } }: Container): Point => ({ x, y });
    return { below: at(this.belowToken), right: at(this.besideToken), left: at(this.leftOfToken), wheelScale: this.besideToken.scale.x, open: Math.min(this.opening.value, this.controls.value) };
  }

  /** How far the token's art reaches from its middle, in world units. */
  public artRadius(): number {
    return this.currentTokenSize / 2;
  }

  /**
   * How far this token's bars reach below it while it is selected, in world units, its panel
   * included; the frame around a selection of two or more encloses them. The wheels stand outside
   * the frame. Taken at the size the UI is growing to, so the frame drawn when the selection changes fits.
   */
  public getBarsReach(): number {
    if (!this.resources.view.visible || this.resources.keys.length === 0) return 0;
    const [share, scale] = this.settledSize();
    // A panel over the token is no part of what hangs below it, nor are bars in its own cell
    if (share === 1 ? this.over : this.showsThinBars()) return 0;
    return Math.max(0, this.layoutAt(share, share, scale).bottom * scale);
  }

  /** How far this token's bars reach to either side of its centre while it is selected, in world units; 0 without bars. */
  public getBarsHalfWidth(): number {
    if (!this.resources.view.visible || this.resources.keys.length === 0) return 0;
    const [share, scale] = this.settledSize();
    return (share === 1 ? (this.layoutAt(1, 1, scale).panel?.width ?? 0) / 2 : this.restingBarWidth() / 2) * scale;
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
    this.hint.place(0, this.restingFoot(), 1 / ((this.zoomProvider?.() ?? 1) * this.belowToken.scale.x), GROUP_HINT_GAP);
  }

  /** Where the bars of a token in a selection end below it, in UI units. */
  private restingFoot(): number {
    const lowest = this.showsThinBars() ? this.thinSlots().at(-1) : undefined;
    return lowest ? lowest.top + lowest.height : this.layout.bottom;
  }

  /** The middle of the bars' lower end on the screen, past the frame round a selection. */
  public stackFoot(): Point {
    const { x, y } = this.belowToken.toGlobal({ x: 0, y: this.restingFoot() });
    return { x, y: y + SELECTION_FRAME + 2 };
  }

  /** The key of the resource drawn at `point` on the screen, or null. */
  public resourceAt(point: { x: number; y: number }): string | null {
    let least = this.takesThinBars() ? THIN_BAR_SLACK : 0;
    let nearest: string | null = null;
    const anchors = { bar: this.belowToken, wheel: this.besideToken, 'wheel-left': this.leftOfToken };
    for (const slot of this.getResourceSlots()) {
      const { x, y } = anchors[slot.kind].toLocal(point);
      if (x < slot.left || x > slot.left + slot.width) continue;
      const past = Math.abs(y - slot.top - slot.height / 2) - slot.height / 2;
      if (past > least) continue;
      nearest = slot.key;
      least = past;
    }
    return nearest;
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
    const { ringRadius, cardScale } = this.conditionsLayout();
    this.conditionUI.setScreenScale(ringRadius, cardScale);
    this.zoomMissed = !this.followsZoom();
    if (this.isRead()) this.writeNameAnew();
    else if (!this.zoomMissed) this.layoutUIScale();
    else if (this.nameDrawn(0) !== this.nameText.renderable) this.placeBelow(0, 0, this.restingScale());
  }

  /** Whether something this UI shows follows the zoom: a selected token's size, the height chip, the conditions card. */
  private followsZoom(): boolean {
    return this.opening.value > 0 || this.isRead() || this.pointed.value > 0 || this.heightChip.view.visible || this.conditionUI.cardShown;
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

  /**
   * The pointer is down on this token, `moving` once it drags it. Until it does, a press may be a click:
   * the panel of a hovered token stays open under it, and none opens before the pointer is up.
   */
  public setHeld(held: boolean, moving = held): void {
    const dragged = held && moving;
    if (this.isHeld === held && this.isDragged === dragged) return;
    this.isHeld = held;
    this.isDragged = dragged;
    this.updateOpening();
    this.updateConditionCard();
    this.updateHeightChipVisibility();
  }

  /** The chip steps aside while its token is resized, turned or dragged. */
  private updateHeightChipVisibility(): void {
    this.heightChip.view.visible = this.heightText !== '' && this.gestures === 0 && !this.isDragged;
    this.shownChanged();
  }

  /**
   * Opens the panel of a token that is selected alone or that the pointer rests on, and closes it once the
   * token is neither, is dragged, or is one of several selected. Players only read the name of one they point at.
   */
  private updateOpening(): void {
    if (this.dwell !== null) window.clearTimeout(this.dwell);
    this.dwell = null;
    if (this.isHeld && !this.isDragged) return;
    const selected = this.isSelectedAlone && !this.isDragged;
    const hovered = this.isPlainHover && !this.isSelected && !this.isDragged;
    const panel = selected || (hovered && !this.forPlayers) ? 1 : 0;
    const name = hovered && this.forPlayers ? 1 : 0;
    const reading = this.forPlayers ? this.pointed : this.opening;
    const rests = hovered && reading.targetValue === 0;
    if (rests) {
      this.dwell = window.setTimeout(() => {
        this.dwell = null;
        this.moveTo(reading, 1);
      }, HOVER_DWELL_MS);
    }
    if (!rests || reading !== this.opening) this.moveTo(this.opening, panel);
    if (!rests || reading !== this.pointed) this.moveTo(this.pointed, name);
    // A panel that opens with its buttons is as wide as they need from the start, and the wheels beside it stand still
    if (selected && this.opening.value === 0) this.controls.jumpTo(1);
    else this.moveTo(this.controls, selected ? 1 : 0);
  }

  private moveTo(transition: ValueTransition, target: number): void {
    if (target === transition.targetValue) return;
    if (prefersReducedMotion(this.doc.body)) transition.jumpTo(target);
    else transition.animateTo(target, () => this.restack());
    this.housePanel();
    if (transition === this.opening || transition === this.pointed) {
      this.restack();
      // It has another room now
      this.writeNameAnew();
    }
    this.updateRevealed();
    this.shownChanged();
  }

  /** The scale of an open panel: its constant size on screen, never below the resting size. */
  private selectedScale(): number {
    const resting = this.restingScale();
    const zoom = this.zoomProvider?.();
    return zoom ? selectedTokenUIScale(resting, zoom) : resting;
  }

  /**
   * Scales the anchors between `restingTokenUIScale` and `selectedTokenUIScale` as far as the
   * panel is open. The panel's size follows the zoom, so it is recomputed on every call.
   */
  private layoutUIScale(): void {
    const state = this.store?.getState();
    const gridSize = state?.grid?.size ?? 70;
    const ringScale = state?.tokenSettings?.tokenRingSize ?? 1;
    const resting = restingTokenUIScale(gridSize);
    const zoom = this.zoomProvider?.() ?? 1;
    const open = this.opening.value;
    const controls = this.controls.value;
    const scale = resting + (this.selectedScale() - resting) * open;
    this.placeBelow(open, controls, scale);
    const rise = this.panelRise(this.layout.panel, scale) * open;
    this.belowToken.position.y = this.currentTokenSize / 2 + rise;
    this.belowToken.scale.set(scale);
    this.placeWheels(gridSize, ringScale);
    // The chip keeps one size on screen, like the condition card. At rest it stands over the ring's
    // outer edge, and rises to where it clears the rotate button as the panel opens, so that it stands
    // still as the token is selected; both grow with the token
    const restingReach = (computeTokenStrokeWidth(gridSize) * ringScale) / 2;
    const ringRadius = this.ringRadius();
    const handle = tokenHandlePlace(this.currentTokenSize, ringRadius, zoom, this.currentToken?.conditions?.length ?? 0);
    const handleReach = handle.radius - ringRadius + (RESIZE_HANDLE_SIZE / 2) * handle.scale;
    const reach = restingReach + open * Math.max(0, handleReach - restingReach);
    this.heightChip.place(ringRadius, 1 / zoom, reach);
    // What rises from the token starts over all of it, a panel above it included
    const above = open > 0 && this.layout.panel ? -(this.currentTokenSize / 2 + rise + this.layout.panel.y * scale) : 0;
    this.crown = Math.max(above, ringRadius + reach + (this.heightText ? HeightChip.room / zoom : 0));
    // Asked of the selection, not of the growing scale: the text is rasterised once, not at every step
    const constantSize = this.opening.targetValue === 1 && this.selectedScale() > resting;
    if (this.nameText.resolution !== tokenTextResolution(resting)) this.nameText.resolution = tokenTextResolution(resting);
    this.setTextResolution(constantSize ? selectedTextResolution(this.doc.defaultView?.devicePixelRatio || 1) : tokenTextResolution(resting));
    this.onScaleChange?.(scale);
    this.onExtentChange?.();
  }

  /**
   * Puts the wheels beside the panel. Those that stand at rest go there from beside the token as it opens.
   * The others show with a panel only: they come up in their place beside it, and go out where they stand.
   * An open panel takes them along as it widens for its buttons.
   */
  private placeWheels(gridSize: number, ringScale: number): void {
    if (!this.wheelsAtRest && this.opening.targetValue === 0) return;
    const [open, controls] = this.wheelsAtRest ? [this.opening.value, this.controls.value] : [1, this.controls.value];
    const resting = this.restingScale();
    const scale = resting + (this.selectedScale() - resting) * open;
    const { panel, bottom } = this.layoutAt(open, controls, scale);
    // Beside a finger's taller panel the wheels are larger too, their edges still level with its own
    const grown = 1 + (this.wheelGrowth(panel) - 1) * controls;
    this.wheels.setNumberShare(Math.min(1, LARGE_WHEEL_NUMBER / grown));
    const anchor = wheelAnchor({
      spriteSize: this.currentTokenSize,
      gridSize,
      ringScale,
      uiScale: scale,
      barsBottom: this.resources.keys.length > 0 ? bottom : 0,
      nameplateHalfWidth: this.nameplateHalfWidth * this.nameSize(scale, this.readShare(open)),
      panel: panel && { top: panel.y, bottom, halfWidth: panel.width / 2, share: open },
    });
    const y = anchor.y + this.panelRise(panel, scale) * open;
    this.besideToken.position.set(anchor.x, y);
    this.leftOfToken.position.set(-anchor.x, y);
    for (const side of [this.besideToken, this.leftOfToken]) side.scale.set(scale * grown);
  }

  /** Puts the panel, the name and the bars where the HUD has them, `panel` and `buttons` of the way there. */
  private placeBelow(panel: number, buttons: number, scale: number): void {
    const layout = this.layout = this.layoutAt(panel, buttons, scale);
    this.panel.show(layout.panel, panel);
    const large = this.finger() ? buttons : 0;
    const onPanel = layout.panel ? panel : 0;
    // From their place below into the token's cell and back they never travel: the ones go out as the others come up
    const read = this.readShare(onPanel);
    const thin = this.crowded.value * (1 - read);
    this.thinBars.view.position.y = this.currentTokenSize / 2;
    this.thinBars.view.scale.set(this.restingScale());
    this.thinBars.show(this.resources.view.visible ? thin : 0, this.thinSlots());
    this.resources.view.alpha = 1 - thin;
    // What has gone out is not drawn: PIXI draws a part of no alpha like any other, on a map of tokens hundreds of times
    this.resources.view.renderable = thin < 1;
    this.resources.place(layout.barTops, panel, this.restingBarWidth(), large);
    const nameSize = this.nameSize(scale, this.readShare(panel));
    this.nameBadge.scale.set(nameSize);
    this.nameText.scale.set(NAMEPLATE_TEXT.textScale * nameSize * this.nameFit());
    for (const part of [this.nameBadge, this.nameText]) part.position.y = layout.nameY;
    const shown = this.nameShare(panel);
    this.nameText.alpha = NAMEPLATE_TEXT.alpha * shown;
    // The plate goes once the panel is there to take its place
    this.nameBadge.alpha = shown * Math.min(1, 2 * (1 - onPanel));
    this.nameField.visible = this.nameEditor.writing && onPanel > 0;
    if (this.nameField.visible && layout.field) drawNameField(this.nameField, layout.field, canvasBadgeTheme().accent);
    this.nameText.renderable = this.nameBadge.renderable = this.nameDrawn(panel);
  }

  /** Whether the resting name can be read. */
  private restingNameShows(): boolean {
    return this.fullName !== '' && (this.nameOnScreen() ?? Infinity) >= NAME_ON_SCREEN.resting;
  }

  /** How much of the name shows, 0 to 1, the token `open` of the way to being read, with a panel or without one: at rest none where another token stands right below, or on top. */
  private nameShare(open: number): number {
    const read = this.readShare(open);
    return this.restingNameShows() ? 1 - Math.max(this.crowded.value, this.under.value) * (1 - read) : read;
  }

  /** Whether the name is drawn: one that can be read, and has not gone out or is on its way back. */
  private nameDrawn(open: number): boolean {
    return this.nameReadable() && (this.nameShare(open) > 0 || this.nameEditor.writing || this.isRead());
  }

  /** Whether the name is there to be read. A resting one that cannot be is only in the way: it waits for the pointer. */
  private nameReadable(): boolean {
    return this.nameEditor.writing || this.isRead() || this.restingNameShows();
  }

  /** Re-rasterises the numbers of the bars and wheels only when their resolution changes. */
  private setTextResolution(resolution: number): void {
    this.resources.setResolution(resolution);
    this.wheels.setResolution(resolution);
  }
  
  public setVisibility(visible: boolean): void {
    this.container.visible = visible;
  }
  
  public setHoverState(hovered: boolean, modifierKeyDown = false): void {
    this.isHovered = hovered;
    this.isPlainHover = hovered && !modifierKeyDown;
    this.updateOpening();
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
    const lifted = this.isSelected ? SELECTED_RAISE : this.isRead() ? READ_RAISE : 0;
    // Among those of one height on the map the pile's order holds
    if (lifted === 0 && this.showsThinBars()) this.container.zIndex = CROWDED_RAISE - this.crowdedAt + this.pilePlace / SELECTED_RAISE;
    else this.container.zIndex = this.pilePlace + lifted;
    const shows = this.isRead() || (this.readAbove && Math.max(this.opening.value, this.pointed.value) > 0);
    const above = !this.isSelected && shows;
    if (above === this.readAbove) return;
    this.readAbove = above;
    this.onRead?.(above);
  }

  /** `alone`: the token is all that is selected, and gets its panel and controls. */
  public setSelectionState(selected: boolean, alone = selected): void {
    if (this.isSelected === selected && this.isSelectedAlone === alone) return;
    this.isSelected = selected;
    this.isSelectedAlone = alone;
    this.restack();
    this.updateOpening();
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
    this.redraw();
    this.updateOpening();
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
    const target = this.opening.targetValue;
    if (target === this.reveal.targetValue) return;
    if (prefersReducedMotion(this.doc.body)) this.reveal.jumpTo(target);
    else this.reveal.animateTo(target);
  }
  
  destroy(): void {
    // End any active editing
    this.nameEditor.destroy();
    for (const motion of [this.opening, this.pointed, this.controls, this.reveal, this.crowded, this.under]) motion.cancel();
    this.hint?.destroy();
    if (this.dwell !== null) window.clearTimeout(this.dwell);
    this.resources.destroy();
    this.thinBars.destroy();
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
    this.nameText.visible = true;
    this.nameEditor.start(name);
  }

  private nameWritten(name: string | null): void {
    if (!this.currentToken) return;
    if (name !== null) {
      this.store?.getState().updateToken(this.currentToken.id, { name: name === '' ? undefined : name });
      this.currentToken = { ...this.currentToken, name };
    }
    this.redraw();
  }
}
