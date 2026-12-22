// @vitest-environment jsdom
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InitiativeEntry } from '../../src/app/types/initiativeTypes';
import type { TokenEntity } from '../../src/app/types';
import type { ContextMenuEntry } from '../../src/app/react/components/context-menu/AtlasContextMenu';

const state = vi.hoisted(() => ({
  initiativeTrackerOpen: true,
  initiative: { entries: [] as unknown[], isActive: false, round: 0 },
  objects: { tokens: {} as Record<string, unknown> },
  tokenSettings: { showInstanceBadges: true },
  selectedIds: [] as string[],
  addToInitiative: vi.fn(),
  removeFromInitiative: vi.fn(),
  rollAllInitiative: vi.fn(),
  rollEntryInitiative: vi.fn(),
  nextTurn: vi.fn(),
  previousTurn: vi.fn(),
  reorderInitiative: vi.fn(),
  moveToFront: vi.fn(),
  moveToBack: vi.fn(),
  startCombat: vi.fn(),
  endCombat: vi.fn(),
  updateInitiativeEntry: vi.fn(),
  updateTokens: vi.fn(),
}));

const opened = vi.hoisted(() => ({ entries: [] as ContextMenuEntry[] }));
vi.mock('../../src/app/react/root/ContextMenuContext', () => ({
  openContextMenuGlobal: (entries: ContextMenuEntry[]) => { opened.entries = entries; },
}));
vi.mock('../../src/app/react/root/AtlasUIContext', async () => ({
  AtlasUIContext: (await import('react')).createContext(null), useAtlasUI: () => ({ app: null, view: null }) }));
vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useAtlasStore: (selector: (storeState: typeof state) => unknown) => selector(state),
  useViewStoreHook: () => ({ getState: () => state, subscribe: () => () => undefined }),
}));
vi.mock('../../src/app/resources/useMapResources', () => ({ useMapResources: () => [] }));
vi.mock('../../src/app/pixi/utils/tokenHighlight', () => ({ zoomToTokenWithHighlight: vi.fn() }));
vi.mock('../../src/app/react/components/StatblockHoverPreview', () => ({
  StatblockHoverPreview: () => null,
  useStatblockHoverPreview: () => [
    { hoveredEntry: null, isVisible: false, isClosing: false, position: null, anchorRect: null, notePath: null },
    { showPreview: vi.fn(), closePreview: vi.fn(), clearPreview: vi.fn() },
  ],
}));

import { InitiativeTracker } from '../../src/app/react/components/InitiativeTracker';
import { tableControlsStore } from '../../src/app/stores/tableControlsStore';

const token = (id: string, isHidden = false): TokenEntity => ({ id, kind: 'token', x: 0, y: 0, imagePath: `tokens/${id}.png`, isHidden });
const entryOf = (tokenId: string, order = 0): InitiativeEntry => ({
  id: `entry-${tokenId}`, tokenId, name: tokenId, initiative: 0, initiativeModifier: 0,
  imagePath: `tokens/${tokenId}.png`, isActive: false, isNPC: true, order,
});

function clickItem(label: string): void {
  const item = opened.entries.find((entry) => entry.type === 'item' && entry.label === label);
  if (item?.type !== 'item') throw new Error(`no "${label}" item`);
  void item.onClick?.();
}

beforeEach(() => {
  vi.clearAllMocks();
  opened.entries = [];
  state.initiative.entries = [];
  state.objects.tokens = {};
});

describe('the combatants of the initiative tracker', () => {
  it('adds no token of the map by itself, and keeps one card\'s room without a word while empty', () => {
    state.objects.tokens = { goblin: token('goblin'), rat: token('rat') };

    const { container } = render(<InitiativeTracker />);

    expect(state.addToInitiative).not.toHaveBeenCalled();
    expect(container.querySelectorAll('.atlas-initiative-card:not(.atlas-initiative-card--placeholder)')).toHaveLength(0);
    expect(container.querySelector('.atlas-initiative-panel__list')?.textContent).toBe('');
  });

  it('leaves the empty card\'s stand-in out once there is a combatant', () => {
    state.objects.tokens = { goblin: token('goblin') };
    state.initiative.entries = [entryOf('goblin')];

    expect(render(<InitiativeTracker />).container.querySelector('.atlas-initiative-card--placeholder')).toBeNull();
  });

  it('marks the combatants the players do not see: those whose token is hidden', () => {
    state.objects.tokens = { goblin: token('goblin'), rat: token('rat', true) };
    state.initiative.entries = [entryOf('goblin'), entryOf('rat', 1)];

    const cards = [...render(<InitiativeTracker />).container.querySelectorAll('.atlas-initiative-card')];

    expect(cards.map((card) => card.classList.contains('atlas-initiative-card--hidden'))).toEqual([false, true]);
    expect(cards.map((card) => card.textContent?.includes('Hidden from players'))).toEqual([false, true]);
  });

  it('hides a combatant from the players, leaving its token on the map, and shows a hidden token again from its card', () => {
    state.objects.tokens = { goblin: token('goblin'), rat: token('rat', true) };
    state.initiative.entries = [entryOf('goblin'), entryOf('rat', 1)];
    const cards = render(<InitiativeTracker />).container.querySelectorAll('.atlas-initiative-card');

    fireEvent.contextMenu(cards[0]!);
    clickItem('Hide from Players');
    fireEvent.contextMenu(cards[1]!);
    clickItem('Show to Players');

    expect(state.updateInitiativeEntry.mock.calls).toEqual([[entryOf('goblin').id, { hiddenFromPlayers: true }]]);
    expect(state.updateTokens.mock.calls).toEqual([[[{ id: 'rat', changes: { isHidden: false } }]]]);
  });
});

describe('a combatant whose player was asked for its number', () => {
  afterEach(() => tableControlsStore.setState({ online: false }));

  it('says that it waits for their roll only while they can make it', () => {
    state.objects.tokens = { hero: token('hero') };
    state.initiative.entries = [{ ...entryOf('hero'), awaitingInitiative: true, asked: { id: 'ask-1', formula: '1d20' } }];
    const { container } = render(<InitiativeTracker />);
    const waits = (): boolean => container.querySelector('.atlas-initiative-card__awaited') !== null;
    expect(waits()).toBe(false);
    act(() => tableControlsStore.setState({ online: true }));
    expect(waits()).toBe(true);
    act(() => tableControlsStore.setState({ online: false }));
    expect(waits()).toBe(false);
  });
});
