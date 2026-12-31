import { describe, expect, it } from 'vitest';
import { tokenLibraryOf, type TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { TokenRing } from '../../src/atlas/tokenRing';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { pictureScale } from '../../src/scanJob/book/pictures';
import { TEMPLATE_FOLDER } from '../../src/atlas/vaultTemplates';
import { ART, BAT, book, bytesOf, FIVE_E, frontmatterOf, pictures, save } from './bookSaveSupport';
import { memoryVault, tokenLibrary, type MemoryVault } from './scanFixtures';

describe('saving a book', () => {
  it('writes a note per ticked statblock with its values as edited, its art beside it, and the tokens', async () => {
    const vault = memoryVault();
    const { draw } = pictures();
    const draft = book(
      { type: 'toggle', id: 'statblock-3' },
      { type: 'setField', id: 'statblock-1', key: 'ac', value: 18 },
      { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } },
      { type: 'addToken', name: 'Cave bat', crop: BAT },
      { type: 'addToken', name: '', crop: BAT },
    );
    const saved = await save(vault, draft, draw);
    expect(saved.failed).toBe(0);
    expect([...vault.files.keys()].sort()).toEqual(['Bestiary/Aboleth.md', 'Bestiary/Ogre.md']);
    expect([...vault.pictures.keys()].sort()).toEqual(['Bestiary/art/Aboleth.png', 'Bestiary/tokens/Cave bat.png', 'Bestiary/tokens/Token.png']);
    const aboleth = frontmatterOf(vault.files.get('Bestiary/Aboleth.md'));
    expect(aboleth).toMatchObject({ statblock: true, 'atlas-template': FIVE_E, name: 'Aboleth', image: 'Bestiary/art/Aboleth.png', ac: 18 });
    expect(frontmatterOf(vault.files.get('Bestiary/Ogre.md'))).not.toHaveProperty('image');
    expect(new TextDecoder().decode(vault.pictures.get('Bestiary/art/Aboleth.png'))).toBe('png 1 300 80 400 180');
    expect(saved.draft.saved.map((file) => file.of.kind).sort()).toEqual(['art', 'note', 'note', 'token', 'token']);
  });

  it('draws a statblock\'s art from the page its square was drawn on, whichever page the statblock is on', async () => {
    const vault = memoryVault();
    const { draw } = pictures();
    const elsewhere: Crop = { page: 4, rect: [20, 30, 120, 130] };
    const saved = await save(vault, book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: elsewhere } }), draw);
    expect(saved.failed).toBe(0);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ image: 'Bestiary/art/Aboleth.png' });
    expect(new TextDecoder().decode(vault.pictures.get('Bestiary/art/Aboleth.png'))).toBe('png 4 20 30 120 130');
  });

  it('writes nothing twice when saved again', async () => {
    const vault = memoryVault();
    const { draw, drawn } = pictures();
    const first = await save(vault, book({ type: 'setArt', id: 'statblock-5', art: { kind: 'crop', crop: ART } }, { type: 'addToken', name: 'Cave bat', crop: BAT }), draw, 'new');
    const files = new Map(vault.files);
    const again = await save(vault, first.draft, draw, 'new');
    expect(again.failed).toBe(0);
    expect(drawn).toHaveLength(2);
    expect(vault.files).toEqual(files);
    expect([...vault.files.keys()].filter((path) => path.startsWith(TEMPLATE_FOLDER))).toHaveLength(1);
    expect(again.draft.saved).toEqual(first.draft.saved);
  });

  it('goes on after a save that could not draw a picture, without a second note', async () => {
    const vault = memoryVault();
    const failing = pictures([ART]);
    const first = await save(vault, book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), failing.draw);
    expect(first.failed).toBe(1);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).not.toHaveProperty('image');
    const second = await save(vault, first.draft, pictures().draw);
    expect(second.failed).toBe(0);
    expect([...vault.files.keys()].sort()).toEqual(['Bestiary/Aboleth.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ image: 'Bestiary/art/Aboleth.png' });
  });

  it('brings the vault to the draft as it is now, leaves a file the user changed, and keeps what it made of an unticked statblock', async () => {
    const vault = memoryVault();
    const { draw } = pictures();
    const first = await save(vault, book({ type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }), draw);
    vault.files.set('Bestiary/Ogre.md', `${vault.files.get('Bestiary/Ogre.md') ?? ''}My own lines.\n`);
    const changed = [
      { type: 'toggle', id: 'statblock-3' },
      { type: 'setField', id: 'statblock-1', key: 'hp', value: 160 },
      { type: 'setField', id: 'statblock-5', key: 'hp', value: 90 },
    ] satisfies DraftAction[];
    const second = await save(vault, changed.reduce(draftReducer, first.draft), draw);
    expect(second.failed).toBe(0);
    expect([...vault.files.keys()].sort()).toEqual(['Bestiary/Aboleth.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
    expect([vault.trashed, vault.pictures.has('Bestiary/art/Goblin.png')]).toEqual([[], true]);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ hp: 160 });
    expect(vault.files.get('Bestiary/Ogre.md')).toContain('My own lines.');
  });

  it('writes a copy of a kind\'s template that takes the fields it lacks, which its notes name, once', async () => {
    const vault = memoryVault();
    const { draw } = pictures();
    const draft = book({ type: 'chooseTemplate', id: 'statblock-3', templateId: 'builtin:generic-creature' });
    const first = await save(vault, draft, draw, 'extended');
    expect(first.failed).toBe(0);
    const copy = first.draft.saved.find((file) => file.of.kind === 'template' && file.of.for === 'builtin:generic-creature');
    expect(copy?.templateId).toBeDefined();
    expect(copy?.templateId).not.toBe('builtin:generic-creature');
    expect(frontmatterOf(vault.files.get('Bestiary/Goblin.md'))).toMatchObject({ 'atlas-template': copy?.templateId });
    expect(vault.files.get(copy?.path ?? '')).toContain('"name"');
    const templateFiles = [...vault.files.keys()].filter((path) => path.startsWith(TEMPLATE_FOLDER));
    const again = await save(vault, first.draft, draw, 'extended');
    expect([again.failed, [...vault.files.keys()].filter((path) => path.startsWith(TEMPLATE_FOLDER))]).toEqual([0, templateFiles]);
    // Left out, the kind's notes name its template as it is.
    const plain = memoryVault();
    await save(plain, draft, draw, 'with');
    expect(frontmatterOf(plain.files.get('Bestiary/Goblin.md'))).toMatchObject({ 'atlas-template': 'builtin:generic-creature' });
  });

  it('names each note\'s own template, and writes a made template once, where a note names it', async () => {
    const vault = memoryVault();
    const { draw } = pictures();
    const mixed = await save(vault, book({ type: 'chooseTemplate', id: 'statblock-3', templateId: 'builtin:generic-creature' }), draw, 'new');
    const made = mixed.draft.saved.find((file) => file.of.kind === 'template')?.templateId;
    expect(made).toBeDefined();
    expect(frontmatterOf(vault.files.get('Bestiary/Goblin.md'))).toMatchObject({ 'atlas-template': 'builtin:generic-creature' });
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ 'atlas-template': made });
    expect([...vault.files.keys()].filter((path) => path.startsWith(TEMPLATE_FOLDER))).toHaveLength(1);
    // Every statblock with a template of the library: the template made for the book is not written.
    const elsewhere = memoryVault();
    const own = ['statblock-1', 'statblock-3', 'statblock-5'].map((id): DraftAction => ({ type: 'chooseTemplate', id, templateId: FIVE_E }));
    const saved = await save(elsewhere, book(...own), draw, 'new');
    expect(saved.failed).toBe(0);
    expect([...elsewhere.files.keys()].filter((path) => path.startsWith(TEMPLATE_FOLDER))).toEqual([]);
    expect(frontmatterOf(elsewhere.files.get('Bestiary/Ogre.md'))).toMatchObject({ 'atlas-template': FIVE_E });
  });

  it('gives a token made after one was taken out a picture of its own, never the one saved for the token taken out, which stays', async () => {
    const vault = memoryVault();
    const WOLF: Crop = { page: 6, rect: [0, 0, 64, 64] };
    const first = await save(vault, book({ type: 'addToken', name: 'Cave bat', crop: BAT }, { type: 'addToken', name: 'Wolf', crop: WOLF }), pictures().draw);
    const swapped = ([{ type: 'removeToken', id: 't2' }, { type: 'addToken', name: 'Orc', crop: ART }] satisfies DraftAction[]).reduce(draftReducer, first.draft);
    expect(swapped.tokens.map((token) => token.id)).not.toContain('t2');
    const second = await save(vault, swapped, pictures().draw);
    expect(second.failed).toBe(0);
    expect([...vault.pictures.keys()].sort()).toEqual(['Bestiary/tokens/Cave bat.png', 'Bestiary/tokens/Orc.png', 'Bestiary/tokens/Wolf.png']);
    expect([vault.trashed, new TextDecoder().decode(vault.pictures.get('Bestiary/tokens/Orc.png'))]).toEqual([[], 'png 1 300 80 400 180']);
  });

  it('forgets the picture of a token taken out of the book, so one drawn anew after the user threw it away has its name', async () => {
    const vault = memoryVault();
    const first = await save(vault, book({ type: 'addToken', name: 'Wolf', crop: BAT }), pictures().draw);
    const second = await save(vault, draftReducer(first.draft, { type: 'removeToken', id: 't1' }), pictures().draw);
    expect([second.draft.saved.filter((file) => file.of.kind === 'token'), vault.pictures.has('Bestiary/tokens/Wolf.png')]).toEqual([[], true]);
    vault.pictures.delete('Bestiary/tokens/Wolf.png');
    await save(vault, draftReducer(second.draft, { type: 'addToken', name: 'Wolf', crop: BAT }), pictures().draw);
    expect([...vault.pictures.keys()].filter((path) => path.startsWith('Bestiary/tokens/'))).toEqual(['Bestiary/tokens/Wolf.png']);
  });

  it('numbers a name the folder has, and names the art after its note', async () => {
    const vault = memoryVault({ 'Bestiary/Goblin.md': 'A note of the user.' });
    const second = book({ type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } });
    await save(vault, second, pictures().draw);
    expect(vault.files.get('Bestiary/Goblin.md')).toBe('A note of the user.');
    expect(frontmatterOf(vault.files.get('Bestiary/Goblin 2.md'))).toMatchObject({ name: 'Goblin', image: 'Bestiary/art/Goblin 2.png' });
  });
});

describe('saving art chosen from the vault', () => {
  const OGRE: DraftAction = { type: 'setArt', id: 'statblock-5', art: { kind: 'vault', path: 'Art/Ogre.webp' } };

  function withOgre(): MemoryVault {
    const vault = memoryVault();
    vault.pictures.set('Art/Ogre.webp', bytesOf('webp ogre'));
    return vault;
  }

  it('names the vault\'s picture in the note where there is no library, and draws no picture for it', async () => {
    const vault = withOgre();
    const { draw, drawn } = pictures();
    const saved = await save(vault, book(OGRE), draw);
    expect(saved.failed).toBe(0);
    expect(frontmatterOf(vault.files.get('Bestiary/Ogre.md'))).toMatchObject({ image: 'Art/Ogre.webp' });
    expect([drawn, [...vault.pictures.keys()], saved.draft.saved.map((file) => file.of.kind)]).toEqual([[], ['Art/Ogre.webp'], ['note', 'note', 'note']]);
  });

  it('moves the picture an earlier save drew to the trash once the art comes from the vault, and never the vault\'s own', async () => {
    const vault = withOgre();
    const first = await save(vault, book({ type: 'setArt', id: 'statblock-5', art: { kind: 'crop', crop: ART } }), pictures().draw);
    const second = await save(vault, draftReducer(first.draft, OGRE), pictures().draw);
    expect(second.failed).toBe(0);
    expect(vault.trashed).toEqual(['Bestiary/art/Ogre.png']);
    expect(frontmatterOf(vault.files.get('Bestiary/Ogre.md'))).toMatchObject({ image: 'Art/Ogre.webp' });
    expect(vault.pictures.has('Art/Ogre.webp')).toBe(true);
  });

  it('makes a token of the vault\'s picture in Atlas\'s library, and gives it another picture in place', async () => {
    const vault = withOgre();
    vault.pictures.set('Art/Big ogre.png', bytesOf('png big ogre'));
    const library = tokenLibrary();
    const first = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, OGRE), pictures().draw, 'with', library);
    expect(first.failed).toBe(0);
    expect(library.made).toEqual([{ collectionId: 'c1', key: expect.any(String), name: 'Ogre', image: 'webp ogre', statblockPath: 'Bestiary/Ogre.md' }]);
    expect(frontmatterOf(vault.files.get('Bestiary/Ogre.md'))).toMatchObject({ image: 'Atlas/tokens/Ogre 1.png' });
    await save(vault, first.draft, pictures().draw, 'with', library);
    expect(library.made).toHaveLength(1);
    const other = await save(vault, draftReducer(first.draft, { type: 'setArt', id: 'statblock-5', art: { kind: 'vault', path: 'Art/Big ogre.png' } }), pictures().draw, 'with', library);
    expect([library.removed, library.made.map((token) => token.image), library.updated]).toEqual([[], ['webp ogre'], [{ id: 't1', change: { image: 'png big ogre' } }]]);
    expect(other.draft.library.map((token) => token.tokenId)).toEqual(['t1']);
  });

  it('goes on where the vault\'s picture is gone', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const saved = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, OGRE), pictures().draw, 'with', library);
    expect(saved.failed).toBe(1);
    expect(frontmatterOf(vault.files.get('Bestiary/Ogre.md'))).not.toHaveProperty('image');
  });
});

describe('saving a book into Atlas\'s library', () => {
  const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };

  it('makes a token of the collection for each statblock\'s art and each token, and names its picture in the note', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const draft = book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'addToken', name: 'Cave bat', crop: BAT }, { type: 'addToken', name: ' ', crop: BAT });
    const saved = await save(vault, draft, pictures().draw, 'with', library);
    expect(saved.failed).toBe(0);
    expect(library.made).toEqual([
      { collectionId: 'c1', key: expect.any(String), name: 'Aboleth', image: 'png 1 300 80 400 180', statblockPath: 'Bestiary/Aboleth.md' },
      { collectionId: 'c1', key: expect.any(String), name: 'Cave bat', image: 'png 4 10 10 74 74' },
      { collectionId: 'c1', key: expect.any(String), name: 'Token', image: 'png 4 10 10 74 74' },
    ]);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ image: 'Atlas/tokens/Aboleth 1.png' });
    expect(vault.pictures.size).toBe(0);
    expect([...vault.folders].filter((folder) => folder.startsWith('Bestiary/'))).toEqual([]);
    expect(saved.draft.library.map((token) => [token.of.kind, token.tokenId])).toEqual([['art', 't1'], ['token', 't2'], ['token', 't3']]);
    expect(saved.draft.saved.map((file) => file.of.kind)).toEqual(['note', 'note', 'note']);
  });

  it('puts pictures into folders where Atlas has no library, or no collection is chosen', async () => {
    const vault = memoryVault();
    await save(vault, book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), pictures().draw, 'with', null);
    expect([...vault.pictures.keys()]).toEqual(['Bestiary/art/Aboleth.png']);
    const without = memoryVault();
    const library = tokenLibrary();
    await save(without, book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), pictures().draw, 'with', library);
    expect([library.made, [...without.pictures.keys()]]).toEqual([[], ['Bestiary/art/Aboleth.png']]);
  });

  it('makes no second token when saved again, changes in place one whose square changed, and leaves a token removed from the book in Atlas', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'addToken', name: 'Cave bat', crop: BAT }), pictures().draw, 'with', library);
    const again = await save(vault, first.draft, pictures().draw, 'with', library);
    expect([library.made.length, library.removed, again.draft.library]).toEqual([2, [], first.draft.library]);
    const moved: Crop = { page: 1, rect: [310, 90, 400, 180] };
    const changed = await save(vault, ([{ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: moved } }, { type: 'removeToken', id: 't1' }] satisfies DraftAction[]).reduce(draftReducer, again.draft), pictures().draw, 'with', library);
    expect(changed.failed).toBe(0);
    expect(library.removed).toEqual([]);
    expect(library.made.map((token) => token.image)).toEqual(['png 1 300 80 400 180', 'png 4 10 10 74 74']);
    expect(library.updated).toEqual([{ id: 't1', change: { image: 'png 1 310 90 400 180' } }]);
    expect(changed.draft.library.map((token) => token.tokenId)).toEqual(['t1', 't2']);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ image: 'Atlas/tokens/Aboleth 1.png' });
  });

  it('goes on after a token Atlas could not make, without a second token for the others', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    library.refuse.add('Aboleth');
    const draft = book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: BAT } });
    const first = await save(vault, draft, pictures().draw, 'with', library);
    expect(first.failed).toBe(1);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).not.toHaveProperty('image');
    const second = await save(vault, first.draft, pictures().draw, 'with', library);
    expect(second.failed).toBe(0);
    expect(library.made.map((token) => token.name)).toEqual(['Goblin', 'Aboleth']);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ image: 'Atlas/tokens/Aboleth 2.png' });
  });

  it('moves a picture an earlier save wrote to the trash once its token is in the library', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), pictures().draw, 'with', null);
    const second = await save(vault, first.draft, pictures().draw, 'with', library);
    expect(second.failed).toBe(0);
    expect(vault.trashed).toEqual(['Bestiary/art/Aboleth.png']);
    expect(second.draft.saved.map((file) => file.of.kind)).toEqual(['note', 'note', 'note']);
    expect(frontmatterOf(vault.files.get('Bestiary/Aboleth.md'))).toMatchObject({ image: 'Atlas/tokens/Aboleth 1.png' });
  });
});

describe('saving a book into Atlas\'s library with its ring', () => {
  const RING: TokenRing = { opening: { x: 0.5, y: 0.375, radius: 0.25 }, outer: { x: 0.5, y: 0.5, radius: 0.45 } };

  it('draws each square grown so that its circle is the ring\'s opening, past the page\'s edge where it reaches it', async () => {
    const vault = memoryVault();
    const library = tokenLibrary(undefined, RING);
    const { draw, drawn } = pictures();
    const saved = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }, { type: 'addToken', name: 'Cave bat', crop: BAT }), draw, 'with', library);
    expect(saved.failed).toBe(0);
    expect(drawn).toEqual([{ page: 1, rect: [250, 55, 450, 255] }, { page: 4, rect: [-22, -6, 106, 122] }]);
    expect(library.made.map((token) => token.image)).toEqual(['png 1 250 55 450 255', 'png 4 -22 -6 106 122']);
  });

  /** Atlas's library read as Atlas hands it (`tokenLibraryOf`), its ring whatever `now` says at each ask, a new object each time as Atlas makes it. */
  function changingRing(first: TokenRing): { stand: ReturnType<typeof tokenLibrary>; library: TokenLibrary; set: (ring: TokenRing) => void } {
    const stand = tokenLibrary();
    let now = first;
    const library = tokenLibraryOf({
      collections: { list: () => stand.collections(), defaultId: () => stand.defaultCollection(), createWithDialog: () => stand.newCollection() },
      libraryTokens: { list: stand.list, create: stand.create, update: stand.update, remove: stand.remove, ring: () => structuredClone(now) },
    });
    if (!library) throw new Error('No library.');
    return { stand, library, set: (ring) => { now = ring; } };
  }

  /** A ring whose opening is the whole picture: a square is drawn as framed. */
  const OPEN: TokenRing = { opening: { x: 0.5, y: 0.5, radius: 0.5 }, outer: { x: 0.5, y: 0.5, radius: 0.5 } };
  const SECOND: Crop = { page: 6, rect: [100, 100, 164, 164] };

  it('crops and records the ring Atlas answers at each save: a ring the user changed between two saves is the next save\'s', async () => {
    const vault = memoryVault();
    const { stand, library, set } = changingRing(RING);
    const { draw, drawn } = pictures();
    const first = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, { type: 'addToken', name: 'Cave bat', crop: BAT }), draw, 'with', library);
    expect([drawn, first.draft.library.map((token) => token.made.ring)]).toEqual([[{ page: 4, rect: [-22, -6, 106, 122] }], ['0.5000,0.3750,0.2500']]);
    set(OPEN);
    const second = await save(vault, first.draft, draw, 'with', library);
    expect(drawn.at(-1)).toEqual(BAT);
    expect(stand.updated.map((each) => [each.id, each.change.image])).toEqual([['t1', 'png 4 10 10 74 74']]);
    expect(second.draft.library.map((token) => token.made.ring)).toEqual(['0.5000,0.5000,0.5000']);
  });

  it('crops and records one ring all through a save, though the user changes it while the save runs', async () => {
    const vault = memoryVault();
    const { stand, library, set } = changingRing(RING);
    const { draw, drawn } = pictures();
    const changing = async (crop: Crop): Promise<ArrayBuffer> => {
      const picture = draw(crop);
      set(OPEN);
      return picture;
    };
    const saved = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, { type: 'addToken', name: 'Cave bat', crop: BAT }, { type: 'addToken', name: 'Gnoll', crop: SECOND }), changing, 'with', library);
    expect(drawn).toEqual([{ page: 4, rect: [-22, -6, 106, 122] }, { page: 6, rect: [68, 84, 196, 212] }]);
    expect([stand.made.length, saved.draft.library.map((token) => token.made.ring)]).toEqual([2, ['0.5000,0.3750,0.2500', '0.5000,0.3750,0.2500']]);
    // The next save takes the ring the user chose, and draws both again for it.
    await save(vault, saved.draft, draw, 'with', library);
    expect(drawn.slice(2)).toEqual([BAT, SECOND]);
  });

  it('draws pictures into folders as framed, where no token is made', async () => {
    const vault = memoryVault();
    const { draw, drawn } = pictures();
    await save(vault, book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), draw, 'with', tokenLibrary(undefined, RING));
    expect(drawn).toEqual([ART]);
  });
});

describe('a saved picture', () => {
  it('is drawn at the scan\'s resolution, at least 512 and at most 2048 pixels on its side', () => {
    expect(200 * pictureScale(200)).toBeCloseTo(200 * 300 / 72);
    expect(40 * pictureScale(40)).toBe(512);
    expect(600 * pictureScale(600)).toBe(2048);
  });
});
