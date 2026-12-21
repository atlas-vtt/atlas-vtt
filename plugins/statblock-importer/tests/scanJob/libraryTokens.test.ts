import { describe, expect, it } from 'vitest';
import type { TokenRing } from '../../src/atlas/tokenRing';
import type { BookDraft, Crop } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { ART, BAT, book, bytesOf, frontmatterOf, pictures, save } from './bookSaveSupport';
import { memoryVault, tokenLibrary } from './scanFixtures';

const MOVED: Crop = { page: 1, rect: [310, 90, 400, 180] };
const ABOLETH = 'Bestiary/Aboleth.md';
const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const WITH_ART: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };

function apply(draft: BookDraft, ...actions: DraftAction[]): BookDraft {
  return actions.reduce(draftReducer, draft);
}

describe('a library token a save made, when the book asks otherwise of it', () => {
  it('gets new art in place: the same token, never taken out, its note naming the same picture', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book(IN_MONSTERS, WITH_ART), pictures().draw, 'with', library);
    const second = await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: MOVED } }), pictures().draw, 'with', library);
    expect(second.failed).toBe(0);
    expect([library.made.length, library.removed, library.updated]).toEqual([1, [], [{ id: 't1', change: { image: 'png 1 310 90 400 180' } }]]);
    expect(second.draft.library).toEqual([{ ...first.draft.library[0], made: { ...first.draft.library[0]?.made, art: '1|310.00,90.00,400.00,180.00' } }]);
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Atlas/tokens/Aboleth 1.png' });
  });

  it('is renamed without a picture where only its name changed', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const { draw, drawn } = pictures();
    const first = await save(vault, book(IN_MONSTERS, WITH_ART, { type: 'addToken', name: 'Cave bat', crop: BAT }), draw, 'with', library);
    await save(vault, apply(first.draft, { type: 'renameToken', id: 't1', name: 'Giant bat' }, { type: 'setField', id: 'statblock-1', key: 'name', value: 'Elder aboleth' }), draw, 'with', library);
    expect(library.updated).toEqual([{ id: 't1', change: { name: 'Elder aboleth' } }, { id: 't2', change: { name: 'Giant bat' } }]);
    expect([drawn.length, library.made.length, library.removed]).toEqual([2, 2, []]);
  });

  it('is made anew where the user deleted it in Atlas', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book(IN_MONSTERS, WITH_ART), pictures().draw, 'with', library);
    library.gone.add('t1');
    const second = await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: MOVED } }), pictures().draw, 'with', library);
    expect(second.failed).toBe(0);
    expect([library.made.map((token) => token.image), library.removed]).toEqual([['png 1 300 80 400 180', 'png 1 310 90 400 180'], []]);
    expect(second.draft.library.map((token) => token.tokenId)).toEqual(['t2']);
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Atlas/tokens/Aboleth 2.png' });
  });

  it('stays in its collection when another is chosen, where only new tokens go', async () => {
    const vault = memoryVault();
    const library = tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Deep dwellers' }]);
    const first = await save(vault, book(IN_MONSTERS, WITH_ART), pictures().draw, 'with', library);
    const second = await save(vault, apply(first.draft, { type: 'chooseCollection', collectionId: 'c2' }, { type: 'addToken', name: 'Cave bat', crop: BAT }), pictures().draw, 'with', library);
    expect(second.failed).toBe(0);
    expect([library.made.map((token) => [token.name, token.collectionId]), library.updated, library.removed]).toEqual([[['Aboleth', 'c1'], ['Cave bat', 'c2']], [], []]);
    expect(second.draft.library.map((token) => token.tokenId)).toEqual(['t1', 't2']);
  });

  it('of a draft that kept one fingerprint of it, is changed once and then left', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book(IN_MONSTERS, WITH_ART), pictures().draw, 'with', library);
    const older = JSON.parse(JSON.stringify(draftFile(first.draft))) as { library: { made: unknown }[] };
    for (const token of older.library) token.made = '["1|300.00,80.00,400.00,180.00","c1","Aboleth","Bestiary/Aboleth.md"]';
    const parsed = parseDraft(JSON.stringify(older), first.draft.pdf.sha256);
    if (!parsed) throw new Error('The older draft did not parse.');
    const second = await save(vault, parsed, pictures().draw, 'with', library);
    await save(vault, second.draft, pictures().draw, 'with', library);
    expect([library.made.length, library.removed, library.updated.map((each) => each.id)]).toEqual([1, [], ['t1']]);
    expect(second.draft.library).toEqual(first.draft.library);
  });
});

describe('a library token Atlas names a ring for', () => {
  const RING: TokenRing = { opening: { x: 0.5, y: 0.375, radius: 0.25 }, outer: { x: 0.5, y: 0.5, radius: 0.45 } };

  it('is drawn from its square grown so that the circle framed is the ring\'s opening, when made and when its square moves', async () => {
    const vault = memoryVault();
    const library = tokenLibrary(undefined, RING);
    const first = await save(vault, book(IN_MONSTERS, WITH_ART), pictures().draw, 'with', library);
    await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: MOVED } }), pictures().draw, 'with', library);
    expect(library.made.map((token) => token.image)).toEqual(['png 1 250 55 450 255']);
    expect(library.updated).toEqual([{ id: 't1', change: { image: 'png 1 265 67.5 445 247.5' } }]);
  });

  it('is drawn from the vault\'s picture as it is', async () => {
    const vault = memoryVault();
    vault.pictures.set('Art/aboleth.png', bytesOf('vault aboleth'));
    const library = tokenLibrary(undefined, RING);
    await save(vault, book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/aboleth.png' } }), pictures().draw, 'with', library);
    expect(library.made.map((token) => token.image)).toEqual(['vault aboleth']);
  });
});

