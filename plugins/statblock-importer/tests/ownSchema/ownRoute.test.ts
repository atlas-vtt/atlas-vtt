import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parseTemplate } from '../../src/atlasModel/statblocks/format/parseTemplate';
import type { StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { asAtlasFile } from '../../src/ownSchema/tokenFields';
import { fiveEBook, layoutDBook, proseBook } from '../scanJob/textBooks';
import { boxAround, openedBook, type OwnBook } from './ownBookSupport';
import { boxAll, drawnBook, names, read } from './flowSupport';

// The draft's autosave and the teacher time their writes on the window.
beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const templatesOf = (book: OwnBook): readonly StatblockTemplate[] => book.draft().schema?.templates ?? [];

describe('a book no profile knows', () => {
  it('gives the statblocks boxed as it prints them, into a template of its own', async () => {
    const { own: book, drawn } = await drawnBook();
    const { statblocks } = book.draft();
    expect(statblocks.map(({ fields }) => fields.name)).toEqual(drawn.map(({ name }) => name));
    const [first] = statblocks;
    const template = templatesOf(book).find(({ id }) => id === first?.templateId);
    expect(template?.fields.map(({ label }) => label)).toEqual(expect.arrayContaining(['Speed', 'Skills', 'Senses', 'Languages', 'CR']));
    const speed = template?.fields.find(({ label }) => label === 'Speed')?.key ?? '';
    expect(statblocks.map(({ fields }) => fields[speed])).toEqual([20, 21, 22, 23, 24, 25].map((feet) => `${feet} ft.`));
  });

  it("gives a token its numbers in fields Atlas knows, and moves the printed lines off Atlas's keys", async () => {
    const { own: book } = await drawnBook();
    const [template] = templatesOf(book);
    const meaning = Object.fromEntries((template?.fields ?? []).flatMap((field) => (field.meaning ? [[field.meaning, field.key]] : [])));
    expect(meaning).toMatchObject({ 'hit-points': 'hp', armor: 'ac' });
    expect(book.draft().statblocks.map(({ fields }) => fields.hp)).toEqual([7, 8, 9, 10, 11, 12]);
    const printed = template?.fields.find(({ label, key }) => label === 'HP' && key !== 'hp');
    expect(book.draft().statblocks[0]?.fields[printed?.key ?? '']).toBe('7 (2d6)');
  });

  it('leaves a number it cannot tell open, and says so, rather than handing it to a token', async () => {
    const [first] = (await drawnBook()).own.draft().statblocks;
    // The book sets its initiative in the same words as its armour.
    expect(Object.values(first?.fields ?? {})).toContain('11 Initiative +0 (10)');
    expect(first?.fields.ac).toBeUndefined();
    expect(first?.doubts.map(({ flag }) => flag)).toContain('token-none:ac');
  });

  it("writes templates Atlas's own reader takes whole", async () => {
    const templates = templatesOf((await drawnBook(6, 2)).own);
    expect(templates.length).toBeGreaterThan(0);
    for (const template of templates) {
      const read = parseTemplate(asAtlasFile(template));
      expect([read.status, read.problems]).toEqual(['ok', []]);
      expect(read.template?.fields.map(({ key }) => key)).toEqual(template.fields.map(({ key }) => key));
    }
  });

  it('asks no template of the vault: it stands on none', async () => {
    const { statblocks, schema } = (await drawnBook(4)).own.draft();
    const own = new Set(schema?.templates.map(({ id }) => id));
    expect(statblocks.map(({ templateId }) => own.has(templateId ?? ''))).toEqual([true, true, true, true]);
  });
});

describe('a book in which nothing is found', () => {
  it('opens with nothing in it, and one box alone reads the statblock', async () => {
    const { bytes, drawn: [only] } = await fiveEBook(0, 1);
    if (!only) throw new Error('The book has no statblock.');
    const book = await openedBook(bytes);
    expect([book.draft().statblocks, book.log.reads]).toEqual([[], 0]);
    book.extraction.frames.box({ page: only.page, rect: boxAround(only).parts[0]?.rect ?? [0, 0, 0, 0] });
    await book.read();
    const statblock = book.named(only.name);
    expect(statblock.fields).toMatchObject({ hp: 7 });
    expect(Object.values(statblock.fields)).toContain('20 ft.');
    expect(Object.keys(statblock.regions ?? {})).toEqual(expect.arrayContaining(['name', 'hp']));
  });

  it('is open to boxes too where it holds only prose', async () => {
    const book = await openedBook((await proseBook()).bytes);
    expect([book.draft().statblocks, book.extraction.teaches]).toEqual([[], true]);
  });
});

describe('a book a profile knows', () => {
  it('is read into the template its profile names, with nothing made of the book', async () => {
    const { bytes, drawn } = await layoutDBook(8);
    const book = await openedBook(bytes);
    await boxAll(book, drawn);
    expect(book.draft().schema ?? null).toBeNull();
    expect(book.draft().statblocks).toHaveLength(8);
    expect(book.draft().templateId).toMatch(/^builtin:/);
  });
});

describe('a book opened for the first time', () => {
  it('holds no statblock, however many its pages print, and reads none before the user draws a box', async () => {
    const { bytes, drawn } = await fiveEBook(0, 6);
    const book = await openedBook(bytes);
    await read(book);
    expect([book.draft().statblocks, book.log.reads]).toEqual([[], 0]);
    await boxAll(book, drawn.slice(2, 3));
    expect(names(book)).toEqual([drawn[2]?.name]);
  });
});
