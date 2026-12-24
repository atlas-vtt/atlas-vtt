import { describe, expect, it } from 'vitest';
import type { GameSystem } from '../../src/atlas/gameSystems';
import type { CollectionSummary } from '../../src/atlas/atlasLibrary';
import { bookTemplateOf, collectionSystem, readInto, type ReadingSources } from '../../src/extract/bookSystem';

const DND: GameSystem = { id: 'builtin:dnd5e', name: 'Fifth age', roles: [{ name: 'Monster', templateId: 'builtin:5e-2024-monster' }, { name: 'NPC', templateId: 'builtin:5e-2024-monster' }] };
const PF2E: GameSystem = { id: 'builtin:lantern', name: 'Lantern and Blade', roles: [{ name: 'Creature', templateId: 'builtin:pf2e-creature' }, { name: 'Hazard', templateId: 'builtin:pf2e-hazard' }] };
const system = (id: string) => ({ kind: 'system', systemId: id }) as const;
const atlas = (systems: readonly GameSystem[] | null): ReadingSources => ({ systems, collection: null, templates: null });
const ADVERSARY = 'vault-adversary';
const ENVIRONMENT = 'vault-environment';
const ownKinds = (systemId: string | null, roles: CollectionSummary['roles']): CollectionSummary => ({ id: 'c1', name: 'Table', systemId, roles });
const OWN = ownKinds(PF2E.id, [{ name: 'Adversary', templateId: ADVERSARY }, { name: 'Environment', templateId: ENVIRONMENT }]);
const THERE = [{ id: ADVERSARY }, { id: ENVIRONMENT }, { id: 'builtin:pf2e-creature' }];

describe('the game system a book is read for', () => {
  it('reads into a system\'s templates once each, one template alone, and every template for another system or a system Atlas does not name', () => {
    expect(readInto(system(DND.id), atlas([DND, PF2E]))).toEqual(['builtin:5e-2024-monster']);
    expect(readInto(system(PF2E.id), atlas([DND, PF2E]))).toEqual(['builtin:pf2e-creature', 'builtin:pf2e-hazard']);
    expect(readInto({ kind: 'template', templateId: 'ships' }, atlas(null))).toEqual(['ships']);
    expect([readInto({ kind: 'another' }, atlas([PF2E])), readInto(system(PF2E.id), atlas(null)), readInto(null, atlas([PF2E]))]).toEqual([null, null, null]);
  });

  it('reads into the kinds the collection it imports into set for itself, where that collection is of the system', () => {
    expect(readInto(system(PF2E.id), { systems: [PF2E], collection: OWN, templates: THERE })).toEqual([ADVERSARY, ENVIRONMENT]);
    expect(readInto(system(PF2E.id), { systems: [PF2E], collection: OWN, templates: null })).toEqual([ADVERSARY, ENVIRONMENT]);
    expect(bookTemplateOf(system(PF2E.id), { systems: [PF2E], collection: OWN, templates: THERE }, ENVIRONMENT)).toBe(ENVIRONMENT);
    expect(bookTemplateOf(system(PF2E.id), { systems: [PF2E], collection: OWN, templates: THERE }, 'builtin:pf2e-creature')).toBe(ADVERSARY);
  });

  it('reads into the system\'s own kinds for a collection of another system, one an older Atlas names no kinds for, and one whose templates are gone', () => {
    const pf2e = ['builtin:pf2e-creature', 'builtin:pf2e-hazard'];
    expect(readInto(system(PF2E.id), { systems: [PF2E, DND], collection: { ...OWN, systemId: DND.id }, templates: THERE })).toEqual(pf2e);
    expect(readInto(system(PF2E.id), { systems: [PF2E], collection: ownKinds(PF2E.id, null), templates: THERE })).toEqual(pf2e);
    expect(readInto(system(PF2E.id), { systems: [PF2E], collection: OWN, templates: [{ id: 'builtin:pf2e-creature' }] })).toEqual(pf2e);
    expect(readInto({ kind: 'template', templateId: 'ships' }, { systems: [PF2E], collection: OWN, templates: THERE })).toEqual(['ships']);
  });

  it('names for the draft the system\'s template most of the book was read into, else its first, as a scanned book read for 5E', () => {
    expect(bookTemplateOf(system(PF2E.id), atlas([PF2E]), 'builtin:pf2e-hazard')).toBe('builtin:pf2e-hazard');
    expect(bookTemplateOf(system(PF2E.id), atlas([PF2E]), 'builtin:5e-2024-monster')).toBe('builtin:pf2e-creature');
    expect(bookTemplateOf(system(PF2E.id), atlas([PF2E]), null)).toBe('builtin:pf2e-creature');
    expect([bookTemplateOf({ kind: 'template', templateId: 'ships' }, atlas([PF2E]), 'x'), bookTemplateOf({ kind: 'another' }, atlas([PF2E]), 'x'), bookTemplateOf(null, atlas([PF2E]), 'x')]).toEqual(['ships', null, 'x']);
  });

  it('takes the system of Atlas\'s default collection, and none where it has none or Atlas cannot say', () => {
    const collections = () => [{ ...ownKinds(DND.id, null), name: 'Monsters' }, { ...ownKinds(PF2E.id, null), id: 'c2', name: 'Hazards' }, { ...ownKinds(null, null), id: 'c3', name: 'Loose' }];
    expect(['c2', 'c3', 'gone'].map((id) => collectionSystem({ collections, defaultCollection: () => id }))).toEqual([PF2E.id, null, null]);
    expect(collectionSystem({ collections: () => { throw new Error('not yet'); }, defaultCollection: () => 'c1' })).toBeNull();
    expect(collectionSystem(null)).toBeNull();
  });
});
