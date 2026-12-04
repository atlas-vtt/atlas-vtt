// @vitest-environment jsdom
import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InitiativeEntry, InitiativeState } from '../../src/app/types/initiativeTypes';

const state = vi.hoisted(() => ({
  initiativeTrackerOpen: true,
  initiative: { entries: [], isActive: false, round: 0 } as InitiativeState,
  objects: { tokens: {} as Record<string, unknown> },
  tokenSettings: { showInstanceBadges: true },
  selectedIds: [] as string[],
  levels: undefined,
  updateInitiativeEntry: vi.fn(),
}));

vi.mock('../../src/app/react/root/AtlasUIContext', async () => ({
  AtlasUIContext: (await import('react')).createContext(null),
  useAtlasUI: () => ({ app: { vault: { adapter: { getResourcePath: (path: string) => `app://${path}` }, getAbstractFileByPath: () => null, on: () => ({}), offref: () => undefined } }, view: null }),
}));
vi.mock('../../src/app/react/ViewStoreContext', () => ({
  useAtlasStore: (selector: (s: typeof state) => unknown) => selector(state),
  useViewStoreHook: () => ({ getState: () => state, subscribe: () => () => undefined }),
}));
vi.mock('../../src/app/resources/useMapResources', () => ({ useMapResources: () => [] }));
vi.mock('../../src/app/react/hooks/useMapConditions', () => ({ useMapConditions: () => [] }));
vi.mock('../../src/app/initiative/useMapInitiativeRules', () => ({
  useMapInitiativeRules: () => ({ mode: 'turn-order', roll: '1d20', firstSide: 'players' }),
}));
vi.mock('../../src/app/initiative/useMapParty', () => ({ useMapParty: () => [], usePartyEntrySync: () => undefined }));

import { InitiativeTracker } from '../../src/app/react/components/InitiativeTracker';

/** Three combatants as the tracker holds them once added: the first added carries the turn's mark. */
function combatants(): InitiativeEntry[] {
  return ['Goblin', 'Orc', 'Wolf'].map((name, order) => ({
    id: `entry-${order}`, name, initiative: 10 - order, initiativeModifier: 0, isActive: order === 0, isNPC: true, order,
  }));
}

function ringedNames(fightRuns: boolean): string[] {
  state.initiative = { entries: combatants(), isActive: fightRuns, round: fightRuns ? 1 : 0 };
  const { container, unmount } = render(<InitiativeTracker />);
  const ringed = [...container.querySelectorAll('.atlas-initiative-card--active')].map((card) => card.getAttribute('aria-label') ?? '');
  unmount();
  return ringed;
}

describe('the turn ring on the GM\'s tracker', () => {
  it('rings no combatant before the fight starts, though the first added carries the mark', () => {
    expect(ringedNames(false)).toEqual([]);
  });

  it('rings the combatant with the turn once the fight runs', () => {
    expect(ringedNames(true)).toHaveLength(1);
    expect(ringedNames(true)[0]).toContain('Goblin');
  });
});
