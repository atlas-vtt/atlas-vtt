import { beforeAll, describe, expect, it, vi } from 'vitest';
import { booksForAtlas } from '../../src/atlas/bookSyncSteps';
import { BookLibrary } from '../../src/library/BookLibrary';
import { Covers } from '../../src/library/covers';
import type { BookPdf } from '../../src/library/libraryModel';
import { sha256Hex } from '../../src/library/pdfLocator';
import type { DraftPdf } from '../../src/book/pdfRecord';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { gate } from '../scanJob/scanBookSupport';
import { bookPdf, fiveE, memoryAdapter } from '../scanJob/scanFixtures';
import { storeOn } from '../scanJob/scanJobFixtures';
import { bytes, DIR, noJobs, pdfVault, type PdfVault } from './librarySupport';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** A book's PDF: its text is its bytes, and the draft or reading knows its size and where it last lay. */
async function pdfOf(text: string, fileName: string, vaultPath: string | null): Promise<DraftPdf> {
  return bookPdf(await sha256Hex(bytes(text)), fileName, 8, { vaultPath, byteLength: text.length });
}

interface Shelf {
  readonly library: BookLibrary;
  readonly read: string[];
  readonly placeOf: (pdf: DraftPdf) => BookPdf | undefined;
  readonly pathForAtlas: (pdf: DraftPdf) => string | null | undefined;
}

/** A library over `vault` holding books with a draft and books only read, their covers drawn; `read` lists every PDF read whole, which only a search by hash does. */
async function shelf(vault: PdfVault, shelved: { readonly drafted?: readonly DraftPdf[]; readonly read?: readonly DraftPdf[] }, hold: (path: string) => Promise<void> = async () => undefined): Promise<Shelf> {
  const disk = memoryAdapter();
  const books = storeOn(disk);
  const { drafts, readings } = books;
  for (const pdf of shelved.drafted ?? []) await drafts.write(draftOf(pdf, [fiveE(1, 'Aboleth')], { templateId: null, createMode: 'new', folder: 'Bestiary' }));
  for (const pdf of shelved.read ?? []) await readings.write({ version: 1, pdf, reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: [fiveE(1, 'Aboleth')], skippedPages: [], progress: { kind: 'complete' } });
  for (const pdf of [...(shelved.drafted ?? []), ...(shelved.read ?? [])]) disk.binary.set(`${DIR}/covers/${pdf.sha256}.png`, bytes('cover'));
  const read: string[] = [];
  const readWhole = vault.read;
  vault.read = async (path): Promise<ArrayBuffer | null> => {
    read.push(path);
    await hold(path);
    return readWhole(path);
  };
  const library = new BookLibrary({ books, covers: new Covers(books.covers), sessions: noJobs(), vault: () => vault, coverOf: async (_sha, data) => data });
  const bookOf = (pdf: DraftPdf) => library.getSnapshot().books.find((book) => book.sha256 === pdf.sha256);
  return {
    library,
    read,
    placeOf: (pdf) => bookOf(pdf)?.pdf,
    pathForAtlas: (pdf) => booksForAtlas(library.getSnapshot().books, () => '').find((book) => book.id === pdf.sha256)?.pdfPath,
  };
}

describe('where a book\'s PDF lies, as Obsidian opens a vault for the first time', () => {
  it('is its last known path at once, which Atlas keeps, while the file index still fills', async () => {
    const pdf = await pdfOf('the rulebook', 'Rulebook.pdf', 'Books/Rulebook.pdf');
    const vault = pdfVault({ 'Books/Rulebook.pdf': 'the rulebook' }, { filling: true });
    const { library, placeOf, pathForAtlas } = await shelf(vault, { read: [pdf] });
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(library.getSnapshot().loaded).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([placeOf(pdf), pathForAtlas(pdf)]).toEqual([{ kind: 'vault', path: 'Books/Rulebook.pdf' }, 'Books/Rulebook.pdf']);
    vault.fill();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(placeOf(pdf)).toEqual({ kind: 'vault', path: 'Books/Rulebook.pdf' });
  });

  it('is found by its hash once the index has filled, though the index listed no PDF when the library was read', async () => {
    const pdf = await pdfOf('the bestiary', 'Bestiary.pdf', 'Books/Bestiary.pdf');
    const vault = pdfVault({ 'Shelf/Renamed.pdf': 'the bestiary' }, { filling: true });
    const { library, placeOf } = await shelf(vault, { read: [pdf] });
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(library.getSnapshot().loaded).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    vault.fill();
    await vi.waitFor(() => expect(placeOf(pdf)).toEqual({ kind: 'vault', path: 'Shelf/Renamed.pdf' }));
  });
});

describe('looking for one book\'s PDF', () => {
  it('neither blanks nor holds back the others: a PDF of the same name and size elsewhere is taken without reading it', async () => {
    const moved = await pdfOf('a moved guide', 'Guide.pdf', 'Books/Guide.pdf');
    const shifted = await pdfOf('a shifted bestiary', 'Bestiary.pdf', 'Books/Bestiary.pdf');
    const staying = await pdfOf('the rulebook', 'Rulebook.pdf', 'Books/Rulebook.pdf');
    const vault = pdfVault({ 'Elsewhere/Renamed guide.pdf': 'a moved guide', 'Other folder/Bestiary.pdf': 'a shifted bestiary', 'Books/Rulebook.pdf': 'the rulebook' });
    const reading = gate();
    const { library, read, placeOf, pathForAtlas } = await shelf(vault, { drafted: [moved], read: [shifted, staying] }, (path) => (path === 'Elsewhere/Renamed guide.pdf' ? reading.wait : Promise.resolve()));
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(read).toContain('Elsewhere/Renamed guide.pdf'));
    expect([placeOf(moved), placeOf(shifted), placeOf(staying)]).toEqual([{ kind: 'looking' }, { kind: 'vault', path: 'Other folder/Bestiary.pdf' }, { kind: 'vault', path: 'Books/Rulebook.pdf' }]);
    expect([pathForAtlas(shifted), pathForAtlas(staying)]).toEqual(['Other folder/Bestiary.pdf', 'Books/Rulebook.pdf']);
    reading.open();
    await vi.waitFor(() => expect(placeOf(moved)).toEqual({ kind: 'vault', path: 'Elsewhere/Renamed guide.pdf' }));
    expect(read).toEqual(['Elsewhere/Renamed guide.pdf']);
  });

  it('picks up a PDF created in the vault later', async () => {
    const pdf = await pdfOf('the bestiary', 'Bestiary.pdf', 'Books/Bestiary.pdf');
    const vault = pdfVault({});
    const { library, placeOf } = await shelf(vault, { read: [pdf] });
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect(placeOf(pdf)).toEqual({ kind: 'missing', was: 'Books/Bestiary.pdf' }));
    vault.add('Books/Bestiary.pdf', 'the bestiary');
    await vi.waitFor(() => expect(placeOf(pdf)).toEqual({ kind: 'vault', path: 'Books/Bestiary.pdf' }));
  });

  it('again, after another PDF was found at its place, looks by its hash and not at that place', async () => {
    const pdf = await pdfOf('the bestiary', 'Bestiary.pdf', 'Books/Bestiary.pdf');
    const vault = pdfVault({ 'Books/Bestiary.pdf': 'a forged copy', 'Shelf/Renamed.pdf': 'the bestiary' });
    const { library } = await shelf(vault, { read: [pdf] });
    await library.load();
    expect(await library.lookAgain(pdf.sha256)).toEqual({ kind: 'vault', path: 'Shelf/Renamed.pdf' });
  });
});

describe('a book whose PDF is missing', () => {
  it('is the book of a link that finds no file where its PDF last lay: by that path, or by the file name alone where one such book had it', async () => {
    const lost = await pdfOf('the sky lords', 'Sky Lords.pdf', 'Books/Sky Lords.pdf');
    const gone = await pdfOf('a gone guide', 'Gone.pdf', 'Books/Gone.pdf');
    const twin = await pdfOf('another gone guide', 'Gone.pdf', 'Old/Gone.pdf');
    const dropped = await pdfOf('a dropped book', 'Dropped.pdf', null);
    const there = await pdfOf('the rulebook', 'Rulebook.pdf', 'Books/Rulebook.pdf');
    const vault = pdfVault({ 'Books/Rulebook.pdf': 'the rulebook' });
    const { library, placeOf } = await shelf(vault, { read: [lost, gone, twin, dropped, there] });
    library.subscribe(() => undefined);
    await vi.waitFor(() => expect([lost, gone, twin, dropped].map((pdf) => placeOf(pdf)?.kind)).toEqual(['missing', 'missing', 'missing', 'missing']));
    const links = ['Books/Sky Lords.pdf', 'Sky Lords.pdf', 'Books/Gone.pdf', 'Gone.pdf', 'Other/Sky Lords.pdf', 'Dropped.pdf', 'Books/Rulebook.pdf', 'Books/Sky Lords'];
    expect(links.map((link) => library.lostAt(link))).toEqual([lost.sha256, lost.sha256, gone.sha256, null, null, null, null, null]);
  });
});
