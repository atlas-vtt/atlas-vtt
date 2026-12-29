import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Atlas } from '../../src/atlas/atlas';
import { TEMPLATE_EXTENSION, TEMPLATE_FOLDER, templatesFrom } from '../../src/atlas/vaultTemplates';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { propertiesOf, bytesOf } from '../scanJob/bookSaveSupport';
import { bookOver, type BookOver } from '../scanJob/scanBookSupport';
import { fiveEBook } from '../scanJob/textBooks';
import { openedBook } from './ownBookSupport';

beforeAll(async () => {
  vi.stubGlobal('window', globalThis);
  read = (await openedBook((await fiveEBook(0, 4)).bytes)).draft();
});

let read: BookDraft;
const NO_PARTS: Atlas = { sheet: null, tokens: null, systems: null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null };
const KEEPS_PRINTS: Atlas = { ...NO_PARTS, keepsPrints: true };
const FOLDER: DraftAction = { type: 'setFolder', folder: 'Bestiary' };
const NOTE = 'Bestiary/Mire Lantern.md';
const PRINT = 'Bestiary/print/Mire Lantern.webp';
const TEMPLATE = `${TEMPLATE_FOLDER}/Deep Dwellers.${TEMPLATE_EXTENSION}`;

/** The book with its first `ticked` statblocks ticked, over a vault in memory; the pictures of the print are bytes naming their parts. */
function importing(ticked = 2, ...actions: DraftAction[]): ReturnType<typeof importingWith> {
  return importingWith(KEEPS_PRINTS, ticked, ...actions);
}

/** The same with the Atlas the vault has. */
function importingWith(atlas: Atlas | null, ticked = 2, ...actions: DraftAction[]): BookOver & { readonly drawn: (readonly Crop[])[] } {
  const drawn: (readonly Crop[])[] = [];
  const ticks = read.statblocks.flatMap(({ id, included }, at): DraftAction[] => (included === at < ticked ? [] : [{ type: 'toggle', id }]));
  const draft = [FOLDER, ...ticks, ...actions].reduce(draftReducer, read);
  const over = bookOver(draft, { print: async (parts) => { drawn.push(parts); return bytesOf(`print ${JSON.stringify(parts)}`); }, atlas: () => atlas });
  over.store.setState({ templates: templatesFrom([]) });
  over.book.refit();
  return { ...over, drawn };
}

describe('an import of a book read by its own print', () => {
  it('writes one template named after the book, a note a statblock that names it, and the print in the note', async () => {
    const { book, vault, store, drawn } = importing();
    await book.save();
    expect(store.getState().step).toBe('saved');
    expect([...vault.files.keys()].sort()).toEqual([TEMPLATE, NOTE, 'Bestiary/Mire Heron.md'].sort());
    const template = JSON.parse(vault.files.get(TEMPLATE) ?? '') as { readonly id: string };
    const note = vault.files.get(NOTE) ?? '';
    expect(propertiesOf(note)).toMatchObject({ name: 'Mire Lantern', hp: 7, speed: '20 ft.' });
    expect(Object.values(propertiesOf(note))).toContain(template.id);
    expect(note.split('---\n').at(-1)?.trim()).toBe(`![[${PRINT}|atlas-print]]`);
    expect([...vault.pictures.keys()].sort()).toEqual(['Bestiary/print/Mire Heron.webp', PRINT]);
    expect(drawn).toHaveLength(2);
  });

  it('leaves a number the reading could not tell out of the note', async () => {
    const { book, vault } = importing(1);
    await book.save();
    expect(propertiesOf(vault.files.get(NOTE))).not.toHaveProperty('ac');
  });

  it('takes its notes and pictures back with one Undo, and leaves the template a later note may name', async () => {
    const { book, vault } = importing();
    await book.save();
    await book.undo();
    expect([[...vault.files.keys()], [...vault.pictures.keys()]]).toEqual([[TEMPLATE], []]);
  });

  it('writes no picture where the user wants none', async () => {
    const { book, vault, drawn } = importing(1, { type: 'choosePrints', prints: false });
    await book.save();
    expect([[...vault.pictures.keys()], drawn]).toEqual([[], []]);
    expect(vault.files.get(NOTE)).not.toContain('![[');
  });

  it('writes no picture where Atlas would send it to players, or is not there to keep it, whatever the switch was left at', async () => {
    for (const atlas of [NO_PARTS, null]) {
      const { book, vault, drawn } = importingWith(atlas, 1);
      await book.save();
      expect([[...vault.pictures.keys()], drawn, vault.files.has(NOTE)]).toEqual([[], [], true]);
      expect(vault.files.get(NOTE)).not.toContain('![[');
    }
  });

  it("adds what a later reading uses to the template the user changed in Atlas, and keeps their changes", async () => {
    const { book, vault, store } = importing(1);
    await book.save();
    const theirs = JSON.parse(vault.files.get(TEMPLATE) ?? '') as { name: string; fields: { key: string }[] };
    vault.files.set(TEMPLATE, JSON.stringify({ ...theirs, name: 'My monsters', fields: theirs.fields.filter(({ key }) => key !== 'speed') }));
    book.reopen();
    const { draft } = store.getState();
    const second = draft?.statblocks[1];
    if (!draft?.schema || !second) throw new Error('The book closed.');
    book.edit({ type: 'toggle', id: second.id });
    const templates = draft.schema.templates.map((template) => ({ ...template, fields: [...template.fields, { key: 'gear', label: 'Gear', type: 'text' as const }] }));
    store.setState({ draft: { ...store.getState().draft ?? draft, schema: { ...draft.schema, templates } } });
    book.refit();
    await book.save();
    const now = JSON.parse(vault.files.get(TEMPLATE) ?? '') as { name: string; fields: { key: string }[] };
    expect([now.name, now.fields.map(({ key }) => key).filter((key) => key === 'gear' || key === 'speed')]).toEqual(['My monsters', ['speed', 'gear']]);
  });
});

describe("the book's draft on its disk", () => {
  it('is read back as it was, its templates and pictures of the print too', async () => {
    const { book, store } = importing(1);
    await book.save();
    const { draft } = store.getState();
    if (!draft) throw new Error('The book closed.');
    const again = parseDraft(JSON.stringify(draftFile(draft)), draft.pdf.sha256);
    const files = (saved: BookDraft['saved'] = []): BookDraft['saved'] => [...saved].sort((a, b) => a.path.localeCompare(b.path));
    expect({ ...again, saved: files(again?.saved) }).toEqual({ ...draft, saved: files(draft.saved) });
    // An older plugin refuses a draft with a file of a kind it does not know.
    expect(JSON.stringify((draftFile(draft) as { readonly saved: unknown }).saved)).not.toContain('"print"');
  });
});
