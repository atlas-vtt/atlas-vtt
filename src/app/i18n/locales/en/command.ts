import type { Message } from '../../types';

export const command = {
  'command.newStatblockTemplate': 'New statblock template…',
  'command.cleanUpMissingAssets': 'Clean up missing assets in current map',
  'command.createTokenFromStatblock': 'Create token from statblock image',
  'command.dismissImageFromPlayerView': 'Dismiss image from player view',
  'command.displayImageOnPlayerView': 'Display image on player view',
  'command.importStatblockTokens': 'Import tokens from Fantasy Statblocks',
  'command.openAtlas': 'Open Atlas VTT',
  'command.openDashboard': 'Open dashboard',
  'command.generateDungeon': 'Generate dungeon',
  'command.giveNoteAsAbility': 'Give this note to a character as an ability',
  'command.openPlayerWindow': 'Open player window',
  'command.openSceneBrowser': 'Open asset manager',
  'command.reportIssue': 'Report an issue…',
  'command.sendMapToPlayerView': 'Send current map to player view',
  'command.showMapInPlayerWindow': 'Show current map in local player window',
  'command.toggleDiceLog': 'Toggle table log',
  'command.toggleInitiativeTracker': 'Toggle initiative tracker',
  'command.toggleLootRoller': 'Toggle random tables',
  'command.viewChangelog': 'View changelog',
} as const satisfies Record<string, Message>;
