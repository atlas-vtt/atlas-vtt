import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { GameSystem } from '../../src/atlas/gameSystems';
import type { Rect } from '../../src/geometry/rect';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ReadInto, TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { atlasWith, bookPdf, tokenLibrary } from './scanFixtures';
import { makeExtraction, settled } from './scanJobFixtures';

// The draft's autosave and the teacher time their writes on the window.
beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const SHA = 'd'.repeat(64);
const CREATURE = 'builtin:pf2e-creature';
const HAZARD = 'builtin:pf2e-hazard';
const PF2E: GameSystem = { id: 'builtin:lantern', name: 'Lantern and Blade', roles: [{ name: 'Creature', templateId: CREATURE }, { name: 'Hazard', templateId: HAZARD }] };
const atlas = atlasWith({ systems: () => [PF2E] });

const LEFT: Rect = [40, 60, 290, 400];
const RIGHT: Rect = [320, 60, 570, 400];

function read(page: number, rect: Rect, name: string, templateId?: string): ReadStatblock {
  return { id: `${page}-${name}`, page, rect, fields: { name }, doubts: [], ...(templateId ? { templateId } : {}) };
}

/**
 * A book of two creatures and a hazard, as the text reader hands it back for the templates it is asked to read into:
 * the creatures in the first, which most of the book is read into, and the hazard in the second where there is one.
 */
function twoKinds(asked: ReadInto[]): Pick<TextStatblockReader, 'read' | 'teach'> {
  const statblocks = (only: ReadInto): readonly ReadStatblock[] => {
    const [first = 'builtin:generic-creature', second] = only ?? [];
    return [read(1, LEFT, 'Goblin'), read(1, RIGHT, 'Ogre'), read(3, LEFT, 'Spiked pit', second)];
  };
  const template = (only: ReadInto): string => only?.[0] ?? 'builtin:generic-creature';
  return {
    read: (_pages, _signal, _progress, only) => {
      asked.push(only);
      return Promise.resolve({ reader: { reader: 'text', version: 1 }, template: template(only), statblocks: [...statblocks(only)], complete: true });
    },
    teach: (_pages, _teaching, _signal, only) => {
      asked.push(only);
      return Promise.resolve({ learning: { candidates: [], next: null, settled: true }, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: template(only), statblocks: [...statblocks(only)] }, skipped: [] });
    },
  };
}

const keyed = (statblocks: readonly { readonly fields: { readonly name?: unknown }; readonly templateId: string | null }[] | undefined): [unknown, string | null][] =>
  (statblocks ?? []).map((statblock) => [statblock.fields.name, statblock.templateId]);

describe('a book read for one of Atlas\'s game systems', () => {
  it('is read into the system\'s templates, each kind into its own, and keeps the system as the book\'s choice', async () => {
    const asked: ReadInto[] = [];
    const { extraction, books } = makeExtraction([], 4, { atlas, sha256: SHA, text: { version: 1, ...twoKinds(asked) } });
    extraction.start({ kind: 'system', systemId: PF2E.id });
    const state = await settled(extraction, (current) => current.step === 'book');
    expect(asked).toEqual([[CREATURE, HAZARD]]);
    expect([state.templateId, state.draft?.templateId, state.draft?.createMode]).toEqual([CREATURE, CREATURE, 'extended']);
    expect(keyed(state.draft?.statblocks)).toEqual([['Goblin', null], ['Ogre', null], ['Spiked pit', HAZARD]]);
    await vi.waitFor(() => expect(books.entry(SHA)?.system).toEqual({ kind: 'system', systemId: PF2E.id }));
  });

  it('set later on a book read for one template, is read again and takes the system\'s templates, keeping the values the user changed', async () => {
    const asked: ReadInto[] = [];
    const draft = draftOf(bookPdf(SHA, 'Bestiary.pdf', 4), [read(1, LEFT, 'Goblin'), read(1, RIGHT, 'Ogre'), read(3, LEFT, 'Spiked pit')], { templateId: CREATURE, createMode: 'extended', folder: 'Bestiary' });
    const { extraction } = makeExtraction([], 4, { atlas, draft, sha256: SHA, text: { version: 1, ...twoKinds(asked) } });
    const goblin = extraction.store.getState().draft?.statblocks[0]?.id ?? '';
    extraction.book.edit({ type: 'setField', id: goblin, key: 'name', value: 'Goblin warrior' });
    extraction.chooseSystem({ kind: 'system', systemId: PF2E.id });
    const state = await settled(extraction, (current) => current.draft?.statblocks.some((statblock) => statblock.templateId === HAZARD) ?? false);
    expect(asked).toEqual([[CREATURE, HAZARD]]);
    expect([state.draft?.templateId, state.draft?.createMode]).toEqual([CREATURE, 'extended']);
    expect(keyed(state.draft?.statblocks)).toEqual([['Goblin warrior', null], ['Ogre', null], ['Spiked pit', HAZARD]]);
  });

  it('is read into the kinds the collection it imports into set for itself, where that collection is of the system', async () => {
    const asked: ReadInto[] = [];
    const roles = [{ name: 'Adversary', templateId: 'builtin:generic-creature' }, { name: 'Environment', templateId: 'builtin:generic-hazard' }];
    const own = atlasWith({ systems: () => [PF2E], tokens: tokenLibrary([{ id: 'c1', name: 'Loose' }, { id: 'c2', name: 'Fenwatch', systemId: PF2E.id, roles }]) });
    const { extraction } = makeExtraction([], 4, { atlas: own, sha256: SHA, text: { version: 1, ...twoKinds(asked) } });
    extraction.start({ kind: 'system', systemId: PF2E.id });
    const state = await settled(extraction, (current) => current.step === 'book');
    expect(asked).toEqual([['builtin:generic-creature', 'builtin:generic-hazard']]);
    expect(state.draft?.templateId).toBe('builtin:generic-creature');
    expect(keyed(state.draft?.statblocks).at(-1)).toEqual(['Spiked pit', 'builtin:generic-hazard']);
  });

  it('set later and failing to be read again, keeps the system it had, so the choice and the draft agree', async () => {
    const draft = draftOf(bookPdf(SHA, 'Bestiary.pdf', 4), [read(1, LEFT, 'Goblin')], { templateId: 'builtin:cairn-creature', createMode: 'extended', folder: 'Bestiary' });
    const asked: ReadInto[] = [];
    const failing = { ...twoKinds(asked), teach: (): Promise<never> => Promise.reject(new Error('The worker stopped.')) };
    const { extraction, books } = makeExtraction([], 4, { atlas, draft, sha256: SHA, text: { version: 1, ...failing } });
    const before = { kind: 'template', templateId: 'builtin:cairn-creature' } as const;
    await books.choose(bookPdf(SHA, 'Bestiary.pdf', 4), before);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    extraction.chooseSystem({ kind: 'system', systemId: PF2E.id });
    await vi.waitFor(() => expect(errors).toHaveBeenCalled());
    errors.mockRestore();
    expect(books.entry(SHA)?.system).toEqual(before);
    expect(extraction.store.getState().draft?.templateId).toBe('builtin:cairn-creature');
    extraction.chooseSystem({ kind: 'template', templateId: 'builtin:cairn-creature' });
    expect(asked).toEqual([]);
  });

  it('read for one template again after a system, puts every kind into that template', async () => {
    const asked: ReadInto[] = [];
    const draft = draftOf(bookPdf(SHA, 'Bestiary.pdf', 4), [read(1, LEFT, 'Goblin'), read(3, LEFT, 'Spiked pit', HAZARD)], { templateId: CREATURE, createMode: 'extended', folder: 'Bestiary' });
    const { extraction } = makeExtraction([], 4, { atlas, draft, sha256: SHA, text: { version: 1, ...twoKinds(asked) } });
    extraction.chooseSystem({ kind: 'template', templateId: 'builtin:cairn-creature' });
    const state = await settled(extraction, () => asked.length > 0 && extraction.store.getState().draft?.statblocks.length === 3);
    expect(asked).toEqual([['builtin:cairn-creature']]);
    expect(state.draft?.templateId).toBe('builtin:cairn-creature');
    expect(keyed(state.draft?.statblocks).map(([, templateId]) => templateId)).toEqual([null, null, null]);
  });
});
