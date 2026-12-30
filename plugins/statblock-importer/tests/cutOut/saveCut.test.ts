import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { NewToken, TokenChange, TokenLibrary } from '../../src/atlas/atlasLibrary';
import type { TokenRing } from '../../src/atlas/tokenRing';
import { CUT } from '../../src/cutOut/cutChoice';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { ImportJournal } from '../../src/scanJob/book/importJournal';
import { endedImport } from '../../src/scanJob/book/importUndo';
import type { CutTokenArt } from '../../src/scanJob/book/libraryTokens';
import { BAT, book, bytesOf, pictures, save } from '../scanJob/bookSaveSupport';
import { memoryVault } from '../scanJob/scanFixtures';

const RING: TokenRing = { opening: { x: 0.5, y: 0.5, radius: 0.4 }, outer: { x: 0.5, y: 0.5, radius: 0.5 } };
const FRAME = { x: 0.1, y: 0.2, side: 0.5 };
const text = (bytes: ArrayBuffer | undefined): string => new TextDecoder().decode(bytes);
const figure: CutTokenArt = ({ page, cut }, ring, side) => Promise.resolve({ image: bytesOf(`cut ${page} ${cut?.marks?.length ?? 0} ${ring ? 'ring' : 'bare'} ${side}`), whole: { image: bytesOf('whole'), frame: FRAME } });

function library(): { readonly tokens: TokenLibrary; readonly created: NewToken[]; readonly changed: TokenChange[] } {
  const created: NewToken[] = [];
  const changed: TokenChange[] = [];
  const tokens: TokenLibrary = {
    collections: () => [{ id: 'c1', name: 'Beasts', systemId: null, roles: [] }],
    defaultCollection: () => 'c1',
    newCollection: () => Promise.resolve(null),
    list: () => Promise.resolve(created.map(({ name }, at) => ({ id: `t${at + 1}`, name, imagePath: `art/${name}.webp`, statblockPath: null, tags: null }))),
    create: (token) => {
      created.push(token);
      return Promise.resolve({ id: `t${created.length}`, imagePath: `art/${token.name}.webp` });
    },
    update: (id, change) => {
      changed.push(change);
      return Promise.resolve({ id, imagePath: 'art/Bat.webp' });
    },
    remove: () => Promise.resolve(),
    ring: () => RING,
  };
  return { tokens, created, changed };
}

const added = (crop: Crop): DraftAction[] => [{ type: 'chooseScope', scope: 'tokens' }, { type: 'chooseCollection', collectionId: 'c1' }, { type: 'addToken', name: 'Bat', crop }];

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('a token whose figure is cut out of its page', () => {
  it('is made from the figure in its square and the whole of it', async () => {
    const { tokens, created } = library();
    const drawn = pictures();
    await save(memoryVault(), book(...added({ ...BAT, cut: CUT })), drawn.draw, 'with', tokens, figure);
    expect(created.map(({ image, whole }) => [text(image), text(whole?.image), whole?.frame])).toEqual([['cut 4 0 ring 500', 'whole', FRAME]]);
    expect(drawn.drawn).toEqual([]);
  });

  it('is the square as printed, grown for the ring, where no figure was found or nothing can cut', async () => {
    for (const none of [() => Promise.resolve(null), undefined]) {
      const { tokens, created } = library();
      await save(memoryVault(), book(...added({ ...BAT, cut: CUT })), pictures().draw, 'with', tokens, none);
      expect(created.map(({ image, whole }) => [text(image), whole])).toEqual([['png 4 2 2 82 82', undefined]]);
    }
  });

  it('is changed in place by a correction, and by getting its background back', async () => {
    const { tokens, created, changed } = library();
    const vault = memoryVault();
    const first = await save(vault, book(...added({ ...BAT, cut: CUT })), pictures().draw, 'with', tokens, figure);
    const [token] = first.draft.tokens;
    const again = async (draft: typeof first.draft): Promise<typeof first.draft> => (await save(vault, draft, pictures().draw, 'with', tokens, figure)).draft;
    const kept = await again(first.draft);
    expect(changed).toHaveLength(0);
    const marked = await again(draftReducer(kept, { type: 'cutTokens', ids: [token!.id], cut: { marks: [{ keep: false, radius: 2, points: [20, 20] }] } }));
    await again(draftReducer(marked, { type: 'cutTokens', ids: [token!.id], cut: null }));
    expect(changed.map(({ image, whole }) => [text(image), whole?.frame])).toEqual([['cut 4 1 ring 500', FRAME], ['png 4 2 2 82 82', undefined]]);
    expect(created).toHaveLength(1);
  });

  it('leaves no picture of a changed token in the import\'s history', async () => {
    const { tokens } = library();
    const vault = memoryVault();
    const first = await save(vault, book(...added({ ...BAT, cut: CUT })), pictures().draw, 'with', tokens, figure);
    const journal = new ImportJournal({ saved: first.draft.saved, library: first.draft.library, imported: {} });
    await save(vault, draftReducer(first.draft, { type: 'cutTokens', ids: [first.draft.tokens[0]!.id], cut: { marks: [{ keep: false, radius: 2, points: [20, 20] }] } }), pictures().draw, 'with', journal.tokens(tokens), figure);
    const [change] = (await endedImport(journal, memoryVault(), null)).changed.values();
    expect([change?.image?.byteLength, change?.whole]).toEqual([0, undefined]);
  });
});
