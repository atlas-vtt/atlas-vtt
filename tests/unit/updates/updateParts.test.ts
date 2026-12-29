import { describe, expect, it } from 'vitest';
import { CURRENT_API } from '../../../src/app/api/apiVersion';
import { partStatus } from '../../../src/app/updates/parts/partStatus';
import { partGroups, updateParts, type PartsInput } from '../../../src/app/updates/parts/updateParts';
import { shownNotes, waitingNotes } from '../../../src/app/updates/parts/shownNotes';
import type { Companion } from '../../../src/app/updates/companions/CompanionRegistry';

const API = { major: 0, minor: 4 };
const note = (version: string) => ({ version, markdown: `- ${version}` });

function companion(id: string, name: string, installed: string, needsApi = { major: 0, minor: 3 }): Companion {
  return { id, name, maker: { official: true }, repository: `atlas-vtt/${id}`, installed, needsApi, icon: null, notes: [note(installed), note('0.0.1')] };
}

function input(overrides: Partial<PartsInput> = {}): PartsInput {
  return {
    atlas: { installed: '0.25.0', notes: ['0.25.0', '0.24.0', '0.23.0', '0.22.1'].map(note) },
    companions: [],
    published: new Map(),
    acknowledged: new Map([['atlas-vtt', '0.25.0']]),
    offeredApi: API,
    ...overrides,
  };
}

describe('partStatus', () => {
  it.each([
    [{ installed: '0.1.0', published: '0.2.0', acknowledged: '0.0.9', needsApi: { major: 0, minor: CURRENT_API.minor + 1 } }, 'needsAtlas'],
    [{ installed: '0.1.0', published: '0.2.0', acknowledged: '0.0.9', needsApi: { major: 0, minor: 4 } }, 'waiting'],
    [{ installed: '0.1.0', published: '0.1.0', acknowledged: '0.0.9', needsApi: null }, 'updated'],
    [{ installed: '0.1.0', published: null, acknowledged: null, needsApi: null }, 'updated'],
    [{ installed: '0.1.0', published: '0.0.9', acknowledged: '0.1.0', needsApi: null }, 'current'],
    [{ installed: '0.1.0', published: null, acknowledged: '0.2.0', needsApi: null }, 'current'],
    [{ installed: '0.2.0-beta.1', published: null, acknowledged: '0.1.0', needsApi: null }, 'current'],
    [{ installed: '0.2.0-beta.1', published: '0.2.0', acknowledged: '0.1.0', needsApi: null }, 'waiting'],
    [{ installed: '0.1.0', published: '0.2.0-beta.1', acknowledged: '0.1.0', needsApi: null }, 'current'],
    [{ installed: '0.1.0', published: null, acknowledged: '0.1.0', needsApi: { major: 1, minor: 0 } }, 'needsAtlas'],
    [{ installed: '0.1.0', published: null, acknowledged: '0.1.0', needsApi: { major: 0, minor: 99 } }, 'needsAtlas'],
  ] as const)('%o is %s', (facts, status) => {
    expect(partStatus(facts, API)).toBe(status);
  });
});

describe('updateParts', () => {
  it('orders groups as the sidebar does, Atlas first in its group, then by name', () => {
    const parts = updateParts(input({
      companions: [companion('weather', 'Weather', '1.3.0'), companion('atlas-yassify', 'Yassify', '0.1.3'), companion('atlas-books', 'Books', '0.1.3'), companion('fog', 'Fog', '1.0.0', { major: 0, minor: 9 })],
      published: new Map([['weather', '1.4.0'], ['atlas-books', '0.1.3']]),
      acknowledged: new Map([['atlas-vtt', '0.24.0'], ['atlas-books', '0.1.2'], ['atlas-yassify', '0.1.3']]),
    }));
    expect(parts.map((part) => [part.name, part.status])).toEqual([
      ['Atlas VTT', 'updated'], ['Books', 'updated'], ['Weather', 'waiting'], ['Fog', 'needsAtlas'], ['Yassify', 'current'],
    ]);
    expect(partGroups(parts).map((group) => [group.status, group.parts.length])).toEqual([['updated', 2], ['waiting', 1], ['needsAtlas', 1], ['current', 1]]);
  });

  it('never announces a companion seen for the first time', () => {
    const [, first] = updateParts(input({ companions: [companion('atlas-books', 'Books', '0.1.4')] }));
    expect(first).toMatchObject({ status: 'current', acknowledged: '0.1.4' });
  });
});

describe('shownNotes', () => {
  const versions = (notes: readonly { version: string }[]) => notes.map((each) => each.version);

  it('shows every release above the acknowledged one after an update, the rest below', () => {
    const [atlas] = updateParts(input({ acknowledged: new Map([['atlas-vtt', '0.23.0']]) }));
    const shown = shownNotes(atlas!, null);
    expect([versions(shown.main), versions(shown.earlier)]).toEqual([['0.25.0', '0.24.0'], ['0.23.0', '0.22.1']]);
  });

  it('shows only the installed release where nothing was acknowledged yet', () => {
    const [atlas] = updateParts(input({ acknowledged: new Map() }));
    expect(versions(shownNotes(atlas!, null).main)).toEqual(['0.25.0']);
  });

  it('shows the fetched releases of a waiting update over the installed ones', () => {
    const [atlas] = updateParts(input({ published: new Map([['atlas-vtt', '0.26.1']]) }));
    const fetched = waitingNotes(['0.27.0', '0.26.1', '0.26.0', '0.25.0', '0.24.0'].map(note), '0.25.0', '0.26.1');
    const shown = shownNotes(atlas!, fetched);
    expect([versions(shown.main), versions(shown.earlier)]).toEqual([['0.26.1', '0.26.0'], ['0.25.0', '0.24.0', '0.23.0', '0.22.1']]);
    expect(shownNotes(atlas!, null).main).toEqual([]);
  });

  it('shows a beta build its own pending notes first, and nothing of releases after its target', () => {
    const [atlas] = updateParts(input({ atlas: { installed: '0.25.0-beta.0', notes: ['0.25.0-beta.0', '0.24.0', '0.23.0'].map(note) }, acknowledged: new Map([['atlas-vtt', '0.23.0']]) }));
    expect(atlas!.status).toBe('current');
    const shown = shownNotes(atlas!, null);
    expect([versions(shown.main), versions(shown.earlier)]).toEqual([['0.25.0-beta.0'], ['0.24.0', '0.23.0']]);
  });
});
