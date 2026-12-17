import { afterEach, describe, expect, it } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import { BUILT_IN_SYSTEM_PRESETS } from '../../../src/app/gameSystems/builtInPresets';
import { PATHFINDER_2E } from '../../../src/app/gameSystems/presets/pathfinder2e';
import { SystemPresetService } from '../../../src/app/services/SystemPresetService';
import { SystemPresetFiles } from '../../../src/app/services/systemPresets/SystemPresetFiles';
import type { SystemRules } from '../../../src/app/types/systemPresetTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const opened: App[] = [];
afterEach(() => {
  for (const app of opened.splice(0)) SystemPresetFiles.release(app);
});

function openApp(): { app: App; presets: SystemPresetService } {
  const { app } = createInMemoryApp();
  const files = SystemPresetFiles.open(app);
  opened.push(app);
  return { app, presets: new SystemPresetService(files) };
}

const pf2eRules = (): SystemRules => structuredClone(PATHFINDER_2E.rules);

describe('gameSystems.list', () => {
  it('names each built-in system with the kinds of statblock it writes and their templates', () => {
    const { app } = openApp();
    const systems = createAtlasApi(app, () => app, '1.0.0').gameSystems.list();

    expect(systems.map((system) => system.id)).toEqual(BUILT_IN_SYSTEM_PRESETS.map((preset) => preset.id));
    expect(systems.find((system) => system.id === PATHFINDER_2E.id)).toEqual({
      id: PATHFINDER_2E.id,
      name: 'Pathfinder 2e',
      builtIn: true,
      statblockRoles: [
        { id: 'creature', name: 'Creature', templateId: 'builtin:pf2e-creature' },
        { id: 'hazard', name: 'Hazard', templateId: 'builtin:pf2e-hazard' },
      ],
    });
    expect(Object.isFrozen(systems) && Object.isFrozen(systems[0]) && Object.isFrozen(systems[0]!.statblockRoles)).toBe(true);
  });

  it('lists the user\'s systems after the built-ins, one without kinds with the generic creature and NPC', () => {
    const { app, presets } = openApp();
    const own = presets.create('Fenwatch rules', pf2eRules());
    const { statblockRoles: _, ...bare } = pf2eRules();
    const plain = presets.create('Bare rules', bare);

    const systems = createAtlasApi(app, () => app, '1.0.0').gameSystems.list();
    expect(systems.slice(-2).map((system) => [system.id, system.name, system.builtIn])).toEqual([[plain.id, 'Bare rules', false], [own.id, 'Fenwatch rules', false]]);
    expect(systems.at(-1)!.statblockRoles.map((role) => role.templateId)).toEqual(['builtin:pf2e-creature', 'builtin:pf2e-hazard']);
    expect(systems.at(-2)!.statblockRoles.map((role) => role.templateId)).toEqual(['builtin:generic-creature', 'builtin:generic-npc']);
  });

  it('lists none once Atlas has unloaded', () => {
    const { app } = openApp();
    let running: App | null = app;
    const api = createAtlasApi(app, () => running, '1.0.0');
    running = null;
    expect(api.gameSystems.list()).toEqual([]);
  });
});
