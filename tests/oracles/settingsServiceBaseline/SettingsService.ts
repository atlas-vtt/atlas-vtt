// Frozen from c8f9dd659 src/app/services/SettingsService.ts (the settings before #871). Only import paths are adapted.
import { readFogEdge, type FogEdge } from '../../../src/app/fog/fogEdge';
import { readDragDistance, type DragDistance } from '../../../src/app/measure/dragDistance';
import type { LegacyPlayerBars } from '../../../src/app/resources/playerVisibilityMigration';
import type { App, Plugin } from 'obsidian';
import { availableHotkeys, canShareHotkey, type MapHotkeyId, type MapHotkeys } from '../../../src/app/keyboard/mapHotkeys';
import { hotkeyOrigin, resolveHotkeys, withHotkey, type HotkeyOrigin } from '../../../src/app/keyboard/hotkeyOverrides';
import { resolveLaserPointerSettings, type LaserPointerSettings } from '../../../src/app/tools/laserPointerSettings';
import { isDiceDisplay, type DiceDisplay } from '../../../src/app/dice3d/diceDisplay';
import type { ExperimentalFeatureId } from '../../../src/app/experimental/experimentalFeatures';
import { DEFAULT_DICE_LOOK, isDiceColour, isDiceFont, type DiceLook } from '../../../src/app/dice3d/diceLook';
import { readToolbarLayout, type StoredToolbarLayout } from '../../../src/app/toolbar/toolbarLayout';
import type { GmScreenKeys } from '../../../src/app/services/gmScreenKeysSettings';
import {
  DEFAULT_SETTINGS,
  defaultInputMode,
  readStoredSettings,
  storedSettings,
  type AtlasSettings,
  type NavigationInputMode,
  type NavigationSettings,
  type TutorialId,
  TUTORIAL_IDS,
} from './atlasSettings';
import { isRecord } from '../../../src/app/utils/guards';
import {
  loadAnimateMaps, loadGmFogOpacity, loadGraphicsChoice, loadInputMode, loadLightingQuality, loadPickedLightingQuality, loadPlayerView4k,
  loadSelectionBarShown,
  saveAnimateMaps, saveGmFogOpacity, saveGraphicsChoice, saveInputMode, savePickedLightingQuality, savePlayerView4k, saveSelectionBarShown,
} from './deviceSettings';
import { readGpuFacts } from '../../../src/app/services/gpuFacts';
import { pickLightingQuality } from '../../../src/app/lighting/deviceTier';
import { deviceProfile } from '../../../src/app/platform/deviceProfile';
import { readListEdge, readListEdges, type InitiativeLayout } from '../../../src/app/initiative/initiativeLayout';
import type { InitiativeTurnOptions } from '../../../src/app/initiative/turnOptions';
import type { LightingQuality, LightingQualityLevel } from '../../../src/app/lighting/lightingQuality';
import { knobsOf, qualityOf, type GraphicsChoice } from '../../../src/app/lighting/graphicsSettings';
import { readDungeonGeneratorSettings, type DungeonGeneratorSettings } from '../../../src/app/dungeons/generatorSettings';
import { readSoundSettings, type SoundSettings } from '../../../src/app/services/soundSettings';
import { readSharedSoundRoots, type SharedSoundRoots } from '../../../src/app/soundLibrary/soundRootsStore';
import type { TableTvSettings } from '../../../src/app/services/tableTvSettings';
import { loadTableTvDevice, saveTableTvDevice, type TableTvDevice, type TvScreenRecord, type TvScreenSetup } from './tableTvDevice';

export { TUTORIAL_IDS } from './atlasSettings';
export type { AtlasSettings, NavigationInputMode, NavigationSettings, TutorialId } from './atlasSettings';

/** Where the settings are kept: the plugin's `data.json`, which Obsidian syncs with the plugin's settings. */
export type PluginDataStore = Pick<Plugin, 'loadData' | 'saveData'>;

type SettingsListener = (settings: AtlasSettings) => void;

/**
 * The GM's Atlas preferences, kept in the plugin's data (`data.json`), except the input mode,
 * the lighting quality and whether maps animate, which belong to the device (`deviceSettings.ts`). Without a data store (tests, a view
 * without the plugin) the settings live in memory only.
 */
export class SettingsService {
  private static instances = new WeakMap<App, SettingsService>();
  static forApp(app: App | undefined): SettingsService | undefined {
    return app ? this.instances.get(app) : undefined;
  }
  private initialization?: Promise<void>;
  private app: App;
  private settings: AtlasSettings;
  /** Bindings of actions a newer Atlas added, written back unchanged. */
  private foreignHotkeys: Record<string, string> = {};
  private saveTimeout: number | undefined;
  /** The settings as last read from or written to the plugin's data. */
  private saved: AtlasSettings;
  private listeners: Set<SettingsListener> = new Set();
  /** Settles once the plugin's data is in place (after the startup migration). */
  private readonly storageReady: Promise<unknown>;

  constructor(app: App, storageReady: Promise<unknown> = Promise.resolve(), private readonly data: PluginDataStore | null = null) {
    this.app = app;
    this.storageReady = storageReady;
    SettingsService.instances.set(app, this);
    this.settings = { ...DEFAULT_SETTINGS, navigation: { inputMode: this.deviceInputMode() } };
    this.saved = structuredClone(this.settings);
  }

  /**
   * Loads the plugin's data once and notifies subscribers, since views restored at startup
   * subscribe while the service still holds the defaults.
   */
  async initialize(): Promise<void> {
    await (this.initialization ??= this.loadSettings().then(() => this.notify()));
  }

  /**
   * Reads the plugin's data again after it changed on disk (another device's change delivered
   * by sync) and tells every subscriber, so dice, hotkeys and switches follow at once.
   */
  async reload(): Promise<void> {
    await this.initialize();
    const local = this.settings;
    const saved = this.saved;
    // A file a sync tool is still writing reads as nothing: the settings stay as they are.
    if (!(await this.loadSettings(true))) return;
    // A change made here and not saved yet is newer than what arrived; it stays and is saved.
    if (this.saveTimeout !== undefined) {
      for (const key of Object.keys(local) as Array<keyof AtlasSettings>) {
        if (JSON.stringify(local[key]) !== JSON.stringify(saved[key])) this.settings = { ...this.settings, [key]: local[key] };
      }
    }
    this.notify();
  }

  private deviceInputMode(): NavigationInputMode {
    return loadInputMode(this.app) ?? defaultInputMode();
  }

  /** Reads the settings; returns false, changing nothing, when `onlyRecords` is set and the data is no settings record. */
  private async loadSettings(onlyRecords = false): Promise<boolean> {
    // A failed migration is reported by the plugin's startup; settings still load.
    await this.storageReady.catch(() => undefined);
    let stored: unknown = null;
    try {
      stored = this.data ? await this.data.loadData() : null;
    } catch (error) {
      console.error('[SettingsService] Failed to read settings:', error);
    }
    if (onlyRecords && !isRecord(stored)) return false;
    const read = readStoredSettings(stored, this.deviceInputMode());
    this.settings = read.settings;
    // A copy: setters change the settings in place.
    this.saved = structuredClone(read.settings);
    this.foreignHotkeys = read.foreignHotkeys;
    return true;
  }

  private async saveSettings(): Promise<void> {
    // Saving before the data was read would write the defaults over the user's settings.
    await this.initialize();
    if (!this.data) return;
    const settings = this.settings;
    try {
      const stored = structuredClone(settings);
      await this.data.saveData(storedSettings(stored, this.foreignHotkeys));
      this.saved = stored;
    } catch (error) {
      console.error('[SettingsService] Failed to save settings:', error);
    }
  }

  private scheduleSave(): void {
    if (this.saveTimeout) {
      window.clearTimeout(this.saveTimeout);
    }

    this.saveTimeout = window.setTimeout(() => {
      this.saveTimeout = undefined;
      void this.saveSettings();
    }, 500); // Debounce saves by 500ms
  }

  /** Persist (debounced) and notify subscribers of the new settings. */
  private commit(): void {
    this.scheduleSave();
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.getAllSettings());
    }
  }

  /**
   * Subscribe to settings changes. Returns an unsubscribe function.
   */
  onChange(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getHotkeys(): MapHotkeys { return resolveHotkeys(this.settings.hotkeys); }

  getHotkeyOrigin(id: MapHotkeyId): HotkeyOrigin { return hotkeyOrigin(this.settings.hotkeys, id); }

  setHotkey(id: MapHotkeyId, key: string): void {
    const bindings = this.getHotkeys();
    const conflict = key && availableHotkeys(false).find(action => action.id !== id && bindings[action.id] === key && !canShareHotkey(action.id, id));
    if (conflict) throw new Error(`Already assigned to ${conflict.label}. Clear that shortcut first.`);
    this.settings.hotkeys = withHotkey(this.settings.hotkeys, id, key);
    this.commit();
  }

  resetHotkeys(): void {
    this.settings.hotkeys = {};
    this.commit();
  }

  shouldShowTutorial(id: TutorialId): boolean {
    return this.settings.onboarding.enabled && !this.settings.onboarding.completed[id];
  }

  /** Whether this GM has been through the welcome wizard, which every GM sees once, with tutorials switched on or off. */
  hasBeenWelcomed(): boolean {
    return this.settings.onboarding.completed.welcome === true;
  }

  completeTutorial(id: TutorialId): void {
    this.settings.onboarding = { ...this.settings.onboarding, completed: { ...this.settings.onboarding.completed, [id]: true } };
    this.commit();
  }

  /** Shows one tutorial again from its first step, also while the others are switched off. */
  replayTutorial(id: TutorialId): void {
    const completed = { ...this.settings.onboarding.completed };
    delete completed[id];
    this.settings.onboarding = { ...this.settings.onboarding, enabled: true, completed };
    this.commit();
  }

  markTokenImported(): void {
    if (this.settings.onboarding.tokenImported) return;
    this.settings.onboarding = { ...this.settings.onboarding, tokenImported: true };
    this.commit();
  }

  /** How many tutorials the user finished or skipped; either way they do not show again until reset. */
  finishedTutorialCount(): number {
    return TUTORIAL_IDS.filter((id) => this.settings.onboarding.completed[id]).length;
  }

  resetTutorials(): void {
    this.settings.onboarding = { ...this.settings.onboarding, enabled: true, completed: {} };
    this.commit();
  }

  getNavigationSettings(): NavigationSettings {
    return { ...this.settings.navigation };
  }

  /** The input mode is this device's: it goes to local storage, not into the synced settings. */
  setNavigationSettings(settings: Partial<NavigationSettings>): void {
    this.settings.navigation = { ...this.settings.navigation, ...settings };
    saveInputMode(this.app, this.settings.navigation.inputMode);
    this.notify();
  }

  /** How much the lighting may ask of this device's graphics: the GM's choice, else the level Atlas picked for the device. */
  /** The preset this device's graphics follow: the Graphics page's, else a level chosen before the page, else the one Atlas picked. */
  getLightingQuality(): LightingQualityLevel {
    return this.getGraphics().preset;
  }

  /** Whether the level in effect is Atlas' pick for this device's graphics, nothing chosen yet. */
  isLightingQualityPicked(): boolean {
    return loadGraphicsChoice(this.app) === null && loadLightingQuality(this.app) === null;
  }

  /** Chooses a preset whole, every knob its own. */
  setLightingQuality(level: LightingQualityLevel): void {
    this.setGraphics({ preset: level, overrides: {} });
  }

  /** The Graphics page's choice: a preset and the knobs set away from it (`GraphicsChoice`). */
  getGraphics(): GraphicsChoice {
    const stored = loadGraphicsChoice(this.app);
    if (stored) return stored;
    const level = loadLightingQuality(this.app);
    return { preset: level ?? this.pickedLightingQuality(), overrides: {} };
  }

  /** The graphics are this device's: they go to local storage, not into the synced settings. Listeners hear only of a change in effect. */
  setGraphics(choice: GraphicsChoice): void {
    const shown = this.getGraphicsQuality();
    saveGraphicsChoice(this.app, choice);
    if (JSON.stringify(shown) !== JSON.stringify(this.getGraphicsQuality())) this.notify();
  }

  /** Forgets the choice: the level Atlas picked for the device holds again. */
  resetGraphics(): void {
    const shown = this.getGraphicsQuality();
    saveGraphicsChoice(this.app, null);
    if (JSON.stringify(shown) !== JSON.stringify(this.getGraphicsQuality())) this.notify();
  }

  /** What the lighting, the liquids and the composite read: the quality the choice describes (`qualityOf`). */
  getGraphicsQuality(): LightingQuality {
    return qualityOf(knobsOf(this.getGraphics()));
  }

  /**
   * The level picked for this device's graphics (`pickLightingQuality`) the first time it is
   * asked, then stored, so it never changes by itself. The finest level the device's profile
   * allows (`high` on a desktop) where the graphics cannot be read, which is asked again next time.
   */
  private pickedLightingQuality(): LightingQualityLevel {
    const stored = loadPickedLightingQuality(this.app);
    if (stored) return stored;
    const finest = deviceProfile().budgets.lightingQualityDefault;
    const facts = readGpuFacts();
    if (!facts) return finest;
    const level = pickLightingQuality(facts, finest);
    savePickedLightingQuality(this.app, level);
    return level;
  }

  /** Whether the bar above a selection shows on this device under a mouse too; under a finger it always does. */
  isSelectionBarShown(): boolean {
    return loadSelectionBarShown(this.app);
  }

  /** Stores the choice on this device and tells the open maps. */
  setSelectionBarShown(shown: boolean): void {
    if (this.isSelectionBarShown() === shown) return;
    saveSelectionBarShown(this.app, shown);
    this.notify();
  }

  /** Whether animated maps play on this device as chosen, or null when never chosen (`animateMapsOn` decides then). */
  getAnimateMaps(): boolean | null {
    return loadAnimateMaps(this.app);
  }

  /** Animating maps is this device's choice: it goes to local storage, not into the synced settings. */
  setAnimateMaps(on: boolean): void {
    if (this.getAnimateMaps() === on) return;
    saveAnimateMaps(this.app, on);
    this.notify();
  }

  /** Whether this device renders the player view with up to 4K pixels instead of 1440p. */
  isPlayerView4k(): boolean {
    return loadPlayerView4k(this.app);
  }

  /** The player view's resolution is this device's, as its graphics card pays for it: local storage, not the synced settings. */
  setPlayerView4k(on: boolean): void {
    if (this.isPlayerView4k() === on) return;
    savePlayerView4k(this.app, on);
    this.notify();
  }

  /** How opaque fog is in the GM's view, 0 to 1 (`readGmFogOpacity`); players' fog is always opaque. */
  getGmFogOpacity(): number {
    return loadGmFogOpacity(this.app);
  }

  /** The GM's fog opacity is this device's, as its screen decides what shows through: local storage, not the synced settings. */
  setGmFogOpacity(opacity: number): void {
    const before = this.getGmFogOpacity();
    saveGmFogOpacity(this.app, opacity);
    if (this.getGmFogOpacity() !== before) this.notify();
  }

  getLaserPointerSettings(): LaserPointerSettings {
    return resolveLaserPointerSettings(this.settings.laserPointer);
  }

  setLaserPointerSettings(settings: Partial<LaserPointerSettings>): void {
    // Spread over the stored record, so fields a newer Atlas added survive.
    this.settings.laserPointer = { ...this.settings.laserPointer, ...resolveLaserPointerSettings({ ...this.settings.laserPointer, ...settings }) };
    this.commit();
  }

  /** The dungeon generator's preferences, each field checked. */
  getDungeonGenerator(): DungeonGeneratorSettings {
    return readDungeonGeneratorSettings(this.settings.dungeonGenerator);
  }

  setDungeonGenerator(changes: Partial<DungeonGeneratorSettings>): void {
    // Spread over the stored record, so fields a newer Atlas added survive.
    this.settings.dungeonGenerator = { ...this.settings.dungeonGenerator, ...changes };
    this.commit();
  }

  /** The stored choice, or normal dice when the file holds something else. */
  getDiceDisplay(): DiceDisplay {
    return isDiceDisplay(this.settings.diceDisplay) ? this.settings.diceDisplay : 'full';
  }

  setDiceDisplay(display: DiceDisplay): void {
    if (this.settings.diceDisplay === display) return;
    this.settings.diceDisplay = display;
    this.commit();
  }

  /** When a dragged token shows its distance: the stored choice, or always when the file holds something else. */
  getDragDistance(): DragDistance {
    return readDragDistance(this.settings.dragDistance);
  }

  setDragDistance(choice: DragDistance): void {
    if (this.settings.dragDistance === choice) return;
    this.settings.dragDistance = choice;
    this.commit();
  }

  /** Whether the GM's tracker is the compact list: off unless the file says `true`. */
  showsCompactInitiative(): boolean {
    return this.settings.initiativeCompact === true;
  }

  setCompactInitiative(on: boolean): void {
    if (this.showsCompactInitiative() === on) return;
    this.settings.initiativeCompact = on;
    this.commit();
  }

  /** How the initiative lists are laid out: the GM's choices. */
  initiativeLayout(): InitiativeLayout {
    const dock = readListEdge(this.settings.initiativeDock);
    const edges = readListEdges(this.settings.initiativeEdges, dock);
    return {
      // During a fight the lists always start at the turn
      fromTurn: true,
      // An older version may have moved the list since: the dock it wrote counts among the edges
      dock: edges.includes(dock) ? dock : edges[0] ?? dock,
      edges,
      facesPlayers: this.settings.initiativeFacesPlayers === true,
    };
  }

  /** The GM's choices go into the synced settings. */
  setInitiativeLayout(changes: Partial<InitiativeLayout>): void {
    const current = this.initiativeLayout();
    const { facesPlayers = current.facesPlayers } = changes;
    // One edge chosen alone is the list's only edge; edges chosen keep the dock among them, as its first where it left them
    const edges = changes.edges ?? (changes.dock !== undefined ? [changes.dock] : current.edges);
    const dock = changes.dock ?? (edges.includes(current.dock) ? current.dock : edges[0] ?? current.dock);
    if (dock === current.dock && facesPlayers === current.facesPlayers && edges.join() === current.edges.join()) return;
    this.settings.initiativeDock = dock;
    if (edges.length > 1 || this.settings.initiativeEdges !== undefined) this.settings.initiativeEdges = [...edges];
    if (facesPlayers || this.settings.initiativeFacesPlayers !== undefined) this.settings.initiativeFacesPlayers = facesPlayers;
    this.commit();
  }

  /** What a turn change does: the banner is on unless the file says `false`, moving only on one's turn off unless it says `true`. */
  initiativeTurnOptions(): InitiativeTurnOptions {
    return {
      banner: this.settings.initiativeBanner !== false,
      movesOnTurn: this.settings.initiativeMovesOnTurn === true,
      playersRoll: this.settings.initiativePlayersRoll !== false,
    };
  }

  setInitiativeTurnOptions(changes: Partial<InitiativeTurnOptions>): void {
    const next = { ...this.initiativeTurnOptions(), ...changes };
    const current = this.initiativeTurnOptions();
    if (next.banner === current.banner && next.movesOnTurn === current.movesOnTurn && next.playersRoll === current.playersRoll) return;
    this.settings.initiativeBanner = next.banner;
    this.settings.initiativeMovesOnTurn = next.movesOnTurn;
    this.settings.initiativePlayersRoll = next.playersRoll;
    this.commit();
  }

  /** The stored dice volume, 0 to 1; full volume when the file holds something else. */
  getDiceVolume(): number {
    const volume = this.settings.diceVolume;
    return typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : 1;
  }

  setDiceVolume(volume: number): void {
    const next = Math.min(1, Math.max(0, volume));
    if (this.settings.diceVolume === next) return;
    this.settings.diceVolume = next;
    this.commit();
  }

  /** Levels, default fade and following scenes for music and ambience; the default for whatever the file does not hold. */
  getSoundSettings(): SoundSettings {
    return readSoundSettings(this.settings.sound);
  }

  setSoundSettings(changes: Partial<SoundSettings>): void {
    const current = this.getSoundSettings();
    const next = readSoundSettings({ ...current, ...changes });
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    this.settings.sound = { ...this.settings.sound, ...next };
    this.commit();
  }

  /** The sound library's linked folders, as far as devices share them. */
  getSoundRoots(): SharedSoundRoots {
    return readSharedSoundRoots(this.settings.soundRoots);
  }

  setSoundRoots(roots: SharedSoundRoots): void {
    this.settings.soundRoots = roots;
    this.commit();
  }

  /** Whether a new scene looks for the grid of its map: on unless the file says `false`. */
  detectsGridOnNewScenes(): boolean {
    return this.settings.detectGridOnNewScenes !== false;
  }

  setDetectGridOnNewScenes(on: boolean): void {
    if (this.detectsGridOnNewScenes() === on) return;
    this.settings.detectGridOnNewScenes = on;
    this.commit();
  }

  getFogEdge(): FogEdge {
    return readFogEdge(this.settings.fogEdge);
  }

  setFogEdge(changes: Partial<FogEdge>): void {
    this.settings.fogEdge = { ...this.getFogEdge(), ...changes };
    this.commit();
  }

  /** Whether the GM hid the sidebar's starter tokens offer in the collection with this uid. */
  isStarterOfferHidden(collectionUid: string): boolean {
    return this.settings.hiddenStarterOffers?.includes(collectionUid) === true;
  }

  /** Hides or shows the sidebar's starter tokens offer in one collection; the list is left out of the file once empty. */
  setStarterOfferHidden(collectionUid: string, hidden: boolean): void {
    this.setListed('hiddenStarterOffers', collectionUid, hidden);
  }

  /** Whether the GM dismissed one of the Sound page's download offers. */
  isSoundOfferHidden(offerId: string): boolean {
    return this.settings.hiddenSoundOffers?.includes(offerId) === true;
  }

  setSoundOfferHidden(offerId: string, hidden: boolean): void {
    this.setListed('hiddenSoundOffers', offerId, hidden);
  }

  private setListed(key: 'hiddenStarterOffers' | 'hiddenSoundOffers', id: string, hidden: boolean): void {
    const list = this.settings[key] ?? [];
    if (list.includes(id) === hidden) return;
    const others = list.filter((other) => other !== id);
    const next = hidden ? [...others, id] : others;
    // Kept as a key while empty, so a reload while the save waits still sees this change (`reload`).
    this.settings[key] = next.length > 0 ? next : undefined;
    this.commit();
  }

  /** Whether the GM switched an experimental feature on: off unless the file says `true`. */
  isExperimentalOn(id: ExperimentalFeatureId): boolean {
    return this.settings.experimental[id] === true;
  }

  setExperimental(id: ExperimentalFeatureId, on: boolean): void {
    if (this.isExperimentalOn(id) === on) return;
    this.settings.experimental = { ...this.settings.experimental, [id]: on };
    this.commit();
  }

  /** The stored toolbar layout; resolve it with `resolveToolbarLayout`. */
  getToolbarLayout(): StoredToolbarLayout {
    return this.settings.toolbar;
  }

  /** Stores a layout already in stored form (see `storedToolbarLayout`); an unchanged layout writes nothing. */
  setToolbarLayout(next: StoredToolbarLayout): void {
    const read = readToolbarLayout(next);
    if (JSON.stringify(read) === JSON.stringify(this.settings.toolbar)) return;
    this.settings.toolbar = read;
    this.commit();
  }

  /** The GM screen's grids of keys that the GM changed, by kind of device. */
  getGmScreenKeys(): GmScreenKeys {
    return this.settings.gmScreenKeys ?? {};
  }

  setGmScreenKeys(next: GmScreenKeys): void {
    if (JSON.stringify(next) === JSON.stringify(this.getGmScreenKeys())) return;
    this.settings.gmScreenKeys = next;
    this.commit();
  }

  /** Whether the map's bars hide until the pointer comes near them: off unless the file says `true`. */
  isToolbarAutoHide(): boolean {
    return this.settings.toolbarAutoHide === true;
  }

  setToolbarAutoHide(on: boolean): void {
    if (this.isToolbarAutoHide() === on) return;
    this.settings.toolbarAutoHide = on;
    this.commit();
  }

  /** The stored look, with the defaults for anything the file holds that Atlas does not know. */
  getDiceLook(): DiceLook {
    return {
      colour: isDiceColour(this.settings.diceColour) ? this.settings.diceColour : DEFAULT_DICE_LOOK.colour,
      font: isDiceFont(this.settings.diceFont) ? this.settings.diceFont : DEFAULT_DICE_LOOK.font,
    };
  }

  setDiceLook(look: Partial<DiceLook>): void {
    const next = { ...this.getDiceLook(), ...look };
    if (next.colour === this.settings.diceColour && next.font === this.settings.diceFont) return;
    this.settings.diceColour = next.colour;
    this.settings.diceFont = next.font;
    this.commit();
  }

  // Local Player View settings
  /**
   * The player-window switches for HP and the secondary bar that older versions
   * stored, or null when there are none or they were carried over. Each resource now
   * says itself whether players see it. The switches stay in the file: an older Atlas
   * on the same vault still reads them.
   */
  legacyPlayerBars(): LegacyPlayerBars | null {
    const stored: Record<string, unknown> = this.settings.localPlayerView;
    if (stored.tokenBarsCarriedOver === true) return null;
    if (!('showTokenHP' in stored) && !('showTokenStress' in stored)) return null;
    return { hp: stored.showTokenHP === true, stress: stored.showTokenStress === true };
  }

  clearLegacyPlayerBars(): void {
    const stored: Record<string, unknown> = this.settings.localPlayerView;
    stored.tokenBarsCarriedOver = true;
    this.scheduleSave();
  }

  getTableTvSettings(): TableTvSettings {
    return { ...this.settings.tableTv };
  }

  setTableTvSettings(changes: Partial<TableTvSettings>): void {
    this.settings.tableTv = { ...this.settings.tableTv, ...changes };
    this.commit();
  }

  /** TrueScale's facts about this device's TVs: local storage, since a TV belongs to the computer it is plugged into. */
  getTableTvDevice(): TableTvDevice {
    return loadTableTvDevice(this.app);
  }

  setTableTvDevice(patch: Partial<TableTvDevice>): void {
    saveTableTvDevice(this.app, { ...this.getTableTvDevice(), ...patch });
    this.notify();
  }

  /**
   * Changes what this device keeps of the screen `key`. A screen is stored from its first
   * change: turned at once (rotation 0 until one is given), set up only once it holds a
   * positive `pxPerMm` (`setupOf`); a `pxPerMm` that is none leaves the one it had.
   */
  setTvScreenSetup(key: string, patch: Partial<TvScreenSetup>): void {
    const device = this.getTableTvDevice();
    const { pxPerMm, ...rest } = patch;
    const screen: TvScreenRecord = { rotation: 0, ...device.screens[key], ...rest };
    if (pxPerMm !== undefined && Number.isFinite(pxPerMm) && pxPerMm > 0) screen.pxPerMm = pxPerMm;
    this.setTableTvDevice({ screens: { ...device.screens, [key]: screen } });
  }

  getLocalPlayerViewSettings(): AtlasSettings['localPlayerView'] {
    return { ...this.settings.localPlayerView };
  }

  setLocalPlayerViewSettings(settings: Partial<AtlasSettings['localPlayerView']>): void {
    this.settings.localPlayerView = { ...this.settings.localPlayerView, ...settings };
    this.commit();
  }

  /**
   * Force an immediate save (no debounce)
   */
  async saveSettingsNow(): Promise<void> {
    // Clear any pending debounced save
    if (this.saveTimeout) {
      window.clearTimeout(this.saveTimeout);
      this.saveTimeout = undefined;
    }
    await this.saveSettings();
  }

  // Generic getter for accessing nested settings
  getSetting<K extends keyof AtlasSettings>(key: K): AtlasSettings[K] {
    return this.settings[key];
  }

  // Generic setter for updating nested settings
  setSetting<K extends keyof AtlasSettings>(key: K, value: AtlasSettings[K]): void {
    this.settings[key] = value;
    this.commit();
  }

  getAllSettings(): AtlasSettings {
    return { ...this.settings };
  }

  // Reset to default settings
  resetToDefaults(): void {
    this.settings = { ...DEFAULT_SETTINGS, navigation: this.settings.navigation };
    this.commit();
  }
}
