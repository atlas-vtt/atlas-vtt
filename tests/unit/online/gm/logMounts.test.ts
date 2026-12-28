// @vitest-environment jsdom
import type { WorkspaceLeaf } from 'obsidian';
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { LogMounts } from '../../../../src/app/online/gm/log/LogMounts.ts';
import type { OnlineTable } from '../../../../src/app/online/gm/OnlineTable.ts';
import { atlasTab } from './fakeTable.ts';
import { sceneState, token } from './shareHarness.ts';

/** Which map view shows the table's log: players write and roll also while they see no live scene. */

function mapLeaf(mapPath: string): { leaf: WorkspaceLeaf; container: HTMLElement } {
  const { leaf, view } = atlasTab(sceneState({ mapPath, objects: { ...sceneState().objects, tokens: { ogre: token('ogre') } } }));
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = '<div class="atlas-ui"><div class="atlas-top-bar-start__below"></div></div>';
  Object.assign(view, { containerEl: container });
  return { leaf, container };
}

const showsLog = (container: HTMLElement): boolean => container.querySelector('.atlas-online-log-host') !== null;

/** The speaker button of the open log. */
const offersSpeakers = (container: HTMLElement): boolean => container.querySelector('.atlas-online-log__speaker-chip') !== null;

describe('the table\'s log on the GM\'s screen', () => {
  afterEach(() => document.body.replaceChildren());

  it('stands on the tab players see live, else on the map in front of the GM, and stays while a note is', () => {
    const cave = mapLeaf('Scenes/Cave.atlasmap');
    const hall = mapLeaf('Scenes/Hall.atlasmap');
    const table = { sharedTab: cave.leaf as WorkspaceLeaf | null, status: 'online', log: { entries: () => [], people: () => [] } };
    let running: typeof table | null = table;
    let front: WorkspaceLeaf | null = hall.leaf;
    const logs = new LogMounts({ table: () => running as unknown as OnlineTable | null, front: () => front, imageSrc: () => '', opened: () => undefined, openNote: () => undefined });
    const shown = (): boolean[] => {
      act(() => logs.sync());
      return [cave, hall].map(({ container }) => showsLog(container));
    };
    expect(shown()).toEqual([true, false]);
    const host = cave.container.querySelector('.atlas-online-log-host');
    // The GM works on another scene of the shared view: the same panel stays, open or closed as it was
    table.sharedTab = null;
    front = cave.leaf;
    expect(shown()).toEqual([true, false]);
    expect(cave.container.querySelector('.atlas-online-log-host')).toBe(host);
    front = hall.leaf;
    expect(shown()).toEqual([false, true]);
    front = null;
    expect(shown()).toEqual([false, true]);
    // That view is closed: nothing is left on it
    hall.container.remove();
    expect(shown()).toEqual([false, false]);
    table.sharedTab = cave.leaf;
    expect(shown()).toEqual([true, false]);
    running = null;
    expect(shown()).toEqual([false, false]);
  });

  it('offers the scene\'s tokens as speakers while players see the scene, from the moment they do', () => {
    const cave = mapLeaf('Scenes/Cave.atlasmap');
    const table = { sharedTab: null as WorkspaceLeaf | null, status: 'online', log: { entries: () => [], people: () => [] } };
    const logs = new LogMounts({ table: () => table as unknown as OnlineTable, front: () => cave.leaf, imageSrc: () => '', opened: () => undefined, openNote: () => undefined });
    act(() => logs.sync());
    act(() => cave.container.querySelector<HTMLElement>('.atlas-online-log-tab-host button')?.click());
    expect(cave.container.querySelector('.atlas-online-log-host textarea, .atlas-online-log-host [contenteditable]')).not.toBeNull();
    const offered = (sharedTab: WorkspaceLeaf | null): boolean => {
      table.sharedTab = sharedTab;
      act(() => logs.sync());
      return offersSpeakers(cave.container);
    };
    expect([offered(null), offered(cave.leaf), offered(null)]).toEqual([false, true, false]);
  });
});
