import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TEMPLATE_EXTENSION, TEMPLATE_FOLDER, templatesFrom } from '../../src/atlas/vaultTemplates';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { propertiesOf } from '../scanJob/bookSaveSupport';
import { bookOver, type BookOver } from '../scanJob/scanBookSupport';
import { fiveEBook } from '../scanJob/textBooks';
import { openedBook } from './ownBookSupport';

beforeAll(async () => {
  vi.stubGlobal('window', globalThis);
  read = (await openedBook((await fiveEBook(0, 4)).bytes)).draft();
});

let read: BookDraft;
const FOLDER: DraftAction = { type: 'setFolder', folder: 'Bestiary' };
const NOTE = 'Bestiary/Mire Lantern.md';
const TEMPLATE = `${TEMPLATE_FOLDER}/Deep Dwellers.${TEMPLATE_EXTENSION}`;

/** The book with its first `ticked` statblocks ticked, over a vault in memory. */
function importing(ticked = 2): BookOver {
  const ticks = read.statblocks.flatMap(({ id, included }, at): DraftAction[] => (included === at < ticked ? [] : [{ type: 'toggle', id }]));
  const over = bookOver([FOLDER, ...ticks].reduce(draftReducer, read));
  over.store.setState({ templates: templatesFrom([]) });
  over.book.refit();
  return over;
}

describe('an import of a book read by its own print', () => {
  it('writes one template named after the book, a note a statblock that names it, and nothing of the page beside them', async () => {
    const { book, vault, store } = importing();
    await book.save();
    expect(store.getState().step).toBe('saved');
    expect([...vault.files.keys()].sort()).toEqual([TEMPLATE, NOTE, 'Bestiary/Mire Heron.md'].sort());
    const template = JSON.parse(vault.files.get(TEMPLATE) ?? '') as { readonly id: string };
    const note = vault.files.get(NOTE) ?? '';
    expect(propertiesOf(note)).toMatchObject({ name: 'Mire Lantern', hp: 7, speed: '20 ft.' });
    expect(Object.values(propertiesOf(note))).toContain(template.id);
    // What a note lacks reaches no export of it and no player: no picture lies in the vault, and no text names the page.
    expect([...vault.pictures.keys()]).toEqual([]);
    for (const [path, text] of vault.files) {
      if (path !== TEMPLATE) expect(text.split('---\n').at(-1)).toBe('');
      expect(text).not.toMatch(/!\[|\.webp|\.pdf|page=/);
      expect(text).not.toContain(read.pdf.sha256);
    }
  });

  it('leaves a number the reading could not tell out of the note', async () => {
    const { book, vault } = importing(1);
    await book.save();
    expect(propertiesOf(vault.files.get(NOTE))).not.toHaveProperty('ac');
  });

  it('takes its notes back with one Undo, and leaves the template a later note may name', async () => {
    const { book, vault } = importing();
    await book.save();
    await book.undo();
    expect([...vault.files.keys()]).toEqual([TEMPLATE]);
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
  it('is read back as it was, its templates too', async () => {
    const { book, store } = importing(1);
    await book.save();
    const { draft } = store.getState();
    if (!draft) throw new Error('The book closed.');
    const again = parseDraft(JSON.stringify(draftFile(draft)), draft.pdf.sha256);
    expect(again).toEqual(draft);
  });
});
