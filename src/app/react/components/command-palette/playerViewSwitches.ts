import { useAtlasSettings } from '../../../keyboard/useMapHotkeys';
import { onlinePlayAvailable } from '../../../account/tokenStore';
import { playerAudience, withPlayerAudience, type PlayerAudience } from '../../../resources/playerAudience';
import { slottedResources } from '../../../resources/resourceSlots';
import { useMapResources } from '../../../resources/useMapResources';
import { mapRules, updateMapRules } from '../../../services/mapRules';
import type { AtlasSettings, SettingsService } from '../../../services/SettingsService';
import { DEFAULT_SETTINGS } from '../../../services/atlasSettings';
import type { ResourceDefinition } from '../../../resources/resourceTypes';
import { showNotice } from '../../../ui/notice';
import { useAtlasUI } from '../../root/AtlasUIContext';
import { useAtlasStore } from '../../ViewStoreContext';
import { t } from '../../../i18n';
import { DEFAULT_INITIATIVE_LAYOUT, playersListLayout, playersListMirrored, playersListShape } from '../../../initiative/initiativeLayout';
import { DEFAULT_TURN_OPTIONS } from '../../../initiative/turnOptions';

type LocalPlayerViewSettings = AtlasSettings['localPlayerView'];
/** The settings that are switches; the sizes and durations are sliders of the palette's panel. */
type PlayerViewSwitchKey = {
  [Key in keyof LocalPlayerViewSettings]-?: LocalPlayerViewSettings[Key] extends boolean | undefined ? Key : never;
}[Exclude<keyof LocalPlayerViewSettings, 'showToolbar' | 'showCommandPalette' | 'showNotePreviews'>];

interface SwitchText {
  key: PlayerViewSwitchKey;
  label: string;
  /** What the switch does, in a sentence: shown where a row has room for it. */
  hint?: string;
}

const UI_SWITCHES: ReadonlyArray<SwitchText> = [
  { key: 'showWidgets', label: t('lpv.showWidgets') },
  { key: 'showInitiative', label: t('lpv.showInitiative') },
  { key: 'showInitiativeNumbers', label: t('lpv.showInitiativeNumbers'), hint: t('lpv.showInitiativeNumbersHint') },
  { key: 'showDiceRolls', label: t('lpv.showDiceRolls') },
];

/** What only an online table has: shown where online play runs. */
const ONLINE_SWITCHES: ReadonlyArray<SwitchText> = [
  { key: 'showCursors', label: t('lpv.showCursors') },
  { key: 'playersDraw', label: t('lpv.playersDraw'), hint: t('lpv.playersDrawHint') },
  { key: 'playersOpenDoors', label: t('lpv.playersOpenDoors'), hint: t('lpv.playersOpenDoorsHint') },
  { key: 'tickFoundPins', label: t('lpv.tickFoundPins') },
  { key: 'logFoundPins', label: t('lpv.logFoundPins') },
  { key: 'sharedVision', label: t('lpv.sharedVision'), hint: t('lpv.sharedVisionHint') },
];

/** How the initiative list looks to the players. */
const INITIATIVE_SWITCHES: ReadonlyArray<SwitchText> = [
  { key: 'initiativePulse', label: t('lpv.initiativePulse'), hint: t('lpv.initiativePulseHint') },
  { key: 'turnBannerAtLists', label: t('lpv.turnBannerAtLists'), hint: t('lpv.turnBannerAtListsHint') },
  { key: 'turnDim', label: t('lpv.turnDim'), hint: t('lpv.turnDimHint') },
];

const PLAYERS_MOVE: SwitchText = { key: 'playersMoveTokens', label: t('lpv.playersMoveTokens'), hint: t('lpv.playersMoveTokensHint') };

const LIMIT_MOVES: SwitchText = { key: 'limitMoves', label: t('lpv.limitMoves'), hint: t('lpv.limitMovesHint') };

const TOKEN_SWITCHES: ReadonlyArray<SwitchText> = [
  { key: 'showTokenNameplates', label: t('tokens.showNameplates') },
];

/** One switch of what players see. */
export interface PlayerViewSwitch {
  id: string;
  label: string;
  /** What the switch does, in a sentence; none for one whose name says it. */
  hint?: string;
  value: boolean;
  onToggle: () => void;
  /** Shown but not switchable, and why: what it sets means nothing while another switch is off. */
  disabledReason?: string;
}

/** Whose tokens players see one resource on: one per resource of the open scene's rules. */
export interface ResourceAudienceChoice {
  id: string;
  /** The resource's name. */
  label: string;
  audience: PlayerAudience;
  /** Saves the choice; rejects, after telling the GM, where it could not be saved. */
  onChange: (audience: PlayerAudience) => Promise<void>;
}

/** What players see, as switches: the palette's player view settings and the player window bar's menu show the same ones. */
export interface PlayerViewSwitches {
  /** The widgets, the initiative list and dice rolls: the player window and online players alike. */
  shared: PlayerViewSwitch[];
  /** Whether the initiative list runs as a row, and is mirrored for the far side of the table: the player window only. */
  initiativeLayout: PlayerViewSwitch[];
  /** The players' cursors, whether players may draw or ask to open doors, whether they share vision, whether they move only on their turn, and whether their rolls fill in initiative: online play only, none while it is switched off. */
  online: PlayerViewSwitch[];
  /** Whether players move the party's tokens on the player window, and then whether only on their turn where online play's own switches do not say so. */
  window: PlayerViewSwitch[];
  /** The initiative list's pulse and turn banner in the player window. */
  initiative: PlayerViewSwitch[];
  /** Rendering up to 4K, on this device: the player window only. */
  view4k: PlayerViewSwitch;
  /**
   * Whose tokens players see each resource of the rules the open scene plays by on, bars and wheels
   * alike; none for a map that plays by no rules. The player window shows the wheels they see at rest,
   * as it cannot hover or select.
   */
  resources: ResourceAudienceChoice[];
  /** Whether the open scene plays by rules that can define resources: none for a map outside every collection. */
  hasRules: boolean;
  /** The tokens' nameplates, for the player window and online players alike. */
  tokens: PlayerViewSwitch[];
}

/** The switches of what players see, following the settings and the open scene's rules. `explicit` is the view's settings, where known. */
export function usePlayerViewSwitches(explicit?: SettingsService): PlayerViewSwitches {
  const { app } = useAtlasUI();
  const settings = useAtlasSettings(explicit);
  const resources = useMapResources();
  const mapPath = useAtlasStore((state) => state.mapPath);
  const values = settings?.get('localPlayerView') ?? DEFAULT_SETTINGS.localPlayerView;
  const view4k = settings?.get('playerView4k') ?? false;

  const switchOf = ({ key, label, hint }: SwitchText): PlayerViewSwitch => ({
    id: key,
    label,
    ...(hint !== undefined && { hint }),
    value: values[key] === true,
    onToggle: () => settings?.set('localPlayerView', { [key]: values[key] !== true }),
  });

  const { source } = mapRules(app, mapPath);
  const showResource = async (shown: ResourceDefinition, audience: PlayerAudience): Promise<void> => {
    if (source.kind === 'none') return;
    const next = resources.map((resource) => (resource.key === shown.key ? withPlayerAudience(resource, audience) : resource));
    try {
      await updateMapRules(app, source, { resources: next });
    } catch (error) {
      console.error('[Atlas] Saving what players see failed:', error);
      showNotice(t('resource.audience.saveFailed', { name: shown.name }));
      throw error;
    }
  };

  // The players' list as a row across the screen, and mirrored for the far side of the table: two choices, each kept as
  // the other changes
  const layout = settings?.get('initiativeLayout') ?? DEFAULT_INITIATIVE_LAYOUT;
  const rows = playersListShape(layout) === 'horizontal';
  const mirrored = playersListMirrored(layout);
  // How the list is laid out means nothing while players see no list: the switches stay, shown disabled
  const listOff = values.showInitiative !== true ? { disabledReason: t('lpv.initiativeOff') } : {};
  const initiativeRows: PlayerViewSwitch = {
    ...listOff,
    id: 'initiativeRows',
    label: t('lpv.initiativeRows'),
    hint: t('lpv.initiativeRowsHint'),
    value: rows,
    onToggle: () => settings?.set('initiativeLayout', playersListLayout(rows ? 'vertical' : 'horizontal', mirrored)),
  };
  const initiativeMirrored: PlayerViewSwitch = {
    ...listOff,
    id: 'initiativeMirrored',
    label: t('lpv.initiativeMirrored'),
    hint: t('lpv.initiativeMirroredHint'),
    value: mirrored,
    onToggle: () => settings?.set('initiativeLayout', playersListLayout(rows ? 'horizontal' : 'vertical', !mirrored)),
  };
  // A GM's choice for the table rather than a player view setting, but the player view's online settings are where it is looked for
  const { movesOnTurn, playersRoll } = settings?.get('initiativeTurnOptions') ?? DEFAULT_TURN_OPTIONS;
  const movesOnTurnSwitch: PlayerViewSwitch = {
    id: 'movesOnTurn',
    label: t('initiative.movesOnTurn'),
    hint: t('initiative.movesOnTurnHint'),
    value: movesOnTurn,
    onToggle: () => settings?.set('initiativeTurnOptions', { movesOnTurn: !movesOnTurn }),
  };

  const playersRollSwitch: PlayerViewSwitch = {
    id: 'playersRoll',
    label: t('initiative.playersRoll'),
    hint: t('initiative.playersRollHint'),
    value: playersRoll,
    onToggle: () => settings?.set('initiativeTurnOptions', { playersRoll: !playersRoll }),
  };

  // They hold for whoever moves tokens as a player: online, and at the player window
  const moveRules = [switchOf(LIMIT_MOVES), movesOnTurnSwitch];
  const onlinePlay = onlinePlayAvailable();

  return {
    // Numbers stand on the list: without it their switch means nothing
    shared: UI_SWITCHES.map((text) => ({ ...switchOf(text), ...(text.key === 'showInitiativeNumbers' && listOff) })),
    initiativeLayout: [initiativeRows, initiativeMirrored],
    online: onlinePlay ? [...ONLINE_SWITCHES.map(switchOf), ...moveRules, playersRollSwitch] : [],
    window: [switchOf(PLAYERS_MOVE), ...(values.playersMoveTokens && !onlinePlay ? moveRules : [])],
    initiative: INITIATIVE_SWITCHES.map(switchOf),
    view4k: { id: 'view4k', label: t('lpv.view4k'), value: view4k, onToggle: () => settings?.set('playerView4k', !view4k) },
    hasRules: source.kind !== 'none',
    resources: source.kind === 'none' ? [] : slottedResources(resources).map(({ definition: resource }) => ({
      id: `resource:${resource.key}`,
      label: resource.name,
      audience: playerAudience(resource),
      onChange: (audience: PlayerAudience) => showResource(resource, audience),
    })),
    tokens: TOKEN_SWITCHES.map(switchOf),
  };
}
