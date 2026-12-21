import { describe, expect, it } from 'vitest';
import { coversView } from '../../src/app/react/viewCover';

const nothing = {
  isDMScreenOpen: false, isCommandPaletteOpen: false, isAssetManagerOpen: false, isHotkeyHelpOpen: false,
  isGridSettingsOpen: false, isGridAlignmentOpen: false, dungeonGenerator: null,
};

describe('what covers the whole view', () => {
  it.each([
    ['the DM screen', { isDMScreenOpen: true }],
    ['the command palette', { isCommandPaletteOpen: true }],
    ['the asset manager', { isAssetManagerOpen: true }],
    ['the cheat sheet', { isHotkeyHelpOpen: true }],
    ['the grid settings', { isGridSettingsOpen: true }],
    ['the grid alignment', { isGridAlignmentOpen: true }],
    ['the dungeon generator', { dungeonGenerator: { id: 1 } as never }],
  ])('is %s while it is open', (_, open) => {
    expect(coversView({ ...nothing, ...open })).toBe(true);
  });

  it('is nothing else: no overlay open, or a map that loads', () => {
    expect(coversView(nothing)).toBe(false);
    expect(coversView({ ...nothing, isMapLoading: true } as never)).toBe(false);
  });
});
