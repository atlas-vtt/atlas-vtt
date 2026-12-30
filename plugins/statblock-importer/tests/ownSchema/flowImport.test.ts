import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parseTemplate } from '../../src/atlasModel/statblocks/format/parseTemplate';
import { fieldsShownBy, flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import type { Atlas } from '../../src/atlas/atlas';
import { withNewFields } from '../../src/ownSchema/ownTemplates';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { boxesOf } from '../../src/scanJob/book/ground';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import { teachingFile } from '../../src/teach/teachingParse';
import { propertiesOf } from '../scanJob/bookSaveSupport';
import { bookPdf, memoryAdapter, tokenLibrary } from '../scanJob/scanFixtures';
import { makeExtraction, PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { fiveEBook, textPages } from '../scanJob/textBooks';
import { acts, at, boxedBook, foundBook, importing, keyOf, placeOf, read, statblock, TEMPLATE, type FlowBook } from './flowSupport';
import { boxAround, openedBook, readerOver } from './ownBookSupport';

/** What an import wrote stays whole, whatever became of its files since and however the book is read by then. */

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const NAMES = ['Fen Stalker', 'Bog Hound', 'Ash Beetle', 'Mire Toad'];
const LANTERN = 'Bestiary/Mire Lantern.md';

/** The number printed as `printed` on the first statblock pointed at as `role`. */
async function pointed({ own }: FlowBook, role: 'hit-points' | 'armour' | 'initiative', printed: string): Promise<void> {
  const first = statblock(own, 0);
  acts(own).said(first, { kind: 'role', role, at: placeOf(first, keyOf(first, printed)) });
  await read(own);
}

interface TemplateFile { readonly name?: string; readonly header: { readonly hidden: readonly string[] } }

/** The template file of an import of the book as it is read now, changed by the user, and brought up to what `then` made of the book. */
async function changedInAtlas(book: FlowBook, then: () => Promise<void>): Promise<string> {
  const over = importing(book.own.draft(), [0]);
  await over.book.save();
  const mine = JSON.stringify({ ...JSON.parse(over.vault.files.get(TEMPLATE) ?? '') as object, name: 'Mine' });
  await then();
  const now = withNewFields(mine, at(book.own.draft().schema?.templates ?? [], 0));
  if (now === null) throw new Error('The template lacks nothing.');
  return now;
}

describe('a template the user changed in Atlas', () => {
  it('takes a line for the armour and the initiative pointed at since, in one row, under ids of their own', async () => {
    const book = await boxedBook(NAMES, (n) => [{ label: 'Shell', text: `${12 + n}` }, { label: 'Quickness', text: `+${n}` }, { label: 'Speed', text: '30 ft.' }]);
    const text = await changedInAtlas(book, async () => {
      await pointed(book, 'armour', '12');
      await pointed(book, 'initiative', '+0');
    });
    const { template, problems } = parseTemplate(text);
    const blocks = flattenReadingOrder(template?.layout.blocks ?? []);
    expect([(JSON.parse(text) as TemplateFile).name, problems]).toEqual(['Mine', []]);
    expect(blocks.flatMap((block) => fieldsShownBy(block))).toEqual(expect.arrayContaining(['name', 'ac', 'initiative', 'shell', 'speed']));
    expect(new Set(blocks.map(({ id }) => id)).size).toBe(blocks.length);
  });

  it('shows the hit points pointed at since, which its header left out while the book had none', async () => {
    const book = await boxedBook(NAMES, (n) => [{ label: 'Vitality', text: `${15 + n}` }, { label: 'Speed', text: '30 ft.' }]);
    const over = importing(book.own.draft(), [0]);
    await over.book.save();
    expect((JSON.parse(over.vault.files.get(TEMPLATE) ?? '') as TemplateFile).header.hidden).toContain('hp');
    const text = await changedInAtlas(book, () => pointed(book, 'hit-points', '15'));
    expect((JSON.parse(text) as TemplateFile).header.hidden).toEqual(['level', 'type', 'description']);
  });
});

describe('an import after files of the one before are gone', () => {
  it('writes the template again where the user deleted it, and names it in the new note as in the old', async () => {
    const { own } = await foundBook(4);
    const { book, vault, store } = importing(own.draft(), [0]);
    await book.save();
    book.reopen();
    vault.files.delete(TEMPLATE);
    book.edit({ type: 'toggle', id: at(store.getState().draft?.statblocks ?? [], 1).id });
    await book.save();
    const { id } = JSON.parse(vault.files.get(TEMPLATE) ?? '{}') as { readonly id?: string };
    expect(id).toBeDefined();
    expect([LANTERN, 'Bestiary/Mire Heron.md'].map((path) => propertiesOf(vault.files.get(path))['atlas-template'])).toEqual([id, id]);
  });

  it('leaves another template that took the name of the one deleted, and writes its own beside it', async () => {
    const { own } = await foundBook(4);
    const { book, vault, store } = importing(own.draft(), [0]);
    await book.save();
    book.reopen();
    const theirs = JSON.stringify({ ...JSON.parse(vault.files.get(TEMPLATE) ?? '{}') as object, id: 'another-abc123' });
    vault.files.set(TEMPLATE, theirs);
    book.edit({ type: 'toggle', id: at(store.getState().draft?.statblocks ?? [], 1).id });
    await book.save();
    const written = [...vault.files].flatMap(([path, text]) => (path.endsWith('.atlastemplate') && path !== TEMPLATE ? [parseTemplate(text).template?.id] : []));
    expect([vault.files.get(TEMPLATE), written]).toEqual([theirs, [propertiesOf(vault.files.get(LANTERN))['atlas-template']]]);
  });

  it('writes a creature whose note was deleted, and that was removed and boxed again', async () => {
    const { own } = await foundBook(4);
    const { book, vault, store } = importing(own.draft(), [0]);
    await book.save();
    vault.files.delete(LANTERN);
    book.reopen();
    const first = at(store.getState().draft?.statblocks ?? [], 0);
    book.edit({ type: 'removeStatblock', id: first.id });
    book.edit({ type: 'box', id: 'boxed-again', frame: boxesOf(first) });
    book.edit({ type: 'setField', id: 'boxed-again', key: 'name', value: 'Mire Lantern' });
    await book.save();
    expect([store.getState().saving.kind, vault.files.has(LANTERN)]).toEqual(['idle', true]);
  });
});

describe('two books of one file name open at once', () => {
  it('are each imported, with a template of their own', async () => {
    const atlas: Atlas = { sheet: null, tokens: tokenLibrary(), systems: null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null };
    const [one, two] = [(await openedBook((await fiveEBook(0, 4)).bytes)).draft(), (await openedBook((await fiveEBook(1, 4)).bytes)).draft()];
    const first = importing(one, [0], { atlas: () => atlas });
    const second = importing(two, [1], { atlas: () => atlas }, first.vault);
    await first.book.save();
    await second.book.save();
    expect([second.store.getState().saving, second.store.getState().step]).toEqual([{ kind: 'idle' }, 'saved']);
    const ids = [LANTERN, 'Bestiary/Mire Heron.md'].map((path) => propertiesOf(first.vault.files.get(path))['atlas-template']);
    const files = [...first.vault.files].flatMap(([path, text]) => (path.endsWith('.atlastemplate') ? [[path, (JSON.parse(text) as { readonly id: string }).id]] : []));
    expect(files).toEqual([[TEMPLATE, ids[0]], [TEMPLATE.replace('Dwellers', 'Dwellers 2'), ids[1]]]);
  });
});

describe('a book the user worked on when it was read into a template of the vault', () => {
  it('goes on being read into it, with the values they fixed', async () => {
    const { bytes, drawn } = await fiveEBook(0, 4);
    const { pages, info } = await textPages(bytes);
    const disk = memoryAdapter();
    const first = at(drawn, 0);
    const box = boxAround(first);
    const read0 = { id: 'statblock-0', page: first.page, rect: first.box, fields: { name: first.name, hp: 7, ac: 11 }, doubts: [] };
    const base = draftOf(bookPdf(info.sha256, 'Deep Dwellers.pdf', info.pageCount), [read0], { templateId: 'builtin:5e-2024-monster', createMode: 'extended', folder: 'Bestiary' });
    const draft: BookDraft = { ...base, statblocks: base.statblocks.map((each) => ({ ...each, boxed: true, worked: true, included: true, fields: { ...each.fields, hp: 77 } })) };
    const teaching: BookTeaching = { version: 1, boxes: [box], answers: [], fixes: [{ statblock: box, key: 'ac', value: { kind: 'typed', text: '15' } }] };
    await disk.write(`${PLUGIN_DIR}/teaching/${info.sha256}.json`, JSON.stringify(teachingFile({ sha256: info.sha256, teaching })));
    const own = makeExtraction([], info.pageCount, { text: readerOver(pages), disk, draft, sha256: info.sha256 });
    await own.extraction.teacher?.resume();
    await read(own);
    const after = own.extraction.store.getState().draft;
    expect([after?.templateId, after?.createMode, after?.schema]).toEqual(['builtin:5e-2024-monster', 'extended', undefined]);
    expect(after?.statblocks.find(({ id }) => id === 'statblock-0')?.fields).toMatchObject({ hp: 77, ac: 15 });
    expect(own.extraction.teacher?.taught?.boxes).toEqual([{ id: 'statblock-0', ...box }]);
    await own.extraction.dispose();
  });

  it('is read by its own print where they had done nothing with it yet', async () => {
    const { bytes } = await fiveEBook(0, 4);
    const { pages, info } = await textPages(bytes);
    const draft = draftOf(bookPdf(info.sha256, 'Deep Dwellers.pdf', info.pageCount), [], { templateId: 'builtin:5e-2024-monster', createMode: 'extended', folder: 'Bestiary' });
    const own = makeExtraction([], info.pageCount, { text: readerOver(pages), draft, sha256: info.sha256 });
    await read(own);
    await own.extraction.teacher?.readAgain();
    await read(own);
    expect(own.extraction.store.getState().draft?.schema?.templates).toHaveLength(1);
    await own.extraction.dispose();
  });
});
