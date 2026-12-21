import { describe, expect, it, vi } from 'vitest';
import type { BookDraft, Crop } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { noteImage } from '../../src/scanJob/noteText';
import { ART, book, bytesOf, frontmatterOf, pictures, propertiesOf, save } from './bookSaveSupport';
import { memoryVault, tokenLibrary, type MemoryVault } from './scanFixtures';

const MOVED: Crop = { page: 1, rect: [310, 90, 400, 180] };
const ABOLETH = 'Bestiary/Aboleth.md';
const WITH_ART: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };
const VAULT_ART: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/Aboleth.webp' } };

function apply(draft: BookDraft, ...actions: DraftAction[]): BookDraft {
  return actions.reduce(draftReducer, draft);
}

/** The user's own lines under the note: it is changed since it was written. */
function changeByHand(vault: MemoryVault, path: string, change: (text: string) => string = (text) => `${text}My own lines.\n`): void {
  vault.files.set(path, change(vault.files.get(path) ?? ''));
}

describe('a note whose art could not be made in a save', () => {
  it('keeps the picture it names and takes the values, where nobody changed it', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    const second = await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: MOVED } }, { type: 'setField', id: 'statblock-1', key: 'hp', value: 160 }), pictures([MOVED]).draw);
    expect(second.failed).toBe(1);
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Bestiary/art/Aboleth.png', hp: 160 });
    const third = await save(vault, second.draft, pictures().draw);
    expect(third.failed).toBe(0);
    expect(new TextDecoder().decode(vault.pictures.get('Bestiary/art/Aboleth.png'))).toBe('png 1 310 90 400 180');
  });

  it('keeps the picture of its token and the token, where Atlas could not change it', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, WITH_ART), pictures().draw, 'with', library);
    library.refuse.add('Aboleth');
    const second = await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: MOVED } }), pictures().draw, 'with', library);
    expect(second.failed).toBe(1);
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Atlas/tokens/Aboleth 1.png' });
    expect([library.removed, library.updated, second.draft.library.map((token) => token.tokenId)]).toEqual([[], [], ['t1']]);
    await save(vault, second.draft, pictures().draw, 'with', library);
    expect([library.removed, library.updated, frontmatterOf(vault.files.get(ABOLETH)).image]).toEqual([[], [{ id: 't1', change: { image: 'png 1 310 90 400 180' } }], 'Atlas/tokens/Aboleth 1.png']);
  });

  it('leaves the picture of a note the user changed since, and records nothing new of it', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    changeByHand(vault, ABOLETH);
    const patch = vi.spyOn(vault, 'patchProperties');
    const second = await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: MOVED } }), pictures([MOVED]).draw);
    expect([second.failed, second.patched, patch.mock.calls]).toEqual([1, [], []]);
    expect(propertiesOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Bestiary/art/Aboleth.png' });
    expect(second.draft.saved.find((file) => file.path === ABOLETH)).toEqual(first.draft.saved.find((file) => file.path === ABOLETH));
  });
});

describe('a save of a note the user changed since', () => {
  function withPicture(): MemoryVault {
    const vault = memoryVault();
    vault.pictures.set('Art/Aboleth.webp', bytesOf('webp aboleth'));
    return vault;
  }

  /** The user's own property and lines in the note: it is changed since it was written. */
  function ownProperty(vault: MemoryVault): void {
    changeByHand(vault, ABOLETH, (text) => `${text.replace('\n---\n', '\nlair: The flooded vault\n---\n')}My own lines.\n`);
  }

  it('writes the values and the picture the book changed, keeps the user\'s lines and properties, and changes nothing when saved again', async () => {
    const vault = withPicture();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    ownProperty(vault);
    const second = await save(vault, apply(first.draft, VAULT_ART, { type: 'setField', id: 'statblock-1', key: 'hp', value: 160 }, { type: 'setField', id: 'statblock-1', key: 'ac', value: '' }), pictures().draw);
    expect([second.patched, second.conflicts, second.keptPictures]).toEqual([[ABOLETH], [], []]);
    const note = vault.files.get(ABOLETH);
    expect(propertiesOf(note)).toMatchObject({ image: 'Art/Aboleth.webp', hp: 160, lair: 'The flooded vault', name: 'Aboleth' });
    expect(propertiesOf(note)).not.toHaveProperty('ac');
    expect(note?.endsWith('---\nMy own lines.\n')).toBe(true);
    const third = await save(vault, second.draft, pictures().draw);
    expect([third.patched, third.conflicts, vault.files.get(ABOLETH), third.draft.saved]).toEqual([[], [], note, second.draft.saved]);
  });

  it('keeps a value the user changed in the vault where the book asks another, and says so at every save until they agree', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    changeByHand(vault, ABOLETH, (text) => `${text.replace('hp: 150', 'hp: 7')}My own lines.\n`);
    const second = await save(vault, apply(first.draft, { type: 'setField', id: 'statblock-1', key: 'hp', value: 160 }), pictures().draw);
    expect([second.patched, second.conflicts, propertiesOf(vault.files.get(ABOLETH)).hp]).toEqual([[], [ABOLETH], 7]);
    const third = await save(vault, second.draft, pictures().draw);
    expect([third.patched, third.conflicts]).toEqual([[], [ABOLETH]]);
    const agreed = await save(vault, draftReducer(third.draft, { type: 'setField', id: 'statblock-1', key: 'hp', value: 7 }), pictures().draw);
    expect([agreed.patched, agreed.conflicts]).toEqual([[], []]);
    expect(agreed.draft.saved.find((file) => file.path === ABOLETH)?.base).toMatchObject({ hp: 7 });
  });

  it('leaves a picture the user gave the note by hand, and says so', async () => {
    const vault = withPicture();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    await vault.patchProperties(ABOLETH, { image: 'Art/Mine.png' }, []);
    const second = await save(vault, apply(first.draft, VAULT_ART), pictures().draw);
    expect([second.patched, second.conflicts, second.keptPictures]).toEqual([[], [], [ABOLETH]]);
    expect(propertiesOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Art/Mine.png' });
  });

  it('sets no picture a note already names, after a save that kept no record of it', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    const older = { ...first.draft, saved: first.draft.saved.map(({ image: _image, ...file }) => file) };
    changeByHand(vault, ABOLETH);
    const patch = vi.spyOn(vault, 'patchProperties');
    const second = await save(vault, older, pictures().draw);
    expect([second.patched, second.conflicts, second.keptPictures, patch.mock.calls]).toEqual([[], [], [], []]);
  });

  it('sets only the picture of a note whose record kept no base, and says the values the book asks were kept back', async () => {
    const vault = withPicture();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    const older = { ...first.draft, saved: first.draft.saved.map(({ base: _base, ...file }) => file) };
    changeByHand(vault, ABOLETH);
    const second = await save(vault, apply(older, VAULT_ART, { type: 'setField', id: 'statblock-1', key: 'hp', value: 160 }), pictures().draw);
    expect([second.patched, second.conflicts]).toEqual([[ABOLETH], [ABOLETH]]);
    expect(propertiesOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Art/Aboleth.webp', hp: 150 });
  });

  it('takes the picture out where the draft has no art and the note still names the one a save set', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    changeByHand(vault, ABOLETH);
    const second = await save(vault, apply(first.draft, { type: 'setArt', id: 'statblock-1', art: null }), pictures().draw);
    expect([second.patched, propertiesOf(vault.files.get(ABOLETH)).image]).toEqual([[ABOLETH], undefined]);
  });
});

describe('the picture a note names', () => {
  it('is read from its properties, whatever body follows', () => {
    expect(noteImage('---\nname: Aboleth\nimage: Art/Aboleth.png\n---\nMy own lines.\n')).toBe('Art/Aboleth.png');
    expect(noteImage('---\nname: Aboleth\n---\nimage: Art/Body.png\n')).toBeNull();
    expect(noteImage('---\nname: Aboleth\nimage: ""\n---\n')).toBeNull();
    expect(noteImage('---\n---\n')).toBeNull();
    expect(noteImage('No properties.')).toBeNull();
  });
});
