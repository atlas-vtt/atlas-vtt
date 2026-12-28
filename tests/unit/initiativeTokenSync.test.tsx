// @vitest-environment jsdom
import React, { Profiler } from 'react';
import { act, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { InitiativeTokenSync } from '../../src/app/initiative/useInitiativeTokenSync';
import { joinInitiative } from '../../src/app/initiative/offMapCombatants';
import { ViewStoreProvider } from '../../src/app/react/ViewStoreContext';
import { openStore } from '../helpers/historyScenes';

it('skips steps along the map and still updates a combatant’s portrait', () => {
  const { store } = openStore();
  const id = store.getState().addTokens([{ x: 25, y: 25, imagePath: 'before.png' }])[0]!;
  joinInitiative(store, [id]);
  let commits = 0;
  const ui = render(
    <ViewStoreProvider store={store}>
      <Profiler id="initiative" onRender={() => { commits++; }}>
        <InitiativeTokenSync />
      </Profiler>
    </ViewStoreProvider>,
  );
  const initial = commits;
  act(() => { store.getState().setTokenPositions([{ id, x: 200, y: 100 }]); });
  expect(commits).toBe(initial);
  act(() => { store.getState().updateTokens([{ id, changes: { imagePath: 'after.png' } }]); });
  expect(store.getState().initiative.entries[0]?.imagePath).toBe('after.png');
  ui.unmount();
});
