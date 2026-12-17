// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi } from '../../../src/app/api/apiTypes';
import { PATHFINDER_2E } from '../../../src/app/gameSystems/presets/pathfinder2e';
import { AssetService } from '../../../src/app/services/AssetService';
import { SystemPresetFiles } from '../../../src/app/services/systemPresets/SystemPresetFiles';
import { removeHostedDialogs } from '../../../src/app/statblocks/editor/hostedDialog';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const opened: App[] = [];
beforeEach(() => { Reflect.set(AssetService, 'instance', null); });
afterEach(() => {
  removeHostedDialogs();
  for (const app of opened.splice(0)) SystemPresetFiles.release(app);
});

function setup(): { app: App; api: AtlasApi; assets: AssetService } {
  const { app } = createInMemoryApp();
  SystemPresetFiles.open(app);
  opened.push(app);
  return { app, api: createAtlasApi(app, () => app, '1.0.0'), assets: AssetService.getInstance(app) };
}

describe('collections', () => {
  it('lists none and no default until the library is read, then the library\'s and its default', async () => {
    const { api, assets } = setup();
    expect(api.collections.list()).toEqual([]);
    expect(api.collections.defaultId()).toBeNull();

    await assets.initialize();
    const goblins = await assets.createCollection('Goblins');
    const listed = api.collections.list();
    expect(listed.map((collection) => collection.name)).toContain('Goblins');
    expect(listed).toContainEqual({
      id: goblins.id,
      name: 'Goblins',
      systemId: null,
      statblockRoles: [
        { id: 'creature', name: 'Creature', templateId: 'builtin:generic-creature' },
        { id: 'npc', name: 'NPC', templateId: 'builtin:generic-npc' },
      ],
    });
    expect(api.collections.defaultId()).toBe(assets.getDefaultCollectionId());
    expect(listed.map((collection) => collection.id)).toContain(api.collections.defaultId());
    expect(Object.isFrozen(listed) && Object.isFrozen(listed[0])).toBe(true);
  });

  it('names the system a collection was set from, and none for a system Atlas no longer knows', async () => {
    const { api, assets } = setup();
    await assets.initialize();
    const hazards = await assets.createCollection('Hazards');
    const orphan = await assets.createCollection('Orphan');
    await assets.updateCollectionSettings(hazards.id, { systemPresetId: PATHFINDER_2E.id });
    await assets.updateCollectionSettings(orphan.id, { systemPresetId: 'deleted-preset' });

    const listed = api.collections.list();
    expect(listed.find((collection) => collection.id === hazards.id)?.systemId).toBe(PATHFINDER_2E.id);
    expect(listed.find((collection) => collection.id === orphan.id)?.systemId).toBeNull();
  });

  it('gives each collection the kinds of statblock it writes: its own where it set them, else its system\'s', async () => {
    const { api, assets } = setup();
    await assets.initialize();
    const following = await assets.createCollection('Following');
    const own = await assets.createCollection('Own');
    await assets.updateCollectionSettings(following.id, { systemPresetId: PATHFINDER_2E.id });
    await assets.updateCollectionSettings(own.id, {
      systemPresetId: PATHFINDER_2E.id,
      statblockRoles: [{ id: 'adversary', name: 'Adversary', templateId: 'vault-adversary' }],
    });

    const listed = api.collections.list();
    const rolesOf = (id: string) => listed.find((collection) => collection.id === id)?.statblockRoles;
    expect(rolesOf(following.id)).toEqual([
      { id: 'creature', name: 'Creature', templateId: 'builtin:pf2e-creature' },
      { id: 'hazard', name: 'Hazard', templateId: 'builtin:pf2e-hazard' },
    ]);
    expect(rolesOf(own.id)).toEqual([{ id: 'adversary', name: 'Adversary', templateId: 'vault-adversary' }]);
    expect(Object.isFrozen(rolesOf(own.id)) && Object.isFrozen(rolesOf(own.id)![0])).toBe(true);
  });

  it('makes a collection in Atlas\'s own dialog and answers with it', async () => {
    const { api, assets } = setup();
    let made!: ReturnType<AtlasApi['collections']['createWithDialog']>;
    await act(async () => { made = api.collections.createWithDialog(); });
    await waitFor(() => expect(screen.getByLabelText('Name')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Fenwatch' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Create collection' })); });

    const collection = await made;
    expect(collection?.name).toBe('Fenwatch');
    expect((await assets.getCollection(collection!.id))?.name).toBe('Fenwatch');
  });

  it('answers null when the dialog is closed, or taken away with Atlas', async () => {
    const { api } = setup();
    let cancelled!: ReturnType<AtlasApi['collections']['createWithDialog']>;
    await act(async () => { cancelled = api.collections.createWithDialog(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy());
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); });
    await expect(cancelled).resolves.toBeNull();

    let removed!: ReturnType<AtlasApi['collections']['createWithDialog']>;
    await act(async () => { removed = api.collections.createWithDialog(); });
    await waitFor(() => expect(screen.getByLabelText('Name')).toBeTruthy());
    act(() => { removeHostedDialogs(); });
    await expect(removed).resolves.toBeNull();
  });

  it('shows no dialog when Atlas unloaded while it read the collections', async () => {
    const { app } = setup();
    let running: App | null = app;
    const api = createAtlasApi(app, () => running, '1.0.0');
    let made!: ReturnType<AtlasApi['collections']['createWithDialog']>;
    act(() => { made = api.collections.createWithDialog(); });
    running = null;
    removeHostedDialogs();
    await expect(made).resolves.toBeNull();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });
});

