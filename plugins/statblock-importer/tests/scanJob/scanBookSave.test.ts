import { beforeAll, describe, expect, it, vi } from 'vitest';
import { saveStateOf } from '../../src/scanJob/book/saveState';
import { ART, book, bytesOf } from './bookSaveSupport';
import { AUTOSAVE_MS } from '../../src/store/autosave';
import { atlasWith, memoryVault, tokenLibrary } from './scanFixtures';
import { bookOver, gate } from './scanBookSupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('a book saved while it is changed', () => {
  it('counts as saved as the save found it, so a change made while it wrote shows as a change since saving', async () => {
    const drawing = gate();
    const asked = vi.fn();
    const { book: scan, store } = bookOver(book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), {
      picture: async () => {
        asked();
        await drawing.wait;
        return bytesOf('png');
      },
    });
    const saving = scan.save();
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    scan.edit({ type: 'setField', id: 'statblock-3', key: 'hp', value: 9 });
    drawing.open();
    await saving;
    const { draft, step } = store.getState();
    expect([step, draft && saveStateOf(draft)]).toEqual(['saved', 'changed']);
  });

  it('counts as saved where nothing changed while it wrote', async () => {
    const { book: scan, store } = bookOver(book({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }));
    await scan.save();
    const { draft } = store.getState();
    expect(draft && saveStateOf(draft)).toBe('saved');
  });
});

describe('a book\'s import', () => {
  it('has its draft record each note it wrote by the time it writes the next, so one cut off writes none of them again', async () => {
    const vault = memoryVault();
    const create = vault.create.bind(vault);
    const second = gate();
    let notes = 0;
    vault.create = async (path, text): Promise<void> => {
      if (++notes < 2) return create(path, text);
      second.open();
      return new Promise(() => undefined);
    };
    const draft = book();
    const { book: scan, drafts } = bookOver(draft, {}, vault, AUTOSAVE_MS);
    void scan.save();
    await second.wait;
    const kept = await drafts.read(draft.pdf.sha256);
    expect(kept?.saved.filter((file) => file.of.kind === 'note').map((file) => file.path)).toEqual([...vault.files.keys()]);
  });

  it('clears upfront pending tokens on clean abort and partial failure so user-created Atlas tokens are not hijacked', async () => {
    const tokens = tokenLibrary();
    tokens.refuse.add('Ogre');
    const draft = book(
      { type: 'chooseCollection', collectionId: 'c1' },
      { type: 'chooseScope', scope: 'tokens' },
      { type: 'addToken', name: 'Goblin', crop: { page: 0, rect: [10, 10, 80, 80] } },
      { type: 'addToken', name: 'Ogre', crop: { page: 1, rect: [10, 10, 80, 80] } },
    );
    const { book: scan, store, drafts } = bookOver(draft, { atlas: () => atlasWith({ tokens }) });
    await scan.save();
    expect(store.getState().saving.kind).toBe('partial');
    expect(store.getState().draft?.pending).toBeUndefined();
    expect((await drafts.read(draft.pdf.sha256))?.pending).toBeUndefined();

    // User creates their own "Ogre" token in Atlas: next import must not hijack it via stale draft.pending.
    const userTokenId = tokens.hold({ collectionId: 'c1', name: 'Ogre' });
    await scan.save();
    const linked = store.getState().draft?.library.find((entry) => entry.made.name === 'Ogre');
    expect(linked?.tokenId).not.toBe(userTokenId);

    // Clean abort during token import also clears upfront draft.pending on disk.
    const abortGate = gate();
    const abortedDraft = book(
      { type: 'chooseCollection', collectionId: 'c1' },
      { type: 'chooseScope', scope: 'tokens' },
      { type: 'addToken', name: 'Kobold', crop: { page: 0, rect: [10, 10, 80, 80] } },
      { type: 'addToken', name: 'Wyvern', crop: { page: 1, rect: [10, 10, 80, 80] } },
    );
    const tokens2 = tokenLibrary();
    const { book: scan2, store: store2, drafts: drafts2 } = bookOver(abortedDraft, {
      atlas: () => atlasWith({ tokens: tokens2 }),
      picture: async (crop) => {
        if (crop.page === 0) {
          abortGate.open();
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return bytesOf('png');
      },
    });
    const saving2 = scan2.save();
    await abortGate.wait;
    await scan2.close();
    await saving2;
    expect(store2.getState().draft?.pending).toBeUndefined();
    expect((await drafts2.read(abortedDraft.pdf.sha256))?.pending).toBeUndefined();
  });
});
