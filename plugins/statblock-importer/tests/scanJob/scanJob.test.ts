import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { WorkerClients } from '../../src/plugin/WorkerClients';
import { saveStateOf } from '../../src/scanJob/book/saveState';
import { BookSessions, type Unopened } from '../../src/book/BookSessions';
import type { ScanStatblockReader, StatblockReaders } from '../../src/scanJob/reading/statblockReader';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';
import { info, SHA } from '../support/jobFixtures';
import { fiveE, memoryAdapter, memoryApp, statblock } from './scanFixtures';
import { fakeClient, fakeReader, memoryLastSystem, fakeTextReader, atlasSource, makeExtraction, scanInfo, settled, storeOn, TEXTS, type FakeClient, type ReaderLog } from './scanJobFixtures';

const FIVE_E = 'builtin:5e-2024-monster';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('a book\'s extraction', () => {
  const book = [fiveE(1, 'Aboleth', {}, ['CHA:doubtful']), fiveE(3, 'Goblin'), fiveE(5, 'Ogre', {}, ['hp-unchecked', 'name-unverified'])];

  it('reads the book for the game system chosen, keeps the choice, and opens the book with no statblock ticked and kept as a draft', async () => {
    const lastSystem = memoryLastSystem();
    const { extraction, drafts, books } = makeExtraction(book, 8, { lastSystem });
    const seen: string[] = [];
    extraction.store.subscribe((state) => {
      if (state.phase.kind === 'reading') seen.push(`${state.phase.page}/${state.phase.total}:${state.statblocks.length}`);
    });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    const fitted = await settled(extraction, (state) => state.step === 'book');
    expect(seen).toContain('2/8:1');
    expect(seen.at(-1)).toBe('8/8:3');
    expect(fitted.phase).toEqual({ kind: 'read' });
    expect(fitted.folder).toBe('Deep Dwellers');
    expect(fitted.templateId).toBe(FIVE_E);
    expect([books.entry(SHA)?.system, lastSystem.get()]).toEqual([{ kind: 'template', templateId: FIVE_E }, { kind: 'template', templateId: FIVE_E }]);
    expect(fitted.fits[0]).toMatchObject({ templateId: FIVE_E, share: 1 });
    const opened = extraction.store.getState();
    expect(opened.draft).toMatchObject({ templateId: FIVE_E, createMode: 'extended', folder: 'Deep Dwellers', tokens: [], saved: [] });
    expect(opened.draft?.statblocks.map((statblock) => statblock.included)).toEqual([false, false, false]);
    expect(opened.template).toMatchObject({ made: false, template: { id: FIVE_E } });
    extraction.book.edit({ type: 'toggle', id: 'statblock-3' });
    await extraction.book.flush();
    expect((await drafts.read(SHA))?.statblocks.map((statblock) => statblock.included)).toEqual([false, true, false]);
  });

  it('ranks the template its reader writes for before a template of the vault that holds the statblocks as well', async () => {
    const builtIn = templatesFrom([]).find((template) => template.id === FIVE_E);
    const otherBook = JSON.stringify({ ...builtIn?.raw, id: 'other-book-5q0fqc' });
    const { extraction } = makeExtraction(book, 8, { files: { 'atlas-vtt/statblock-templates/Other book.atlastemplate': otherBook } });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    const fitted = await settled(extraction, (state) => state.step === 'book');
    expect(fitted.fits.slice(0, 2).map((fit) => [fit.templateId, fit.share])).toEqual([[FIVE_E, 1], ['other-book-5q0fqc', 1]]);
    expect(fitted.templateId).toBe(FIVE_E);
  });

  it('fits the book\'s template to its main kind of statblock, and keeps the template another kind was read into on its statblocks', async () => {
    const other = { ...statblock(7, { name: 'Fog Bank', terrain: 'Marsh', impulses: 'Drift, hide' }), templateId: 'builtin:generic-hazard' };
    const { extraction } = makeExtraction([...book, other], 8);
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    const fitted = await settled(extraction, (state) => state.step === 'book');
    expect(fitted.fits[0]).toMatchObject({ templateId: FIVE_E, share: 1, lacks: [] });
    expect(extraction.store.getState().draft?.statblocks.map((statblock) => statblock.templateId)).toEqual([null, null, null, 'builtin:generic-hazard']);
    expect(extraction.store.getState().template).toMatchObject({ made: false, template: { id: FIVE_E } });
  });

  it('takes another game system for a book of scanned pages without reading its pages again, its template made anew', async () => {
    const { extraction, log } = makeExtraction(book, 8);
    extraction.start({ kind: 'template', templateId: FIVE_E });
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'setField', id: 'statblock-1', key: 'ac', value: 18 });
    extraction.chooseSystem({ kind: 'template', templateId: 'builtin:cairn-creature' });
    const cairn = extraction.store.getState();
    expect([log.reads, cairn.templateId, cairn.draft?.templateId, cairn.draft?.createMode]).toEqual([1, 'builtin:cairn-creature', 'builtin:cairn-creature', 'extended']);
    expect(cairn.draft?.statblocks[0]?.fields.ac).toBe(18);
    // Cairn's template has no field for most of what a fifth-edition statblock holds: a copy of it takes them.
    expect(cairn.template).toMatchObject({ made: true });
    expect(cairn.template?.template.template.fields.some((field) => field.key === 'ac')).toBe(true);
    extraction.book.edit({ type: 'chooseMode', createMode: 'with' });
    expect(extraction.store.getState().template).toMatchObject({ made: false, template: { id: 'builtin:cairn-creature' } });
    extraction.chooseSystem({ kind: 'another' });
    expect(extraction.store.getState().template).toMatchObject({ made: true, template: { name: 'Deep Dwellers' } });
  });

  it('saves the ticked statblocks as notes, keeps its draft as saved, goes back to the book, and undoes exactly what it wrote', async () => {
    const { extraction, vault, drafts } = makeExtraction(book, 8, { files: { 'Deep Dwellers/Goblin.md': 'A note that was there before.' } });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'tickAll', included: true });
    extraction.book.edit({ type: 'toggle', id: 'statblock-5' });
    extraction.book.edit({ type: 'setField', id: 'statblock-1', key: 'ac', value: 18 });
    await extraction.book.save();
    const saved = extraction.store.getState();
    expect([saved.step, saved.saving.kind]).toEqual(['saved', 'idle']);
    expect(saved.summary).toEqual({ statblocks: 2, notes: [{ name: 'Aboleth', path: 'Deep Dwellers/Aboleth.md' }, { name: 'Goblin 2', path: 'Deep Dwellers/Goblin 2.md' }], pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: null, patched: 0, conflicts: 0, keptPictures: 0 });
    expect([...vault.files.keys()].sort()).toEqual(['Deep Dwellers/Aboleth.md', 'Deep Dwellers/Goblin 2.md', 'Deep Dwellers/Goblin.md']);
    expect(vault.files.get('Deep Dwellers/Aboleth.md')).toContain('ac: 18');
    expect(vault.files.get('Deep Dwellers/Aboleth.md')).toContain(`atlas-template: ${FIVE_E}`);
    const kept = await drafts.read(SHA);
    expect(kept && saveStateOf(kept)).toBe('saved');
    extraction.book.reopen();
    extraction.book.edit({ type: 'setField', id: 'statblock-3', key: 'hp', value: 9 });
    const reopened = extraction.store.getState();
    expect([reopened.step, reopened.summary, reopened.draft && saveStateOf(reopened.draft)]).toEqual(['book', null, 'changed']);

    vault.files.set('Deep Dwellers/Goblin 2.md', `${vault.files.get('Deep Dwellers/Goblin 2.md') ?? ''}Corrected by hand.\n`);
    await extraction.book.undo();
    const state = extraction.store.getState();
    expect(state.undone?.removed).toEqual(['Deep Dwellers/Aboleth.md']);
    expect(state.undone?.kept).toEqual(['Deep Dwellers/Goblin 2.md']);
    expect([state.step, state.draft?.saved, state.draft && saveStateOf(state.draft)]).toEqual(['book', [], 'unsaved']);
    expect(vault.trashed).toEqual(['Deep Dwellers/Aboleth.md']);
    // The book is open again, and so is its draft.
    await extraction.book.flush();
    expect((await drafts.read(SHA))?.statblocks[0]?.fields.ac).toBe(18);
  });

  it('makes a template of the vault for another system, and keeps it after an undo', async () => {
    const ships = [1, 2].map((page) => ({ ...fiveE(page, `Ship ${page}`), fields: { name: `Ship ${page}`, hull: page, crew: '2d6', drives: [{ name: 'Jump', desc: 'Leaves.' }] } }));
    const { extraction, vault } = makeExtraction(ships, 3);
    extraction.start({ kind: 'another' });
    const fitted = await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'tickAll', included: true });
    expect([fitted.templateId, fitted.draft?.createMode]).toEqual([null, 'new']);
    const made = extraction.store.getState().template;
    expect(made).toMatchObject({ made: true, template: { name: 'Deep Dwellers', builtIn: false } });
    await extraction.book.save();
    expect(vault.files.has('atlas-vtt/statblock-templates/Deep Dwellers.atlastemplate')).toBe(true);
    expect(vault.files.get('Deep Dwellers/Ship 1.md')).toContain(`atlas-template: ${made?.template.id ?? '?'}`);
    // The template stays with its record, so saving again names it and writes no second one.
    await extraction.book.undo();
    expect(extraction.store.getState().draft?.saved.map((file) => file.of.kind)).toEqual(['template']);
    await extraction.book.save();
    expect([...vault.files.keys()].filter((path) => path.endsWith('.atlastemplate'))).toHaveLength(1);
    expect(vault.files.get('Deep Dwellers/Ship 2.md')).toContain(`atlas-template: ${made?.template.id ?? '?'}`);
  });

  it('keeps what was read when it is stopped, and goes on with it when asked', async () => {
    let open: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { extraction } = makeExtraction(book, 8, { gate: { page: 4, wait } });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.statblocks.length === 2);
    extraction.stop();
    expect(extraction.store.getState().phase).toEqual({ kind: 'stopped', page: 5, total: 8 });
    open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(extraction.store.getState().step).toBe('reading');
    expect(extraction.store.getState().statblocks.map((statblock) => statblock.fields.name)).toEqual(['Aboleth', 'Goblin']);
    await extraction.useRead();
    expect(extraction.store.getState().draft?.statblocks.map((statblock) => statblock.fields.name)).toEqual(['Aboleth', 'Goblin']);
  });

  it('says so when a book holds no statblocks', async () => {
    const { extraction } = makeExtraction([], 4);
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    const state = await settled(extraction, (current) => current.phase.kind === 'read');
    expect([state.step, state.statblocks.length]).toEqual(['reading', 0]);
  });
});

describe('the scan jobs of a session', () => {
  function jobsFor(opened: PdfDocInfo | null, books = storeOn(), reader = fakeReader([])): { jobs: BookSessions; made: FakeClient[]; released: PdfWorkerClient[]; told: Unopened[]; readersMade: () => number } {
    const made: FakeClient[] = [];
    const told: Unopened[] = [];
    const released: PdfWorkerClient[] = [];
    let readersMade = 0;
    const workers = {
      create: (): PdfWorkerClient => {
        const fake = fakeClient(opened ?? scanInfo(1));
        if (!opened) fake.client.call = (() => Promise.resolve({ kind: 'password-required' })) as PdfWorkerClient['call'];
        made.push(fake);
        return fake.client;
      },
      release: (client: PdfWorkerClient): void => void released.push(client),
    } as unknown as WorkerClients;
    const readers = (): StatblockReaders => {
      readersMade += 1;
      return { scan: reader, text: fakeTextReader([]) };
    };
    return { jobs: new BookSessions({ app: memoryApp().app, workers, readers, books, atlas: atlasSource(), stampOf: () => null, unopened: (_file, why) => void told.push(why), ...TEXTS, lastSystem: memoryLastSystem() }), made, released, told, readersMade: () => readersMade };
  }
  const file = (): Promise<ArrayBuffer> => Promise.resolve(new ArrayBuffer(4));

  it('take a PDF of scanned pages and keep its worker, with no reader made until Extract mode asks', async () => {
    const { jobs, made, released, readersMade } = jobsFor(scanInfo(12));
    const job = await jobs.probe('Scan.pdf', { kind: 'vault', path: 'Scan.pdf' }, file);
    expect([job?.fileName, job?.document.info.pageCount, job?.extraction, readersMade()]).toEqual(['Scan.pdf', 12, null, 0]);
    job?.extract();
    expect(readersMade()).toBe(1);
    expect(made).toHaveLength(1);
    expect(released).toEqual([]);
    expect(jobs.forBook(job?.sha256 ?? '')).toBe(job);
    // A book opened and never searched for statblocks waits for nothing: the resume pill leaves it out.
    expect(jobs.getSnapshot()).toMatchObject([{ fileName: 'Scan.pdf', pending: null, share: 0 }]);
    jobs.discard(job?.sessionId ?? '');
    expect(jobs.getSnapshot()).toEqual([]);
    expect(released).toHaveLength(1);
  });

  it('keep one job per book: its PDF opened again, from another place or from outside the vault, shows its job and lets the new worker go', async () => {
    const { jobs, made, released } = jobsFor(scanInfo(12));
    const [first, copy] = await Promise.all([
      jobs.probe('Scan.pdf', { kind: 'vault', path: 'Scan.pdf' }, file),
      jobs.probe('Copy.pdf', { kind: 'vault', path: 'Copies/Copy.pdf' }, file),
    ]);
    const dropped = await jobs.probe('Scan.pdf', { kind: 'file', name: 'Scan.pdf' }, file);
    expect(first).not.toBeNull();
    expect([copy, dropped]).toEqual([first, first]);
    expect(jobs.all()).toEqual([first]);
    expect(released).toEqual(made.slice(1).map((fake) => fake.client));
  });

  it('take a PDF that does not allow copying its text as a book only to read, which never reads its pages', async () => {
    for (const opened of [{ ...scanInfo(12), mayExtract: false }, { ...info(12), mayExtract: false }]) {
      const log: ReaderLog = { reads: 0, pages: [] };
      const { jobs, released, told } = jobsFor(opened, undefined, fakeReader([], undefined, undefined, log));
      const job = await jobs.probe('Book.pdf', { kind: 'file', name: 'Book.pdf' }, file);
      expect([job?.extractable, released, told]).toEqual([false, [], []]);
      const extraction = job?.extract();
      extraction?.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect([extraction?.store.getState().phase.kind, log.reads]).toEqual(['idle', 0]);
    }
  });

  it('say why a PDF that cannot be opened, or holds no page, is not shown, and let its worker go', async () => {
    for (const [opened, why] of [[null, { kind: 'password' }], [{ ...scanInfo(0), pages: [] }, { kind: 'not-pdf' }]] as const) {
      const { jobs, made, released, told } = jobsFor(opened);
      expect(await jobs.probe('Book.pdf', { kind: 'file', name: 'Book.pdf' }, file)).toBeNull();
      expect([released, told]).toEqual([made.map((fake) => fake.client), [why]]);
      expect(jobs.getSnapshot()).toEqual([]);
    }
    const { jobs, released, told } = jobsFor(scanInfo(3));
    expect(await jobs.probe('Gone.pdf', { kind: 'vault', path: 'Gone.pdf' }, () => Promise.resolve(null))).toBeNull();
    expect([released.length, told]).toEqual([1, []]);
  });

  it('take a PDF with text as a book read by the text reader, as a scanned one is read by the scan reader', async () => {
    const logs: Readonly<Record<'scan' | 'text', ReaderLog>> = { scan: { reads: 0, pages: [] }, text: { reads: 0, pages: [] } };
    const readers = { scan: fakeReader([], undefined, undefined, logs.scan), text: fakeTextReader([statblock(2, { name: 'Ash Heron' })], logs.text) };
    const readOnce = async (opened: PdfDocInfo): Promise<number | null> => {
      const workers = { create: () => fakeClient(opened).client, release: () => undefined } as unknown as WorkerClients;
      const jobs = new BookSessions({ app: memoryApp().app, workers, readers: () => readers, books: storeOn(), atlas: atlasSource(), stampOf: () => null, unopened: () => undefined, ...TEXTS, lastSystem: memoryLastSystem() });
      const extraction = (await jobs.probe('Book.pdf', { kind: 'file', name: 'Book.pdf' }, file))?.extract();
      extraction?.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
      return extraction ? (await settled(extraction, (state) => state.phase.kind === 'read')).statblocks.length : null;
    };
    expect(await readOnce(info(12))).toBe(1);
    expect([logs.text.reads, logs.scan.reads]).toEqual([1, 0]);
    await readOnce(scanInfo(12));
    expect([logs.text.reads, logs.scan.reads]).toEqual([1, 1]);
  });

  it('open a PDF with a draft on its book, as it was left, without reading the pages again', async () => {
    const books = storeOn();
    const first = makeExtraction([fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')], 12);
    first.extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(first.extraction, (state) => state.step === 'book');
    first.extraction.book.edit({ type: 'tickAll', included: true });
    first.extraction.book.edit({ type: 'toggle', id: 'statblock-3' });
    const left = first.extraction.store.getState().draft;
    if (!left) throw new Error('The book did not open.');
    await books.drafts.write({ ...left, pdf: { ...left.pdf, pageCount: 12 } });
    let reads = 0;
    const reader: ScanStatblockReader = {
      version: 1,
      template: 'builtin:5e-2024-monster',
      read: async () => {
        reads++;
        return { reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: [], complete: true };
      },
      readBox: () => Promise.reject(new Error('No box is drawn here.')),
    };
    const { jobs } = jobsFor(scanInfo(12), books, reader);
    const extraction = (await jobs.probe('Scan.pdf', { kind: 'vault', path: 'Scan.pdf' }, file))?.extraction;
    extraction?.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    const state = await settled(extraction ?? first.extraction, (current) => current.template !== null);
    expect([state.step, state.phase.kind, reads]).toEqual(['book', 'read', 0]);
    expect(state.draft?.statblocks.map((statblock) => statblock.included)).toEqual([true, false]);
    expect(state.statblocks.map((statblock) => statblock.fields.name)).toEqual(['Aboleth', 'Goblin']);
    expect(jobs.getSnapshot()).toMatchObject([{ pending: 'review' }]);
  });
});
