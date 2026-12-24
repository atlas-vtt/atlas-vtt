import { Tutorial } from '../../onboarding/Tutorial';
import { useHotkeyLabels } from '../../keyboard/useMapHotkeys';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { AnimatePresence, MotionConfig, animate, motion, useMotionValue } from 'framer-motion';
import {
  Search,
  ArrowUp,
  Hand,
  Cloud,
  Ruler,
  MapPin,
  FolderOpen,
  Dices,
  Eye,
  EyeOff,
  FlaskConical,
  Grid,
  Settings,
  Pause,
  MonitorUp,
  MonitorPlay,
  AppWindow,
  Move,
  Users,
  Palette,
  UserCheck,
  History,
  Layers,
  Replace, Gauge, SunMoon, LayoutDashboard, BoomBox, Tablet, Paintbrush } from 'lucide-react';
import { runInBackground } from '../../utils/backgroundTask';
import { viewedLevelId } from '../../levels/sceneLevels';
import { CoinIcon } from './CoinIcon';

import { useStore } from 'zustand';
import { useAtlasStore, useViewStoreHook } from '../ViewStoreContext';
import { useAtlasUI } from '../root/AtlasUIContext';
import { PlayerWindowService } from '../../services/PlayerWindowService';
import { toggleTablePause } from '../../services/tableControls';
import { tableControlsStore } from '../../stores/tableControlsStore';
import { openPlayerWindow, presentActiveTab } from '../../services/PlayerWindowPresenter';
import { desktopOnly, isDesktopApp } from '../../platform/desktopOnly';
import { toggleTableMode } from '../../tableMode/viewTableMode';
import { playerWindowStore } from '../../stores/playerWindowStore';
import { debounce } from '../../../utils/debounce';
import { cn } from '../../../utils/cn';
import { isShortcutScopeActive } from '../../utils/activeLeafGuard';
import { EASE_OUT_CONTROL_POINTS as EASE_OUT, prefersReducedMotion } from '../../utils/motion';
import { Button } from '../../packages/components/primitives/button';
import { CloseButton } from '../../packages/components/primitives/CloseButton';
import { CommandItem } from './command-palette/CommandItem';
import { SettingsPanelHeader } from './command-palette/SettingsPanelHeader';
import { GridSettingsPanel } from './command-palette/GridSettingsPanel';
import { TokenSettingsPanel } from './command-palette/TokenSettingsPanel';
import { WidgetSettingsPanel } from './command-palette/WidgetSettingsPanel';
import { PlayerViewSettingsPanel } from './command-palette/PlayerViewSettingsPanel';
import { searchOptions } from './command-palette/paletteSearch';
import { DiceSettingsPanel } from './command-palette/DiceSettingsPanel';
import { EXPERIMENTAL_SWITCHES } from '../../experimental/experimentalFeatures';
import { ExperimentalFeaturesPanel } from './command-palette/ExperimentalFeaturesPanel';
import { AppearancePanel } from './command-palette/AppearancePanel';
import { GraphicsPanel } from './command-palette/GraphicsPanel';
import { LightingSettingsPanel } from './command-palette/LightingSettingsPanel';
import { SceneSnapshotsPanel } from './command-palette/SceneSnapshotsPanel';
import { SceneLevelsPanel } from './command-palette/SceneLevelsPanel';
import { PALETTE_MORPH, PalettePage, PaletteSurface } from './command-palette/PaletteMorph';
import { replaceMapImage } from './levels/replaceMapImage';
import { startFloorPositioning } from './levels/levelEditing';
import { pickMapImage } from './levels/mapImagePicker';
import { scrollWithin } from '../../utils/scrollWithin';
import { placePalette, placePaletteAtTop, type PalettePosition } from './command-palette/palettePlacement';
import { restingToolbarBox, toolbarMoveDelay, toolbarWillBeHidden } from './command-palette/toolbarRest';
import { useCoarsePointer } from '../../platform/useCoarsePointer';
import { visibleViewport } from '../../host/visibleViewport';
import { customizeToolbarCommand } from './command-palette/customizeToolbarCommand';
import { AppearanceShortcuts } from './command-palette/AppearanceShortcuts';
import { hotkeyHelpCommand } from './command-palette/hotkeyHelpCommand';
import { mapTourCommand } from './command-palette/mapTourCommand';
import { SettingsService } from '../../services/SettingsService';
import { useDicePreviewWarmUp } from '../hooks/useDicePreviews';
import { docsCommand } from './command-palette/docsCommand';
import { armariumCommand } from './command-palette/armariumCommand';
import { sidekickCommand } from './command-palette/sidekickCommand';
import { openSidekick, sidekickAvailable } from '../../online/gmScreen/openSidekick';
import { isSettingsPanelId, type CommandOption, type SettingsPanelId } from './command-palette/types';
import { t, tPointer } from '../../i18n';
import { showNotice } from '../../ui/notice';

/** Where the palette stands, and the width of the frame it stands in (its centre is the settings pages' centre). */
type PalettePlace = PalettePosition & { frameWidth: number };

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  toolbarRef?: React.RefObject<HTMLDivElement | null>;
  /** Starts the toolbar editor; given only where the GM may customize the toolbar. Told whether the keyboard chose it. */
  onCustomizeToolbar?: (byKeyboard: boolean) => void;
}

const DEFAULT_PALETTE_WIDTH = 600;

// The palette opens by hotkey many times per session, so it rises out of the
// toolbar quickly and over a short distance, and leaves quicker still. Full
// transform strings keep the animation on the compositor thread.
const overlayVariants = {
  open: { pointerEvents: 'auto' as const },
  // Clicks go through to the map while the palette is leaving.
  closed: { pointerEvents: 'none' as const, transition: { when: 'afterChildren' as const } },
};

const paletteVariants = {
  closed: { opacity: 0, transform: 'translateY(6px) scale(0.97)', transition: { duration: 0.11, ease: EASE_OUT } },
  open: { opacity: 1, transform: 'translateY(0px) scale(1)', transition: { duration: 0.16, ease: EASE_OUT } },
};

const SETTINGS_PANEL_META: Record<SettingsPanelId, { title: string; icon: React.ReactNode }> = {
  'scene-snapshots': { title: t('palette.panel.snapshots'), icon: <History /> },
  'scene-levels': { title: t('palette.panel.levels'), icon: <Layers /> },
  'grid-settings': { title: t('palette.panel.grid'), icon: <Grid /> },
  'token-settings': { title: t('palette.panel.tokens'), icon: <Users /> },
  'widget-settings': { title: t('palette.panel.widgets'), icon: <Palette /> },
  'local-player-view-settings': { title: t('palette.panel.playerView'), icon: <MonitorUp /> },
  'dice-settings': { title: t('diceSettings.title'), icon: <Dices /> },
  'experimental-features': { title: t('palette.panel.experimental'), icon: <FlaskConical /> },
  'graphics-settings': { title: t('graphics.title'), icon: <Gauge /> },
  'appearance': { title: t('appearance.title'), icon: <Paintbrush /> },
  'lighting-settings': { title: t('sceneLight.settings'), icon: <SunMoon /> },
};

export function CommandPalette({ isOpen, onClose, toolbarRef, onCustomizeToolbar }: CommandPaletteProps): React.ReactElement | null {
  const hotkeyLabel = useHotkeyLabels();
  const store = useViewStoreHook();
  const setActiveTool = useAtlasStore(state => state.setActiveTool);
  const ui = useAtlasUI();
  const { app, view } = ui;
  useDicePreviewWarmUp(app ?? undefined, isOpen);
  const isWindowFrozen = useStore(playerWindowStore, (s) => s.isFrozen);
  const isTablePaused = useStore(tableControlsStore, (s) => s.paused);
  const isPlayerWindowFrozen = isWindowFrozen || isTablePaused;
  const isPlayerMode = view?.isInPlayerMode?.() ?? false;
  const setPlayerMode = (mode: boolean): void => view?.setPlayerMode?.(mode);

  const widgetSettings = useAtlasStore(state => state.widgetSettings);
  const setWidgetSettings = useAtlasStore(state => state.setWidgetSettings);
  const updateWidget = useAtlasStore(state => state.updateWidget);
  const addWidget = useAtlasStore(state => state.addWidget);
  const removeWidget = useAtlasStore(state => state.removeWidget);
  const initiativeTrackerOpen = useAtlasStore(state => state.initiativeTrackerOpen);
  const setInitiativeTrackerOpen = useAtlasStore(state => state.setInitiativeTrackerOpen);
  const setDiceLogOpen = useAtlasStore(state => state.setDiceLogOpen);
  const setLootRollerOpen = useAtlasStore(state => state.setLootRollerOpen);
  const setHotkeyHelpOpen = useAtlasStore(state => state.setHotkeyHelpOpen);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState("all");
  const [focusedOptionIndex, setFocusedOptionIndex] = useState<number>(-1);
  const [lastInteractionType, setLastInteractionType] = useState<'mouse' | 'keyboard'>('keyboard');
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const [submenuOptions, setSubmenuOptions] = useState<CommandOption[]>([]);
  const [isTemporarilyHidden, setIsTemporarilyHidden] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const optionsContainerRef = useRef<HTMLDivElement>(null);
  // Set while Enter runs the focused option, so an action knows the keyboard chose it.
  const choosingByKeyboard = useRef(false);

  // Grid settings local state
  const gridState = view?.atlasStore?.getState()?.grid;
  const [localOpacity, setLocalOpacity] = useState(gridState?.opacity ?? 0.5);
  const [localLineWidth, setLocalLineWidth] = useState(gridState?.lineWidth ?? 1);
  const [localGridVisible, setLocalGridVisible] = useState(gridState?.visible ?? true);
  const [localSnapToGrid, setLocalSnapToGrid] = useState(gridState?.snapToGrid ?? true);

  // Sync local state with grid state
  useEffect(() => {
    if (gridState?.opacity !== undefined) {
      setLocalOpacity(gridState.opacity);
    }
  }, [gridState?.opacity]);

  useEffect(() => {
    if (gridState?.lineWidth !== undefined) {
      setLocalLineWidth(gridState.lineWidth);
    }
  }, [gridState?.lineWidth]);

  useEffect(() => {
    if (gridState?.visible !== undefined) {
      setLocalGridVisible(gridState.visible);
    }
  }, [gridState?.visible]);

  useEffect(() => {
    if (gridState?.snapToGrid !== undefined) {
      setLocalSnapToGrid(gridState.snapToGrid);
    }
  }, [gridState?.snapToGrid]);

  // Create debounced update functions
  const debouncedOpacityUpdate = useMemo(
    () => debounce((opacity: number) => {
      if (view?.atlasStore) {
        const currentGrid = view.atlasStore.getState().grid;
        if (!currentGrid) return;
        view.atlasStore.getState().setGrid({
          ...currentGrid,
          opacity
        });
      }
    }, 100),
    [view?.atlasStore]
  );

  const debouncedLineWidthUpdate = useMemo(
    () => debounce((lineWidth: number) => {
      if (view?.atlasStore) {
        const currentGrid = view.atlasStore.getState().grid;
        if (!currentGrid) return;
        view.atlasStore.getState().setGrid({
          ...currentGrid,
          lineWidth
        });
      }
    }, 100),
    [view?.atlasStore]
  );

  // Position starts as null so the first paint already sits at the measured spot
  const [position, setPosition] = useState<PalettePlace | null>(null);
  // A finger opens the palette at the top of the view and types only once it taps the field.
  const atTop = useCoarsePointer();
  const [hasCalculatedInitialPosition, setHasCalculatedInitialPosition] = useState(false);

  // Get sorted widgets for individual widget controls - memoized to prevent unnecessary re-renders
  const sortedWidgets = useMemo(() => {
    return widgetSettings?.widgets
      ? Object.values(widgetSettings.widgets).sort((a, b) => a.order - b.order)
      : [];
  }, [widgetSettings?.widgets]);

  // Command options for Atlas VTT
  const commandOptions: CommandOption[] = [
    // Tool commands
    {
      id: "move-tool",
      icon: <Hand />,
      label: t('palette.moveTool'),
      shortcut: hotkeyLabel('move'),
      section: "tools",
      action: () => {
        setActiveTool("move");
        onClose();
      },
    },
    {
      id: "fog-tool",
      icon: <Cloud />,
      label: t('palette.fogTool'),
      shortcut: hotkeyLabel('fog'),
      section: "tools",
      action: () => {
        setActiveTool("fog");
        onClose();
      },
    },
    {
      id: "measure-tool",
      icon: <Ruler />,
      label: t('palette.measureTool'),
      shortcut: hotkeyLabel('measure'),
      section: "tools",
      action: () => {
        setActiveTool("measure");
        onClose();
      },
    },
    {
      id: "note-pin-tool",
      icon: <MapPin />,
      label: t('palette.notePinTool'),
      shortcut: hotkeyLabel('pin'),
      section: "tools",
      action: () => {
        setActiveTool("note-pin");
        onClose();
      },
    },
    {
      id: "open-scene-browser",
      icon: <FolderOpen />,
      label: t('palette.openSceneBrowser'),
      keywords: ["scenes", "scene browser", "maps", "tokens", "library", "toggle"],
      section: "tools",
      action: () => {
        onClose();
        view?.openSceneBrowser();
      },
    },
    {
      id: "open-dm-screen",
      icon: <LayoutDashboard />,
      label: t('palette.openDMScreen'),
      keywords: ["dm", "screen"],
      shortcut: hotkeyLabel('dashboard'),
      section: "tools",
      action: () => {
        onClose();
        store.getState().setDMScreenPage("statblocks");
        store.getState().setDMScreenOpen(true);
      },
    },
    {
      id: "open-sound-page",
      icon: <BoomBox />,
      label: t('palette.openSoundPage'),
      keywords: ["sound", "audio", "music", "ambience"],
      shortcut: hotkeyLabel('soundPage'),
      section: "tools",
      action: () => {
        onClose();
        store.getState().setDMScreenPage("sound");
        store.getState().setDMScreenOpen(true);
      },
    },
    {
      id: "scene-snapshots",
      icon: <History />,
      label: t('palette.sceneSnapshots'),
      keywords: ["save", "restore", "reset", "encounter", "state"],
      section: "tools",
      hasSubmenu: true,
      submenu: [],
    },
    {
      id: "scene-levels",
      icon: <Layers />,
      label: t('palette.sceneLevels'),
      keywords: ["floors", "storeys", "stories", "upstairs", "basement", "elevation"],
      section: "tools",
      hasSubmenu: true,
      submenu: [],
    },
    ...((store.getState().levels?.length ?? 0) > 1 ? [{
      id: "position-floor",
      icon: <Move />,
      label: t('palette.positionFloor'),
      keywords: ["align", "offset", "line up", "basement", "stairs", "move", "level", "floor"],
      section: "tools" as const,
      action: () => {
        onClose();
        const levelId = viewedLevelId(store.getState());
        if (levelId) startFloorPositioning(store, levelId);
      },
    }] : []),
    {
      id: "replace-map-image",
      icon: <Replace />,
      label: t('palette.replaceMapImage'),
      keywords: ["swap", "gridless", "gridded", "video", "animated", "background"],
      section: "tools",
      action: () => {
        onClose();
        const state = store.getState();
        const levelId = viewedLevelId(state);
        pickMapImage(ui, store, { title: t('levels.pickReplacement') }, (path) => {
          if (path) runInBackground(replaceMapImage(app, store, levelId, path), 'Replacing the map image');
        });
      },
    },
    {
      id: "open-dice-log",
      icon: <Dices />,
      label: t('palette.openDiceLog'),
      keywords: ["roll history", "dice log", "toggle"],
      shortcut: hotkeyLabel('diceLog'),
      section: "tools",
      action: () => {
        setDiceLogOpen(true);
        onClose();
      },
    },
    {
      id: "open-loot-roller",
      icon: <CoinIcon />,
      label: t('palette.openLootRoller'),
      keywords: ["loot", "treasure", "items", "roll", "base", "toggle"],
      shortcut: hotkeyLabel('lootRoller'),
      section: "tools",
      action: () => {
        setLootRollerOpen(true);
        onClose();
      },
    },
    hotkeyHelpCommand(() => setHotkeyHelpOpen(true), onClose, hotkeyLabel('help')),
    mapTourCommand(() => SettingsService.forApp(app)?.replayTutorial('map'), onClose),
    // Mode commands
    {
      id: "toggle-player-mode",
      icon: isPlayerMode ? <EyeOff /> : <Eye />,
      label: isPlayerMode ? t('palette.exitPlayerMode') : t('palette.enterPlayerMode'),
      section: "mode",
      action: () => {
        setPlayerMode(!isPlayerMode);
        onClose();
      },
      isToggle: true,
      isActive: isPlayerMode,
    },
    // The player window needs a second window: desktop only
    ...desktopOnly<CommandOption>({
      id: "freeze-player-camera",
      icon: <Pause />,
      label: t('palette.freezePlayerCamera'),
      section: "mode",
      action: () => {
        if (PlayerWindowService.getInstance()?.isWindowOpen() || tableControlsStore.getState().online) {
          toggleTablePause();
        } else {
          showNotice(t('palette.noPlayerWindow'));
        }
      },
      isToggle: true,
      isActive: isPlayerWindowFrozen,
    },
    {
      id: "open-player-window",
      icon: <AppWindow />,
      label: t('palette.openPlayerWindow'),
      section: "mode",
      action: () => {
        void openPlayerWindow(app);
        onClose();
      },
    },
    {
      id: "show-map-in-player-window",
      icon: <MonitorPlay />,
      label: t('palette.showMapInPlayerWindow'),
      section: "mode",
      action: () => {
        void presentActiveTab(app, { openWindow: true });
        onClose();
      },
    }),
    // Presents the map: in the player window on desktop, on this device (Table mode) or at the online table on mobile
    {
      id: "transfer-player-view",
      icon: <MonitorUp />,
      label: t('palette.sendMapToPlayerView'),
      section: "mode",
      action: () => {
        void presentActiveTab(app);
        onClose();
      },
    },
    // This view as the players' picture, under a finger: a desktop with a mouse has the player window, and Obsidian's command for Table mode
    ...(view && (atTop || !isDesktopApp()) ? [{
      id: "table-mode",
      icon: <Tablet />,
      label: t('table.mode'),
      section: "mode",
      action: () => {
        onClose();
        toggleTableMode(view);
      },
    } satisfies CommandOption] : []),
    // Settings
    {
      id: "grid-settings",
      icon: <Settings />,
      label: t('palette.gridSettings'),
      section: "settings",
      hasSubmenu: true,
      submenu: [
        {
          id: "grid-all-settings",
          icon: null,
          label: t('palette.gridAppearance'),
          section: "grid",
          hasSubmenu: false,
        },
      ],
    },
    {
      id: "token-settings",
      icon: <Settings />,
      label: t('palette.tokenSettings'),
      section: "settings",
      hasSubmenu: true,
      submenu: [
        {
          id: "token-all-settings",
          icon: null,
          label: t('palette.tokenAppearance'),
          section: "tokens",
          hasSubmenu: false,
        },
      ],
    },
    {
      id: "widget-settings",
      icon: <Settings />,
      label: t('palette.widgetSettings'),
      section: "settings",
      hasSubmenu: true,
      submenu: [
      ],
    },
    {
      id: "local-player-view-settings",
      icon: <UserCheck />,
      label: t('palette.playerViewSettings'),
      section: "settings",
      keywords: ["players", "player window", "online", "cursors", "draw", "4k", "tv", "nameplates", "resources", "widgets", "initiative", "dice"],
      hasSubmenu: true,
      submenu: [
        {
          id: "local-player-view-all-settings",
          icon: null,
          label: t('palette.playerDashboard'),
          section: "local-player-view",
          hasSubmenu: false,
        },
      ],
    },
    {
      id: "dice-settings",
      icon: <Dices />,
      label: t('diceSettings.command'),
      keywords: ["roll", "3d", "speed", "fast", "result card", "toast"],
      section: "settings",
      hasSubmenu: true,
      submenu: [
        {
          id: "dice-all-settings",
          icon: null,
          label: t('diceSettings.display'),
          section: "dice",
          hasSubmenu: false,
        },
      ],
    },
    {
      id: "lighting-settings",
      icon: <SunMoon />,
      label: t('sceneLight.settings'),
      keywords: ["lighting", "light", "vision", "sight", "explored", "memory", "fog of war", "darkvision", "dark", "tint"],
      section: "settings",
      hasSubmenu: true,
      submenu: [
        {
          id: "lighting-all-settings",
          icon: null,
          label: t('sceneLight.settingsHint'),
          section: "lighting",
          hasSubmenu: false,
        },
      ],
    },
    {
      id: "graphics-settings",
      icon: <Gauge />,
      label: t('graphics.command'),
      keywords: ["graphics", "quality", "performance", "lighting", "gpu", "battery", "fps", "bounce", "flicker", "saver", "balanced"],
      section: "settings",
      hasSubmenu: true,
      submenu: [
        {
          id: "graphics-all-settings",
          icon: null,
          label: t('graphics.commandHint'),
          section: "graphics",
          hasSubmenu: false,
        },
      ],
    },
    {
      id: "appearance",
      icon: <Paintbrush />,
      label: t('appearance.title'),
      keywords: ["theme", "look", "style", "sci-fi", "scifi", "mediaeval", "medieval", "fantasy", "modern", "accent", "colour", "color"],
      section: "settings",
      hasSubmenu: true,
      submenu: [
        {
          id: "appearance-look",
          icon: null,
          label: t('appearance.commandHint'),
          section: "appearance",
          hasSubmenu: false,
        },
      ],
    },
    ...(EXPERIMENTAL_SWITCHES.length > 0 ? [{
      id: "experimental-features",
      icon: <FlaskConical />,
      label: t('settings.experimental.heading'),
      keywords: ["beta", "feature", "dynamic lighting", "walls", "lights", "vision"],
      section: "settings" as const,
      hasSubmenu: true,
      submenu: [
        {
          id: "experimental-all-features",
          icon: null,
          label: t('palette.experimentalLighting'),
          section: "experimental",
          hasSubmenu: false,
        },
      ],
    }] : []),
    ...(onCustomizeToolbar ? [customizeToolbarCommand(() => onCustomizeToolbar(choosingByKeyboard.current), onClose)] : []),
    docsCommand(() => store.getState().setDocsOpen(true), onClose),
    armariumCommand(() => store.getState().openArmarium(), onClose),
    ...(sidekickAvailable() ? [sidekickCommand(() => openSidekick(store), onClose)] : []),
  ];

  // Derive rows from current state so open-menu toggles stay in sync.
  const showingSubmenu = !!activeSubmenu && submenuOptions.length > 0;
  const filteredOptions = searchOptions(
    (showingSubmenu ? submenuOptions : commandOptions).filter((option) => showingSubmenu || activeTab === "all" || option.section === activeTab),
    searchQuery,
  );

  // Tab order for forward and backward keyboard cycling
  const tabs = [
    { id: "all", label: t('palette.tab.all') },
    { id: "tools", label: t('palette.tab.tools') },
    { id: "mode", label: t('palette.tab.mode') },
    { id: "settings", label: t('palette.tab.settings') },
  ];

  // Obsidian sets `contain: strict` on `.workspace-leaf`, which makes the leaf the
  // containing block of our fixed overlay. Viewport coordinates from the toolbar are
  // therefore converted into the overlay's frame before being applied.
  const updatePosition = useCallback((): void => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const frame = overlay.getBoundingClientRect();
    const toolbar = toolbarRef?.current;
    const aboveToolbar: PalettePosition = toolbar
      ? placePalette(restingToolbarBox(toolbar), frame, toolbarWillBeHidden(toolbar))
      : { width: DEFAULT_PALETTE_WIDTH, left: (frame.width - DEFAULT_PALETTE_WIDTH) / 2, bottom: 100, reserved: 100 };
    const placed = atTop ? placePaletteAtTop(aboveToolbar, frame, visibleViewport(overlay.win).bottom) : aboveToolbar;
    setPosition({ ...placed, frameWidth: frame.width });
  }, [toolbarRef, atTop]);

  // Measure before the first paint so the palette never flashes at a stale spot
  // The position is kept after closing so the palette leaves from where it was.
  useLayoutEffect(() => {
    if (isOpen) {
      updatePosition();
      const win = overlayRef.current?.ownerDocument.defaultView;
      if (!win) return;
      const timeout = win.setTimeout(() => setHasCalculatedInitialPosition(true), 50);
      return () => win.clearTimeout(timeout);
    } else {
      setHasCalculatedInitialPosition(false);
    }
  }, [isOpen, updatePosition]);

  // Reset search and tab when opening
  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery("");
    setActiveTab("all");
    // A page asked for with the opening (a menu's "Graphics settings…" row) is opened in place of the list.
    const page = store.getState().commandPalettePage;
    setActiveSubmenu(isSettingsPanelId(page) ? page : null);
    setSubmenuOptions([]);
    setIsTemporarilyHidden(false);
    if (filteredOptions.length > 0) {
      setFocusedOptionIndex(0);
    }
  }, [isOpen]);

  // React to grid alignment open/close via store
  const isGridAlignmentOpen = useAtlasStore(s => s.isGridAlignmentOpen);
  useEffect(() => {
    if (isGridAlignmentOpen && isOpen && activeSubmenu === 'grid-settings') {
      setIsTemporarilyHidden(true);
    } else if (!isGridAlignmentOpen) {
      setIsTemporarilyHidden(false);
    }
  }, [isGridAlignmentOpen, isOpen, activeSubmenu]);

  // Track previous values to detect what changed
  const prevActiveTabRef = useRef(activeTab);

  // Preserve keyboard focus when a toggle changes; reset it when filtering.
  useEffect(() => {
    const tabChanged = prevActiveTabRef.current !== activeTab;
    prevActiveTabRef.current = activeTab;

    if (filteredOptions.length === 0 || searchQuery || (!showingSubmenu && tabChanged)) {
      setFocusedOptionIndex(filteredOptions.length > 0 ? 0 : -1);
    }
  }, [searchQuery, activeTab, activeSubmenu, submenuOptions, showingSubmenu, filteredOptions.length]);

  // Every delayed focus attempt belongs to this opening and its own window. Coming back from a
  // page, the list's new field takes the keys again (a leaving list's field is inert).
  useEffect(() => {
    const input = inputRef.current;
    const win = input?.ownerDocument.defaultView;
    if (!isOpen || isTemporarilyHidden || atTop || !input || !win) return;
    const timers: number[] = [];
    const focusInput = (): void => {
      // Without scrolling: the palette is still moving into place, and a focus that scrolled to it
      // scrolled Obsidian's containers around the view, shifting the whole map aside.
      input.focus({ preventScroll: true });
      timers.push(win.setTimeout(() => {
        if (input.ownerDocument.activeElement !== input) input.focus({ preventScroll: true });
      }, 10));
    };
    focusInput();
    const frame = win.requestAnimationFrame(focusInput);
    timers.push(win.setTimeout(focusInput, 50));
    return () => {
      win.cancelAnimationFrame(frame);
      timers.forEach(timer => win.clearTimeout(timer));
    };
  }, [isOpen, isTemporarilyHidden, atTop, activeSubmenu]);

  const clearSearch = (): void => {
    setSearchQuery("");
    setActiveTab("all");
    inputRef.current?.focus({ preventScroll: true });
  };

  // Handle entering submenu
  const enterSubmenu = (option: CommandOption): void => {
    if (option.hasSubmenu && option.submenu) {
      setActiveSubmenu(option.id);
      setSubmenuOptions(option.submenu);
      setSearchQuery("");
      setFocusedOptionIndex(0);
    }
  };

  // Handle exiting submenu
  const exitSubmenu = (): void => {
    setActiveSubmenu(null);
    setSubmenuOptions([]);
    setSearchQuery("");
    setFocusedOptionIndex(0);
  };

  // Handle keyboard navigation
  useEffect(() => {
    const doc = overlayRef.current?.doc ?? activeDocument;
    const handleKeyDown = (e: KeyboardEvent): void => {
      // The map picker a page opened over the palette (`pickMapImage`) takes every key, Escape first, while it stands.
      if (!isOpen || doc.querySelector('.atlas-onboarding-overlay, .atlas-map-picker-container')) return;
      // Keys pressed in a dialog or context menu opened from a page belong to it.
      if ((e.target as Element | null)?.closest?.('.atlas-text-dialog-backdrop, .atlas-ctx-menu')) return;
      if (!isShortcutScopeActive(containerRef.current, view?.viewId)) return;

      // In settings modes, only handle Escape and Cmd+K for closing
      if (isSettingsPanelId(activeSubmenu)) {
        if (e.key === "Escape" || (e.metaKey && e.key === "k")) {
          e.preventDefault();
          exitSubmenu();
        }
        return; // No other keyboard navigation in settings modes
      }

      // Handle Cmd+K to close the command palette
      if (e.metaKey && e.key === "k") {
        e.preventDefault();
        onClose();
        return;
      }

      switch (e.key) {
        case "Escape":
          e.preventDefault();
          if (activeSubmenu) {
            exitSubmenu();
          } else if (searchQuery) {
            clearSearch();
          } else {
            onClose();
          }
          break;
        case "ArrowLeft":
          if (activeSubmenu) {
            e.preventDefault();
            exitSubmenu();
          }
          break;
        case "ArrowRight":
          if (focusedOptionIndex >= 0 && focusedOptionIndex < filteredOptions.length) {
            const option = filteredOptions[focusedOptionIndex]!;
            if (option.hasSubmenu) {
              e.preventDefault();
              enterSubmenu(option);
            }
          }
          break;
        case "Tab":
          e.preventDefault();
          setLastInteractionType('keyboard');
          setActiveTab((prev) => {
            const index = tabs.findIndex(tab => tab.id === prev);
            const direction = e.shiftKey ? -1 : 1;
            return tabs[(index + direction + tabs.length) % tabs.length]!.id;
          });
          break;
        case "ArrowDown":
          e.preventDefault();
          setLastInteractionType('keyboard');
          setFocusedOptionIndex((prev) =>
            prev >= filteredOptions.length - 1 ? 0 : prev + 1
          );
          break;
        case "ArrowUp":
          e.preventDefault();
          setLastInteractionType('keyboard');
          setFocusedOptionIndex((prev) =>
            prev <= 0 ? filteredOptions.length - 1 : prev - 1
          );
          break;
        case "Enter":
          if (focusedOptionIndex >= 0 && focusedOptionIndex < filteredOptions.length) {
            const option = filteredOptions[focusedOptionIndex]!;
            // A dialog the action opens takes focus before the key's default runs,
            // which would then press the dialog's first button (its Close).
            e.preventDefault();
            if (option.hasSubmenu) {
              enterSubmenu(option);
            } else if (option.action) {
              choosingByKeyboard.current = true;
              try {
                option.action();
              } finally {
                choosingByKeyboard.current = false;
              }
            }
          }
          break;
      }
    };

    doc.addEventListener("keydown", handleKeyDown);
    return () => {
      doc.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose, filteredOptions, focusedOptionIndex, searchQuery, tabs]);

  // Scroll the focused option into view within the list alone: `scrollIntoView` also scrolled
  // Obsidian's containers around the map while the palette rose into place, shifting the map aside.
  useEffect(() => {
    const list = optionsContainerRef.current;
    const option = focusedOptionIndex >= 0 ? list?.querySelectorAll(".atlas-command-item")[focusedOptionIndex] : undefined;
    if (list && option) scrollWithin(list, option, 'nearest');
  }, [focusedOptionIndex]);

  // Close on click outside
  useEffect(() => {
    if (!isOpen || isTemporarilyHidden) return;

    const isOutsidePress = (target: Element | null): boolean => {
      if (target?.closest?.('.atlas-onboarding-overlay')) return false;
      // Dialogs opened from a page (naming or deleting a snapshot) and the map picker sit outside the palette.
      if (target?.closest?.('.atlas-text-dialog-backdrop, .atlas-map-picker-container')) return false;

      // Don't close if clicking on Obsidian menu elements
      if (target?.closest?.('.menu') ||
          target?.closest?.('.obsidian-menu') ||
          target?.closest?.('[class*="menu"]') ||
          target?.classList?.contains('menu-item') ||
          target?.classList?.contains('clickable-icon') ||
          // Check if target is within any dropdown that might be open
          target?.closest?.('.atlas-obsidian-menu-dropdown')) {
        return false;
      }

      // Allow interaction with grid settings without closing
      if (activeSubmenu === 'grid-settings' &&
          (target?.closest?.('.atlas-command-palette-grid-settings') ||
           target?.closest?.('[role="slider"]') ||
           target?.closest?.('.atlas-command-palette-custom-content'))) {
        return false;
      }

      return !!containerRef.current && !containerRef.current.contains(target) &&
        !!toolbarRef?.current && !toolbarRef.current.contains(target);
    };

    const timers = new Set<number>();
    const handleMouseDown = (e: MouseEvent): void => {
      // Decided at the press: by the time the close runs, the click may already have
      // replaced the pressed entry (one that opens a page), which then lies in no container.
      if (!isOutsidePress(e.target as Element | null)) return;
      // A small delay lets dropdown menus handle their events first.
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        onClose();
      }, 10);
      timers.add(timer);
    };

    const doc = overlayRef.current?.doc ?? activeDocument;
    doc.addEventListener("pointerdown", handleMouseDown);
    return () => {
      doc.removeEventListener("pointerdown", handleMouseDown);
      timers.forEach(timer => window.clearTimeout(timer));
    };
  }, [isOpen, isTemporarilyHidden, onClose, toolbarRef, activeSubmenu]);

  // Update position on resize
  useEffect(() => {
    if (!isOpen || isTemporarilyHidden) return;

    const handleResize = (): void => updatePosition();
    const handleScroll = (): void => updatePosition();

    // Only call updatePosition if we haven't calculated initial position yet
    if (!hasCalculatedInitialPosition) {
      updatePosition();
    }

    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll);

    const positionInterval = window.setInterval(updatePosition, 200);
    // The toolbar starting to show or hide moves the palette now, not at the next poll.
    const toolbar = toolbarRef?.current;
    const watch = new MutationObserver(updatePosition);
    if (toolbar) {
      watch.observe(toolbar, { attributes: true, attributeFilter: ['data-near', 'data-peek'] });
      const ui = toolbar.closest('.atlas-ui');
      if (ui) watch.observe(ui, { attributes: true, attributeFilter: ['data-chrome-auto-hide'] });
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll);
      window.clearInterval(positionInterval);
      watch.disconnect();
    };
  }, [isOpen, isTemporarilyHidden, toolbarRef, hasCalculatedInitialPosition, updatePosition]);

  // Add mouse move handler to detect when user switches to mouse
  const handleMouseMove = useCallback((): void => {
    if (lastInteractionType !== 'mouse') {
      setLastInteractionType('mouse');
    }
  }, [lastInteractionType]);

  const activePanel: SettingsPanelId | null = isSettingsPanelId(activeSubmenu) ? activeSubmenu : null;

  // The list stands above the toolbar, a page at the frame's centre. The anchor moves between the
  // two on the surface's spring, and follows the toolbar and the frame at once otherwise, as it
  // does while the palette opens (straight into a page, too).
  const anchorShift = useMotionValue(0);
  const shiftedFor = useRef<string | null>(null);
  const pageKey = activePanel ?? 'list';
  const shift = position && !activePanel ? position.left + (position.width - position.frameWidth) / 2 : 0;
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    const morph = hasCalculatedInitialPosition && shiftedFor.current !== pageKey && !!overlay && !prefersReducedMotion(overlay);
    shiftedFor.current = pageKey;
    if (morph) animate(anchorShift, shift, PALETTE_MORPH);
    else anchorShift.jump(shift);
  }, [anchorShift, shift, pageKey, hasCalculatedInitialPosition]);

  // The toolbar showing or hiding (Show toolbar on hover) gives the palette a new place: it stands there at once and
  // is lifted back from where it stood, gliding on the surface's spring as the toolbar starts to move.
  const anchorLift = useMotionValue(0);
  const liftedFrom = useRef<number | null>(null);
  const bottom = position?.top === undefined ? position?.bottom : undefined;
  useLayoutEffect(() => {
    const from = liftedFrom.current;
    liftedFrom.current = bottom ?? null;
    const overlay = overlayRef.current;
    const toolbar = toolbarRef?.current;
    if (bottom === undefined || from === null || from === bottom || !hasCalculatedInitialPosition || !overlay || prefersReducedMotion(overlay)) return;
    anchorLift.jump(anchorLift.get() + bottom - from);
    animate(anchorLift, 0, { ...PALETTE_MORPH, delay: toolbar ? toolbarMoveDelay(toolbar) : 0 });
  }, [anchorLift, bottom, hasCalculatedInitialPosition, toolbarRef]);

  const sections = [
    { id: 'tools', title: t('palette.tab.tools') },
    { id: 'mode', title: t('palette.tab.mode') },
    { id: 'settings', title: t('palette.tab.settings') },
  ].map((section) => ({
    ...section,
    options: filteredOptions.filter((option) => option.section === section.id),
  }))
    // In the order the results hold them: the section of the best match first
    .sort((a, b) => filteredOptions.indexOf(a.options[0]!) - filteredOptions.indexOf(b.options[0]!));

  // Render command item wrapper that handles submenu clicks
  const renderCommandItem = (option: CommandOption): React.ReactElement => {
    // Find the actual index of this option in filteredOptions
    const globalIndex = filteredOptions.findIndex(opt => opt.id === option.id);
    return (
      <div
        key={option.id}
        onClick={() => option.hasSubmenu && enterSubmenu(option)}
      >
        <CommandItem
          option={option}
          isFocused={focusedOptionIndex === globalIndex}
          onMouseEnter={() => setFocusedOptionIndex(globalIndex)}
        />
      </div>
    );
  };

  const renderSettingsPanel = (panel: SettingsPanelId): React.ReactElement => {
    switch (panel) {
      case 'scene-snapshots':
        return <SceneSnapshotsPanel onRestore={onClose} />;
      case 'scene-levels':
        return <SceneLevelsPanel />;
      case 'grid-settings':
        return (
          <GridSettingsPanel
            view={view}
            localOpacity={localOpacity}
            setLocalOpacity={setLocalOpacity}
            localLineWidth={localLineWidth}
            setLocalLineWidth={setLocalLineWidth}
            localGridVisible={localGridVisible}
            setLocalGridVisible={setLocalGridVisible}
            localSnapToGrid={localSnapToGrid}
            setLocalSnapToGrid={setLocalSnapToGrid}
            debouncedOpacityUpdate={debouncedOpacityUpdate}
            debouncedLineWidthUpdate={debouncedLineWidthUpdate}
          />
        );
      case 'token-settings':
        return <TokenSettingsPanel view={view} />;
      case 'widget-settings':
        return (
          <WidgetSettingsPanel
            widgetSettings={widgetSettings}
            setWidgetSettings={setWidgetSettings}
            updateWidget={updateWidget}
            addWidget={addWidget}
            removeWidget={removeWidget}
            sortedWidgets={sortedWidgets}
            initiativeTrackerOpen={initiativeTrackerOpen}
            setInitiativeTrackerOpen={setInitiativeTrackerOpen}
          />
        );
      case 'local-player-view-settings':
        return <PlayerViewSettingsPanel />;
      case 'dice-settings':
        return <DiceSettingsPanel />;
      case 'experimental-features':
        return <ExperimentalFeaturesPanel />;
      case 'graphics-settings':
        return <GraphicsPanel />;
      case 'appearance':
        return <AppearancePanel />;
      case 'lighting-settings':
        return <LightingSettingsPanel />;
    }
  };

  // The anchor stands at the frame's centre and is shifted onto the list's place above the
  // toolbar; a settings page stands at the centre. The window inside carries the open / close
  // animation, the surface the size of the page it shows.
  const anchorStyle: Record<string, string> = {};
  if (position) {
    if (position.top === undefined) anchorStyle.bottom = `${position.bottom}px`;
    else anchorStyle.top = `${position.top}px`;
    anchorStyle['--atlas-palette-bottom'] = `${position.reserved}px`;
  }

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="command-palette"
            ref={overlayRef}
            className="atlas-vtt-plugin atlas-vtt-root atlas-command-palette-overlay"
            variants={overlayVariants}
            initial="closed"
            animate="open"
            exit="closed"
          >
            {!isTemporarilyHidden && position && <Tutorial id="palette" steps={[
              { title: t('palette.tour.findTitle'), body: t('palette.tour.findBody'), selector: '.atlas-command-palette-search' },
              { title: t('palette.tour.ownTitle'), body: tPointer('palette.tour.ownBody', { key: hotkeyLabel('help') }), selector: '.atlas-command-palette-tabs' },
            ]} />}
            <div className="atlas-command-palette-backdrop" onClick={onClose} />

            <motion.div
              className={cn(
                'atlas-command-palette-anchor',
                position?.top !== undefined && 'atlas-command-palette-anchor--top',
                (isTemporarilyHidden || !position) && 'atlas-command-palette-anchor--hidden',
              )}
              style={{ ...anchorStyle, x: anchorShift, y: anchorLift }}
            >
              <motion.div className="atlas-command-palette-window" variants={paletteVariants}>
                <PaletteSurface depth={activePanel ? 1 : -1} surfaceRef={containerRef}>
                  <PalettePage
                    key={pageKey}
                    className={cn(
                      'atlas-command-palette-container',
                      activePanel && 'atlas-command-palette-container--expanded',
                      activePanel && `atlas-command-palette-container--${activePanel}`,
                    )}
                    width={activePanel ? undefined : position?.width}
                  >
                    {activePanel ? (
                      <SettingsPanelHeader
                        icon={SETTINGS_PANEL_META[activePanel].icon}
                        title={SETTINGS_PANEL_META[activePanel].title}
                        onBack={exitSubmenu}
                        actions={
                          activePanel === 'grid-settings' ? (
                            <Button variant="secondary" size="sm" onClick={() => store.getState().setGridAlignmentOpen(true)}>
                              <Move />
                              {t('palette.enterAlignment')}
                            </Button>
                          ) : activePanel === 'appearance' ? (
                            <AppearanceShortcuts
                              onCustomizeToolbar={onCustomizeToolbar && (() => {
                                onCustomizeToolbar(choosingByKeyboard.current);
                                onClose();
                              })}
                              onDiceSettings={() => setActiveSubmenu('dice-settings')}
                            />
                          ) : activePanel === 'lighting-settings' ? (
                            // How much the picture may cost this device is the Graphics page's.
                            <Button variant="ghost" size="sm" onClick={() => setActiveSubmenu('graphics-settings')}>
                              <Gauge />
                              {t('graphics.command')}
                            </Button>
                          ) : undefined
                        }
                      />
                    ) : (
                      <>
                        <div className="atlas-command-palette-search">
                          <div className="atlas-command-palette-search-inner">
                            <Search className="atlas-command-palette-search-icon" />
                            <input
                              ref={inputRef}
                              type="text"
                              placeholder={t('palette.searchPlaceholder')}
                              className="atlas-command-palette-input"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              tabIndex={0}
                              autoComplete="off"
                              spellCheck={false}
                            />
                            {searchQuery && (
                              <CloseButton placement="inline" onClick={clearSearch} aria-label={t('common.clearSearch')} />
                            )}
                          </div>
                        </div>

                        <div className="atlas-command-palette-tabs">
                          {tabs.map((tab) => (
                            <Button
                              key={tab.id}
                              variant="ghost"
                              size="sm"
                              className={cn(
                                'atlas-command-palette-tab',
                                activeTab === tab.id && 'atlas-active',
                              )}
                              onClick={() => setActiveTab(tab.id)}
                            >
                              <span className="atlas-command-palette-tab-label">{tab.label}</span>
                            </Button>
                          ))}
                        </div>
                      </>
                    )}

                    <div
                      // The list's alone: a leaving page would let go of it after the list took it.
                      ref={activePanel ? undefined : optionsContainerRef}
                      className="atlas-command-palette-options"
                      onMouseMove={handleMouseMove}
                    >
                      {activePanel ? (
                        renderSettingsPanel(activePanel)
                      ) : (
                        <div className="atlas-command-palette-options-inner">
                          {sections.map((section) =>
                            section.options.length > 0 ? (
                              <div key={section.id} className="atlas-command-palette-section">
                                <div className="atlas-command-palette-section-header">{section.title}</div>
                                {section.options.map((option) => renderCommandItem(option))}
                              </div>
                            ) : null,
                          )}

                          {filteredOptions.length === 0 && (
                            <div className="atlas-command-palette-empty">
                              <div className="atlas-command-palette-empty-text">{t('palette.noResults')}</div>
                              <div className="atlas-command-palette-empty-hint">{t('palette.noResultsHint')}</div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {!activePanel && (
                      <div className="atlas-command-palette-footer">
                        <div className="atlas-command-palette-footer-left">
                          <div className="atlas-command-palette-footer-item">
                            <kbd className="atlas-command-palette-kbd">Tab / Shift+Tab</kbd>
                            <span>{t('palette.footer.switchTabs')}</span>
                          </div>
                          <div className="atlas-command-palette-footer-item">
                            <span className="atlas-command-palette-footer-arrows">
                              <ArrowUp className="atlas-command-palette-arrow" />
                              <ArrowUp className="atlas-command-palette-arrow atlas-down" />
                            </span>
                            <span>{t('palette.footer.navigate')}</span>
                          </div>
                          <div className="atlas-command-palette-footer-item">
                            <kbd className="atlas-command-palette-kbd">↵</kbd>
                            <span>{t('palette.footer.select')}</span>
                          </div>
                        </div>
                        <div className="atlas-command-palette-footer-right">
                          <kbd className="atlas-command-palette-kbd">Esc</kbd>
                          <span>{searchQuery ? t('palette.footer.clear') : t('palette.footer.close')}</span>
                        </div>
                      </div>
                    )}
                  </PalettePage>
                </PaletteSurface>
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
