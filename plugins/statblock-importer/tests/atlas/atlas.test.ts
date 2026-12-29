import type { App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { AtlasWatch, type Atlas, type AtlasSource } from '../../src/atlas/atlas';
import { artChoiceOf, type ArtChoice, type SheetArt } from '../../src/atlas/atlasLibrary';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { atlasWith, memoryApp } from '../scanJob/scanFixtures';
import { atlasSource } from '../scanJob/scanJobFixtures';
import { atlasStandIn, type BookProvider } from '../support/atlasApi';

/** The kinds of statblock of a collection whose game system names none, as the importer reads them. */
const GENERIC_ROLES = [{ name: 'Creature', templateId: 'builtin:generic-creature' }, { name: 'NPC', templateId: 'builtin:generic-npc' }];
const PROVIDER: BookProvider = { id: 'atlas-books', open: () => undefined, add: () => undefined, drop: () => undefined, status: () => null, subscribe: () => () => undefined, forget: async () => undefined, collectionChanged: () => undefined };

/** Atlas's API 0.3 as a record a test may change parts of; `minor` makes it another version's. */
const atlasApi = (minor = 3): Record<string, unknown> => ({ ...atlasStandIn().api, apiVersion: { major: 0, minor } });

/** Obsidian with Atlas's API where it is (`undefined`: Atlas is off), a vault of `files`, and Atlas's announcements to make. */
function fakeApp(api: unknown, files: Readonly<Record<string, string>> = {}): { app: App; fire: (name: string, data?: unknown) => void } {
  const listeners = new Map<string, (data: unknown) => void>();
  const plugins: Record<string, unknown> = api === undefined ? {} : { 'atlas-vtt': { api } };
  const app = {
    vault: memoryApp(files).app.vault, plugins: { plugins },
    workspace: { on: (name: string, callback: (data: unknown) => void) => { listeners.set(name, callback); return { name }; }, offref: vi.fn() },
  } as unknown as App;
  // Atlas hands out the API it announces (`plugin.api`), and none once it announced its unload.
  return { app, fire: (name, data) => { plugins['atlas-vtt'] = { api: name === 'atlas-vtt:api-ready' ? data : undefined }; listeners.get(name)?.(data); } };
}

/** The importer's watch over Atlas, started on an Obsidian whose Atlas hands out `api`. */
function watching(api: unknown, files: Readonly<Record<string, string>> = {}): AtlasWatch {
  const watch = new AtlasWatch(fakeApp(api, files).app);
  watch.start();
  return watch;
}

/** What the importer finds of an Atlas that hands out `api`. */
function atlasOf(api: unknown): Atlas | null {
  return watching(api).getSnapshot();
}

/** The first 24 bytes of a 1 × 1 PNG: as far as Atlas reads an image's header. */
const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1]);

const FIVE_E = 'builtin:5e-2024-monster';
const PF2E = 'builtin:lantern';
const SHIPS_ID = 'ships-5q0fqc';
const SHIPS = { 'atlas-vtt/statblock-templates/Ships.atlastemplate': JSON.stringify({ ...templatesFrom([]).find((template) => template.id === FIVE_E)?.raw, id: SHIPS_ID }) };

/** The ids and names of `source`'s templates, the vault's built-ins left out but for the first. */
async function templatesOf(source: AtlasSource): Promise<string[]> {
  return (await source.templates()).filter((template) => template.id === FIVE_E || !template.builtIn).map((template) => `${template.id} ${template.name}`);
}

describe('Atlas as the importer meets it', () => {
  it('is there from API 0.3 on, in every later version that only adds to it, and not before or past the next break', () => {
    expect(atlasOf(undefined)).toBeNull();
    expect(atlasOf('atlas')).toBeNull();
    for (const version of [{ major: 0, minor: 2 }, { major: 2, minor: 0 }, '0.3']) expect(atlasOf({ ...atlasApi(), apiVersion: version })).toBeNull();
    for (const version of [{ major: 0, minor: 3 }, { major: 0, minor: 4 }, { major: 1, minor: 0 }, { major: 1, minor: 7 }]) expect(atlasOf({ ...atlasApi(), apiVersion: version })?.views).toBeTruthy();
  });

  it('is none where Atlas has none of its parts', () => {
    expect(atlasOf({ apiVersion: { major: 0, minor: 3 }, tokens: { addOverlay: () => undefined } })).toBeNull();
  });

  it('hands on only the collections that are whole, each with its game system where Atlas names one, and none before Atlas has read its library', async () => {
    const stand = atlasStandIn();
    const library = atlasOf(stand.api);
    expect([library?.tokens?.collections(), library?.tokens?.defaultCollection()]).toEqual([[], null]);
    await stand.library.read();
    expect(library?.tokens?.collections()).toEqual([{ id: 'c1', name: 'Monsters', systemId: null, roles: GENERIC_ROLES }, { id: 'c3', name: 'Witchwood', systemId: null, roles: GENERIC_ROLES }]);
    expect(library?.tokens?.defaultCollection()).toBe('c1');
    const listed = [{ id: 'c1', name: 'Monsters', systemId: PF2E }, { id: 'c2', name: 'Loose', systemId: null }, { name: 'Without id' }];
    const withSystems = atlasOf({ ...atlasApi(), collections: { ...(atlasApi().collections as object), list: () => listed } });
    expect(withSystems?.tokens?.collections()).toEqual([{ id: 'c1', name: 'Monsters', systemId: PF2E, roles: null }, { id: 'c2', name: 'Loose', systemId: null, roles: null }]);
  });

  it('hands on the kinds of statblock each collection writes, passing over a kind without a template; none from an Atlas that names none', () => {
    const kinds = [{ id: 'adversary', name: 'Adversary', templateId: 'vault-adversary' }, { id: 'odd', name: 'No template', templateId: '' }];
    const listed = [{ id: 'c1', name: 'Monsters', systemId: PF2E, statblockRoles: kinds }, { id: 'c2', name: 'Loose', systemId: null, statblockRoles: [] }];
    const library = atlasOf({ ...atlasApi(), collections: { ...(atlasApi().collections as object), list: () => listed } });
    expect(library?.tokens?.collections().map((collection) => collection.roles)).toEqual([[{ name: 'Adversary', templateId: 'vault-adversary' }], null]);
  });

  it('lists Atlas\'s game systems with the kinds each writes, passing over one without kinds; none where Atlas has no list', () => {
    const systems = [
      { id: PF2E, name: 'Lantern and Blade', builtIn: true, statblockRoles: [{ id: 'creature', name: 'Creature', templateId: 'builtin:pf2e-creature' }, { id: 'hazard', name: 'Hazard', templateId: 'builtin:pf2e-hazard' }, { name: 'No template' }] },
      { id: 'kindless', name: 'Kindless', builtIn: false, statblockRoles: [] },
      { name: 'No id', statblockRoles: [{ name: 'Creature', templateId: 'builtin:generic-creature' }] },
    ];
    const atlas = atlasOf({ ...atlasApi(), gameSystems: { list: () => systems } });
    expect(atlas?.systems?.()).toEqual([{ id: PF2E, name: 'Lantern and Blade', roles: [{ name: 'Creature', templateId: 'builtin:pf2e-creature' }, { name: 'Hazard', templateId: 'builtin:pf2e-hazard' }] }]);
    expect(atlasOf({ ...atlasApi(), gameSystems: undefined })?.systems).toBeNull();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(atlasOf({ ...atlasApi(), gameSystems: { list: () => { throw new Error('not yet'); } } })?.systems?.()).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('hands the books to Atlas and lists the whole ones, only where Atlas has every part of them', async () => {
    const upserted: unknown[] = [];
    const taken = vi.fn();
    const books = {
      setProvider: (provider: unknown) => { upserted.push(provider); return taken; },
      upsert: (book: unknown) => { upserted.push(book); return Promise.resolve(); },
      remove: () => Promise.resolve(),
      list: async () => [{ id: 'a', provider: 'atlas-books', name: 'Deep Dwellers', collectionId: 'c1' }, { id: 'b', name: 'Without provider', collectionId: 'c1' }, { id: 'c', provider: 'atlas-books', collectionId: 'c1' }],
    };
    const library = atlasOf({ ...atlasApi(), books });
    library?.books?.setProvider({ id: 'atlas-books' } as never)();
    await library?.books?.upsert({ id: 'a', name: 'Deep Dwellers', collectionId: null, coverPath: null, pdfPath: null, workedAt: 5 });
    expect([taken.mock.calls.length, upserted.length]).toEqual([1, 2]);
    await expect(library?.books?.list()).resolves.toEqual([{ id: 'a', provider: 'atlas-books', name: 'Deep Dwellers', collectionId: 'c1' }]);
    expect(atlasOf({ ...atlasApi(), books: { ...books, list: undefined } })?.books).toBeNull();
  });

  it('opens the asset manager on Atlas\'s Books tab or its Tokens tab and closes it, only where Atlas has both', () => {
    const stand = atlasStandIn();
    const manager = atlasOf(stand.api)?.assetManager;
    stand.api.books.setProvider(PROVIDER); // Without a book provider, Atlas has no Books tab.
    manager?.openBooks();
    manager?.openTokens();
    manager?.close();
    expect([stand.opened, stand.closes.count]).toEqual([['books', 'tokens'], 1]);
    expect(atlasOf({ ...stand.api, assetManager: { ...stand.api.assetManager, close: undefined } })?.assetManager).toBeNull();
  });

  it('opens the Tokens tab with the tokens it names selected, and an Atlas whose tab opens alone on its Tokens tab all the same', () => {
    const stand = atlasStandIn();
    const manager = atlasOf(stand.api)?.assetManager;
    manager?.openTokens(['t1', 'made2']);
    manager?.openTokens([]);
    const older = atlasStandIn({ show: false });
    atlasOf(older.api)?.assetManager?.openTokens(['t1']);
    expect([stand.opened, stand.shows, older.opened]).toEqual([['tokens', 'tokens'], [{ ids: ['t1', 'made2'] }, undefined], ['tokens']]);
  });

  it('gives the layer over an Atlas view with its going and its modal switch, and none where Atlas answers no element or has no views', async () => {
    const el = { nodeType: 1, appendChild: () => undefined };
    const gone: (() => void)[] = [];
    const taken = vi.fn();
    const modal: unknown[] = [];
    const views = { overlayHost: () => Promise.resolve({ el, onGone: (listener: () => void) => { gone.push(listener); return taken; }, setModal: (on: unknown) => modal.push(on) }) };
    const host = await atlasOf({ ...atlasApi(), views })?.views?.overlayHost();
    const heard = vi.fn();
    host?.onGone(heard)();
    gone.forEach((listener) => listener());
    host?.setModal(true);
    host?.setModal(false);
    expect([host?.el, heard.mock.calls.length, taken.mock.calls.length, modal]).toEqual([el, 1, 1, [true, false]]);
    for (const answer of [null, { el: 'div', onGone: () => undefined, setModal: () => undefined }, { el, setModal: () => undefined }, { el, onGone: () => undefined }]) {
      await expect(atlasOf({ ...atlasApi(), views: { overlayHost: () => Promise.resolve(answer) } })?.views?.overlayHost()).resolves.toBeNull();
    }
    expect(atlasOf({ ...atlasApi(), views: undefined })?.views).toBeNull();
  });

  it('shows a picture to the players through Atlas\'s player view, as Atlas takes it, and has none where Atlas has none', async () => {
    const standIn = atlasStandIn();
    const view = atlasOf({ ...standIn.api, apiVersion: { major: 0, minor: 3 } })?.playerView;
    const picture = PNG_HEADER.slice().buffer;
    await view?.showImage(picture, 'Deep Dwellers, page 4');
    await expect(view?.showImage(new Uint8Array([1, 2, 3]).buffer, 'Not a picture')).rejects.toThrow();
    expect(standIn.shown).toEqual([{ image: picture, name: 'Deep Dwellers, page 4' }]);
    // Whether the players were shown it: as Atlas answers, and shown where an older Atlas answers nothing.
    const answering = (answer: unknown): Promise<boolean> | undefined => atlasOf({ ...atlasApi(), playerView: { showImage: () => Promise.resolve(answer) } })?.playerView?.showImage(picture, 'Page');
    expect(await Promise.all([answering(true), answering(false), answering(undefined)])).toEqual([true, false, true]);
    expect(await atlasOf(atlasStandIn({ audience: false }).api)?.playerView?.showImage(picture, 'Page')).toBe(false);
    expect([atlasOf(atlasStandIn({ playerView: false }).api)?.playerView, atlasOf({ ...atlasApi(), playerView: { showImage: 'no call' } })?.playerView]).toEqual([null, null]);
  });

  it('says that an Atlas keeps the picture of a printed page from players only where that Atlas says so itself', () => {
    const kept = (notes: unknown): unknown => atlasOf({ ...atlasApi(), notes })?.keepsPrints;
    expect([kept({ keptFromPlayers: ['atlas-print'] }), kept({ keptFromPlayers: ['other'] }), kept({}), kept(undefined)]).toEqual([true, undefined, undefined, undefined]);
  });

  it('rolls dice through Atlas when present, forwards options, and is null when absent or malformed', () => {
    const standIn = atlasStandIn();
    const dice = atlasOf(standIn.api)?.dice;
    const opts = { label: 'Bestiary', advantage: 'advantage' as const };
    expect([dice?.roll('2d6+3', opts), dice?.roll('   ')]).toEqual([true, false]);
    expect(standIn.rolled).toEqual([{ formula: '2d6+3', options: opts }]);
    const answering = (answer: unknown): boolean | undefined => atlasOf({ ...atlasApi(), dice: { roll: () => answer, rolls: () => [] } })?.dice?.roll('1d20');
    expect([answering(true), answering(false), answering('yes'), answering(undefined)]).toEqual([true, false, false, false]);
    expect([atlasOf(atlasStandIn({ dice: false }).api)?.dice, atlasOf({ ...atlasApi(), dice: { roll: 'no call', rolls: () => [] } })?.dice, atlasOf({ ...atlasApi(), dice: { roll: () => true } })?.dice]).toEqual([null, null, null]);
  });

  it('reads the rolls of a text as Atlas gives them, and none from an answer that is not pieces', () => {
    const pieces = [{ text: 'Hit: ', formula: null }, { text: '2d6 + 3', formula: '2d6+3' }];
    const reading = (answer: unknown): unknown => atlasOf({ ...atlasApi(), dice: { roll: () => true, rolls: () => answer } })?.dice?.rolls('Hit: 2d6 + 3');
    expect([reading(pieces), reading('2d6+3'), reading([{ text: 1, formula: null }])]).toEqual([pieces, [], []]);
  });

  it('makes tokens of its library through Atlas and hands back what Atlas made', async () => {
    const stand = atlasStandIn();
    const library = atlasOf(stand.api);
    const image = PNG_HEADER.buffer;
    await expect(library?.tokens?.create({ collectionId: 'c1', name: 'Aboleth', image, statblockPath: 'Bestiary/Aboleth.md' })).resolves.toEqual({ id: 'made1', imagePath: expect.stringMatching(/^atlas-vtt\/assets\/Aboleth_\d+_[a-z0-9]+\.webp$/) });
    expect(stand.made).toEqual([{ collectionId: 'c1', name: 'Aboleth', image, statblockPath: 'Bestiary/Aboleth.md' }]);
    await expect(library?.tokens?.create({ collectionId: 'c1', name: 'Aboleth', image: new ArrayBuffer(4) })).rejects.toThrow('no PNG');
    await expect(library?.tokens?.newCollection()).resolves.toEqual({ id: 'c2', name: 'Deep dwellers', systemId: null, roles: GENERIC_ROLES });
  });

  it('hands Atlas a token\'s tags and lists them, and reads an Atlas older than tags as one that lists none and makes the token without them', async () => {
    const image = PNG_HEADER.buffer;
    const tagging = atlasOf(atlasStandIn().api)?.tokens;
    const made = await tagging?.create({ collectionId: 'c1', name: 'Wight', image, tags: [' Deep Dwellers ', 'deep dwellers', ''] });
    await tagging?.update(made?.id ?? '', { tags: ['Deep Dwellers', 'Undead'] });
    const older = atlasOf(atlasStandIn({ tags: false }).api)?.tokens;
    const olderMade = await older?.create({ collectionId: 'c1', name: 'Wight', image, tags: ['Deep Dwellers'] });
    const listed = async (tokens: typeof older, id: string | undefined): Promise<unknown> => (await tokens?.list('c1'))?.find((token) => token.id === id)?.tags;
    expect([await listed(tagging, made?.id), await listed(older, olderMade?.id)]).toEqual([['Deep Dwellers', 'Undead'], null]);
    await expect(older?.update(olderMade?.id ?? '', { tags: ['Undead'] })).rejects.toThrow('names no name');
  });

  it('lists a collection\'s tokens through Atlas, the whole ones, and passes on a collection Atlas lacks', async () => {
    const library = atlasOf(atlasApi());
    await expect(library?.tokens?.list('c1')).resolves.toEqual([
      { id: 't1', name: 'Aboleth', imagePath: 'atlas-vtt/assets/Aboleth_1765900000000_k3j7d1.png', statblockPath: 'Bestiary/Aboleth.md', tags: [] },
      { id: 't2', name: 'Bat', imagePath: 'Pictures/Bat.png', statblockPath: null, tags: [] },
    ]);
    await expect(library?.tokens?.list('c9')).rejects.toThrow('no collection');
    const api = atlasApi();
    const { list: _list, ...withoutList } = api.libraryTokens as Record<string, unknown>;
    expect(atlasOf({ ...api, libraryTokens: withoutList })?.tokens).toBeNull();
  });

  it('changes a token through Atlas, which keeps its id, and says when Atlas has no such token', async () => {
    const stand = atlasStandIn();
    const api: Record<string, unknown> = { ...stand.api };
    const library = atlasOf(api);
    await expect(library?.tokens?.update('t1', { name: 'Elder aboleth' })).resolves.toEqual({ id: 't1', imagePath: 'atlas-vtt/assets/Aboleth_1765900000000_k3j7d1.png' });
    await expect(library?.tokens?.update('gone', { name: 'Elder aboleth' })).resolves.toBeNull();
    expect(stand.made).toEqual([{ id: 't1', change: { name: 'Elder aboleth' } }]);
    expect(atlasOf({ ...api, libraryTokens: { create: stand.api.libraryTokens.create, remove: () => Promise.resolve() } })?.tokens).toBeNull();
  });

  it('hands a sheet\'s art and where its choice goes on to Atlas as they are', () => {
    const told: { values: unknown; art?: SheetArt }[] = [];
    const api = { ...atlasApi(), statblocks: { sheet: (_host: HTMLElement, props: (typeof told)[number]) => {
      told.push(props);
      return { update: (next: (typeof told)[number]) => void told.push(next), destroy: () => undefined };
    } } };
    const chosen: ArtChoice[] = [];
    const handle = atlasOf(api)?.sheet?.({} as HTMLElement, { values: { ac: 17 }, onChange: () => undefined, art: { src: 'blob:1', collectionId: 'c1', onChoose: (choice) => void chosen.push(choice) } });
    handle?.update({ values: { ac: 17 }, onChange: () => undefined });
    told[0]?.art?.onChoose({ kind: 'remove' });
    expect([told.map((props) => props.art?.src ?? null), told[0]?.art?.collectionId, chosen]).toEqual([['blob:1', null], 'c1', [{ kind: 'remove' }]]);
  });

  it('reads a choice of Atlas\'s token panel, and nothing that is none', () => {
    const token = { kind: 'token', tokenId: 'old1', imagePath: 'atlas-vtt/assets/ooze.png', name: 'Grey ooze', linkedNote: null };
    expect(artChoiceOf(token)).toEqual(token);
    expect(artChoiceOf({ ...token, linkedNote: 'Bestiary/Ooze.md', extra: 1 })).toEqual({ ...token, linkedNote: 'Bestiary/Ooze.md' });
    expect(artChoiceOf({ kind: 'image', path: 'Art/ooze.png' })).toEqual({ kind: 'image', path: 'Art/ooze.png' });
    expect(artChoiceOf({ kind: 'remove', path: 'x' })).toEqual({ kind: 'remove' });
    for (const none of [null, 'remove', { kind: 'image', path: '' }, { ...token, tokenId: 7 }, { ...token, linkedNote: undefined }, { ...token, imagePath: '' }, { kind: 'crop' }]) expect(artChoiceOf(none)).toBeNull();
  });

  it('leaves out a part Atlas has only half of, and refuses an answer of the wrong shape', async () => {
    const api = atlasApi();
    const halfTokens = atlasOf({ ...api, libraryTokens: { create: () => Promise.resolve({ id: 1 }) } });
    expect(halfTokens?.tokens).toBeNull();
    expect(halfTokens?.sheet).not.toBeNull();
    const bad = atlasOf({
      ...api,
      statblocks: { templates: () => 'all of them', sheet: () => ({ update: () => undefined }) },
      libraryTokens: { list: () => Promise.resolve('all of them'), create: () => Promise.resolve({ id: 't1' }), update: () => Promise.resolve({ imagePath: 1 }), remove: () => Promise.resolve() },
      collections: { list: () => null, defaultId: () => 3, createWithDialog: () => Promise.resolve(undefined) },
    });
    expect(() => bad?.sheet?.({} as HTMLElement, { values: {}, onChange: () => undefined })).toThrow();
    expect(bad?.tokens?.collections()).toEqual([]);
    expect(bad?.tokens?.defaultCollection()).toBeNull();
    await expect(bad?.tokens?.newCollection()).resolves.toBeNull();
    await expect(bad?.tokens?.create({ collectionId: 'c1', name: 'Aboleth', image: new ArrayBuffer(1) })).rejects.toThrow();
    await expect(bad?.tokens?.update('t1', { name: 'Aboleth' })).rejects.toThrow();
    await expect(bad?.tokens?.list('c1')).rejects.toThrow();
  });

  it('takes the ring Atlas names over a token\'s picture, and none where Atlas has none or names it wrongly', () => {
    const api = atlasApi();
    const tokens = api.libraryTokens as Record<string, unknown>;
    const ring = { opening: { x: 0.5, y: 0.478, radius: 0.323 }, outer: { x: 0.5, y: 0.5, radius: 0.452 } };
    expect(atlasOf({ ...api, libraryTokens: { ...tokens, ring: () => ring } })?.tokens?.ring()).toEqual(ring);
    const pictured = (picture: unknown): unknown => atlasOf({ ...api, libraryTokens: { ...tokens, ring: () => ({ ...ring, picture }) } })?.tokens?.ring();
    expect(pictured('data:image/webp;base64,UklGRg==')).toEqual({ ...ring, picture: 'data:image/webp;base64,UklGRg==' });
    expect([pictured(''), pictured(7), pictured(null)]).toEqual([ring, ring, ring]);
    expect(atlasOf(api)?.tokens?.ring()).toEqual(atlasStandIn().api.libraryTokens.ring());
    for (const wrong of [() => null, () => ({ opening: ring.opening }), () => ({ ...ring, opening: { ...ring.opening, radius: 0 } }), () => ({ ...ring, outer: { ...ring.outer, x: Number.NaN } }), () => { throw new Error('no ring'); }]) {
      const library = atlasOf({ ...api, libraryTokens: { ...tokens, ring: wrong } });
      expect(library?.tokens).not.toBeNull();
      expect(library?.tokens?.ring()).toBeNull();
    }
    const older = Object.fromEntries(Object.entries(tokens).filter(([key]) => key !== 'ring'));
    expect(atlasOf({ ...api, libraryTokens: older })?.tokens?.ring()).toBeNull();
  });

  it('reads the ring Atlas answers at each read, the user being free to change it, and keeps the last answer\'s object while Atlas answers the same', () => {
    const api = atlasApi();
    const tokens = api.libraryTokens as Record<string, unknown>;
    const iron = { opening: { x: 0.5, y: 0.478, radius: 0.323 }, outer: { x: 0.5, y: 0.5, radius: 0.452 }, picture: 'data:image/webp;base64,aXJvbg==' };
    const gold = { opening: { x: 0.5, y: 0.45, radius: 0.3 }, outer: { x: 0.5, y: 0.5, radius: 0.48 }, picture: 'data:image/webp;base64,Z29sZA==' };
    let now: unknown = iron;
    let asked = 0;
    const library = atlasOf({ ...api, libraryTokens: { ...tokens, ring: () => { asked++; return structuredClone(now); } } })?.tokens;
    const first = library?.ring();
    expect(first).toEqual(iron);
    expect(library?.ring()).toBe(first);
    now = gold;
    const changed = library?.ring();
    expect(changed).toEqual(gold);
    now = { ...gold, picture: 'data:image/webp;base64,Z29sZDI=' };
    expect(library?.ring()).toEqual(now);
    now = null;
    expect(library?.ring()).toBeNull();
    expect(asked).toBe(5);
  });

  it('is read once where Atlas announces the API the importer found already, the importer having loaded first', () => {
    const api = atlasApi();
    const { app, fire } = fakeApp(api);
    const watch = new AtlasWatch(app);
    let heard = 0;
    watch.subscribe(() => heard++);
    watch.start();
    const found = watch.getSnapshot();
    fire('atlas-vtt:api-ready', api);
    expect(heard).toBe(1);
    expect(watch.getSnapshot()).toBe(found);
  });

  it('is followed as Atlas comes, goes and comes anew, each time read afresh', () => {
    const { app, fire } = fakeApp(undefined);
    const watch = new AtlasWatch(app);
    let heard = 0;
    watch.subscribe(() => heard++);
    watch.start();
    expect(watch.getSnapshot()).toBeNull();
    fire('atlas-vtt:api-ready', { ...atlasApi(), books: undefined });
    expect(watch.getSnapshot()?.tokens).not.toBeNull();
    expect(watch.getSnapshot()?.books).toBeNull();
    fire('atlas-vtt:api-unload');
    expect(watch.getSnapshot()).toBeNull();
    fire('atlas-vtt:api-ready', { ...atlasApi(), books: { setProvider: () => undefined, upsert: () => undefined, remove: () => undefined, list: () => [] } });
    expect(watch.getSnapshot()?.books).not.toBeNull();
    expect(heard).toBe(3);
    watch.stop();
    expect(atlasOf(atlasApi())?.sheet).not.toBeNull();
  });
});

describe('the statblock templates', () => {
  it('are Atlas\'s list, in its order and under its names, with the vault\'s that Atlas does not list yet after them', async () => {
    const api = { ...atlasApi(), statblocks: { templates: () => [{ id: SHIPS_ID, name: 'Sea ships', builtIn: false }, { id: FIVE_E, name: '5E monster', builtIn: true }, { id: 'gone', name: 'Not in the vault', builtIn: false }] } };
    const atlas = atlasOf(api);
    const listed = [{ id: SHIPS_ID, name: 'Sea ships', builtIn: false }, { id: FIVE_E, name: '5E monster', builtIn: true }, { id: 'gone', name: 'Not in the vault', builtIn: false }];
    const expected = [`${SHIPS_ID} Sea ships`, `${FIVE_E} 5E monster`];
    expect(await templatesOf(watching(api, SHIPS))).toEqual(expected);
    expect(await templatesOf(atlasSource(atlas, { app: memoryApp(SHIPS).app, listed }))).toEqual(expected);
    const onlyBuiltIns = [{ id: FIVE_E, name: '5E monster', builtIn: true }];
    expect(await templatesOf(atlasSource(atlas, { app: memoryApp(SHIPS).app, listed: onlyBuiltIns }))).toEqual([`${FIVE_E} 5E monster`, `${SHIPS_ID} Ships`]);
    expect(await templatesOf(watching(atlasApi(), SHIPS))).toEqual([`${FIVE_E} 5E monster`, `${SHIPS_ID} Ships`]);
  });

  it('are the vault\'s without Atlas, or where Atlas lists none or fails to', async () => {
    const vault = [`${FIVE_E} 5E (2024 rules)`, `${SHIPS_ID} Ships`];
    expect(await templatesOf(watching(undefined, SHIPS))).toEqual(vault);
    expect(await templatesOf(atlasSource(null, { app: memoryApp(SHIPS).app, listed: [{ id: SHIPS_ID, name: 'Sea ships', builtIn: false }] }))).toEqual(vault);
    expect(await templatesOf(watching({ ...atlasApi(), statblocks: { sheet: () => ({ update: () => undefined, destroy: () => undefined }) } }, SHIPS))).toEqual(vault);
    expect(await templatesOf(watching({ ...atlasApi(), statblocks: { templates: () => 'all of them' } }, SHIPS))).toEqual(vault);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await templatesOf(watching({ ...atlasApi(), statblocks: { templates: () => { throw new Error('not yet'); } } }, SHIPS))).toEqual(vault);
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('follow Atlas as it comes and goes', async () => {
    const source = atlasSource(null, { app: memoryApp(SHIPS).app, listed: [{ id: SHIPS_ID, name: 'Sea ships', builtIn: false }] });
    expect(await templatesOf(source)).toContain(`${SHIPS_ID} Ships`);
    source.set(atlasWith({}));
    expect(await templatesOf(source)).toContain(`${SHIPS_ID} Sea ships`);
    source.set(null);
    expect(await templatesOf(source)).toContain(`${SHIPS_ID} Ships`);
  });
});
