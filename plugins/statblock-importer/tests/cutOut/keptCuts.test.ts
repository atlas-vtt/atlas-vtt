import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CutChoice } from '../../src/cutOut/cutChoice';
import type { BookDraft, Crop } from '../../src/scanJob/book/bookDraft';
import { cropKey } from '../../src/scanJob/book/cropKey';
import { draftFile } from '../../src/scanJob/book/draftParse';
import { draftReducer } from '../../src/scanJob/book/draftReducer';
import { importList } from '../../src/scanJob/book/importList';
import { BookStore } from '../../src/store/bookStore';
import { BAT, book } from '../scanJob/bookSaveSupport';
import { memoryAdapter } from '../scanJob/scanFixtures';

const DIR = 'plugins/atlas-books';
const SHA = 'a'.repeat(64);
const MARKED: CutChoice = { at: { x: 40, y: 40 }, marks: [{ keep: true, radius: 3, points: [20, 20, 30.5, 31] }] };
const CROPPED: Crop = { ...BAT, cut: MARKED };
const PLAIN = cropKey(BAT);

/** A draft whose token an import made of `made`, and whose square is `crop` now. */
function imported(made: Crop, crop: Crop): BookDraft {
  const base = book();
  const draft = draftReducer({ ...base, pdf: { ...base.pdf, sha256: SHA } }, { type: 'addToken', name: 'Bat', crop });
  const of = { kind: 'token' as const, id: draft.tokens[0]!.id };
  return { ...draft, library: [{ of, tokenId: 'a1', imagePath: 'art/Bat.webp', made: { art: cropKey(made), name: 'Bat', statblockPath: null, ring: 'r1' } }] };
}

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

type OldFile = { tokens: { crop: unknown }[]; library: { tokenId: string; made: { art: string; ring?: string } }[] };

/** The store after `draft` was written, and a version older than cuts wrote it again, changed by `change`. */
async function afterOlder(draft: BookDraft, change: (file: OldFile) => void = () => undefined): Promise<{ readonly store: BookStore; readonly disk: ReturnType<typeof memoryAdapter> }> {
  const disk = memoryAdapter();
  await new BookStore(disk, DIR).drafts.write(draft);
  const path = `${DIR}/drafts/${SHA}.json`;
  // It keeps the fields it knows alone.
  const file = JSON.parse(disk.files.get(path)!, (key, value: unknown) => (['cut', 'knowsCuts', 'imports'].includes(key) ? undefined : value)) as OldFile;
  change(file);
  disk.files.set(path, JSON.stringify(file));
  return { store: new BookStore(disk, DIR), disk };
}

describe('the cuts of a book in a draft', () => {
  it('name what a token was made of by its square alone, as a version older than cuts asks for it, which so leaves its picture', () => {
    const file = draftFile(imported(CROPPED, CROPPED)) as OldFile;
    expect(file.library[0]!.made.art).toBe(PLAIN);
  });

  it('come back whole from the file they are written to', async () => {
    const store = new BookStore(memoryAdapter(), DIR);
    const pending = { collectionId: 'c1', known: [], tokens: [{ of: { kind: 'token' as const, id: 'token-9' }, made: { art: cropKey(CROPPED), name: 'Owl', statblockPath: null } }] };
    const draft = { ...imported(CROPPED, CROPPED), pending };
    await store.drafts.write(draft);
    expect(await store.drafts.read(SHA)).toEqual(draft);
  });
});

describe('the cuts of a draft an older version wrote again', () => {
  it('come back with their corrections, imported or not, and wait for no import', async () => {
    const draft = imported(CROPPED, CROPPED);
    const read = await (await afterOlder(draft)).store.drafts.read(SHA);
    expect([read?.tokens, read?.library]).toEqual([draft.tokens, draft.library]);
    expect(importList(read!).tokens).toEqual([]);
    const waiting = { ...draft, library: [] };
    expect((await (await afterOlder(waiting)).store.drafts.read(SHA))?.tokens[0]?.crop).toEqual(CROPPED);
  });

  it('stay away where the user turned the background back on before', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, DIR);
    const cut = { ...imported(CROPPED, CROPPED), library: [] };
    await store.drafts.write(cut);
    expect(disk.files.has(`${DIR}/cuts/${SHA}.json`)).toBe(true);
    await store.drafts.write({ ...cut, tokens: cut.tokens.map((token) => ({ ...token, crop: BAT })) });
    expect(disk.files.has(`${DIR}/cuts/${SHA}.json`)).toBe(false);
  });

  it('are none for a square moved there, nor for a token it made anew of the printed square', async () => {
    const draft = imported(CROPPED, CROPPED);
    const moved = { page: BAT.page, rect: [30, 30, 94, 94] };
    const there = await (await afterOlder(draft, (file) => { file.tokens[0]!.crop = moved; })).store.drafts.read(SHA);
    expect(there?.tokens[0]?.crop).toEqual(moved);
    const anew = await (await afterOlder(draft, (file) => { file.library[0]!.tokenId = 'b2'; })).store.drafts.read(SHA);
    const ringed = await (await afterOlder(draft, (file) => { file.library[0]!.made.ring = 'r2'; })).store.drafts.read(SHA);
    expect([anew, ringed].map((read) => read?.library[0]?.made.art)).toEqual([PLAIN, PLAIN]);
    // The figure waits to go over the print.
    expect(importList(anew!).tokens.map(({ name }) => name)).toEqual(['Bat']);
  });

  it('are kept through a change of the draft no job holds, and go with the book', async () => {
    const { store, disk } = await afterOlder(imported(CROPPED, CROPPED));
    await store.drafts.update(SHA, (draft) => ({ ...draft, folder: 'Monsters' }));
    expect((await new BookStore(disk, DIR).drafts.read(SHA))?.tokens[0]?.crop).toEqual(CROPPED);
    await store.forget(SHA);
    expect([...disk.files.keys()].filter((path) => path.includes(SHA))).toEqual([]);
  });

  it('stay as printed where the file they were kept in is damaged', async () => {
    const { store, disk } = await afterOlder(imported(CROPPED, CROPPED));
    disk.files.set(`${DIR}/cuts/${SHA}.json`, '{"version":1,"squares":');
    expect((await store.drafts.read(SHA))?.tokens[0]?.crop).toEqual(BAT);
  });
});
