import { parseYaml } from 'obsidian';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import { readStatblocks, type BookDraft, type Crop } from '../../src/scanJob/book/bookDraft';
import { saveBook, type BookSaveInput, type BookSaveResult } from '../../src/scanJob/book/bookSave';
import { mayShowTokens } from '../../src/scanJob/book/chosenTokens';
import { libraryNow, type LibraryNow } from '../../src/scanJob/book/libraryTokens';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { importList, type FinishedItems } from '../../src/scanJob/book/importList';
import { kindTemplatesOf } from '../../src/scanJob/kindTemplates';
import { templateFor } from '../../src/scanJob/scanCreate';
import type { BookTemplate, CreateMode } from '../../src/extract/extractionState';
import { keyCounts, rankTemplates } from '../../src/scanJob/templateFit';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { bookPdf, fiveE, tickedDraftOf, type MemoryVault } from './scanFixtures';

/** A book of three statblocks saved into a vault in memory, its pictures drawn as bytes naming their crop. */

export const FIVE_E = 'builtin:5e-2024-monster';
export const NAMES = { unnamed: 'Unnamed statblock', token: 'Token' };
export const ART: Crop = { page: 1, rect: [300, 80, 400, 180] };
export const BAT: Crop = { page: 4, rect: [10, 10, 74, 74] };

export function frontmatterOf(text: string | undefined): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---\n$/.exec(text ?? '');
  if (!match) throw new Error('The note has no frontmatter, or has a body.');
  return parseYaml(match[1] ?? '') as Record<string, unknown>;
}

/** A note's properties, whatever body the user wrote below them. */
export function propertiesOf(text: string | undefined): Record<string, unknown> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text ?? '');
  if (!match) throw new Error('The note has no frontmatter.');
  return parseYaml(match[1] ?? '') as Record<string, unknown>;
}

/** The book with no token for a statblock without art, but where a test turns them on (`WITH_INITIALS`). */
export function book(...actions: DraftAction[]): BookDraft {
  const read = tickedDraftOf(bookPdf('f00d', 'Deep Dwellers.pdf', 8), [fiveE(1, 'Aboleth', {}, ['CHA:doubtful']), fiveE(3, 'Goblin'), fiveE(5, 'Ogre')], { templateId: FIVE_E, createMode: 'with', folder: 'Bestiary' });
  return actions.reduce(draftReducer, draftReducer(read, { type: 'chooseInitials', on: false }));
}

/** A statblock without art gets a token of its initials, as a book does by itself. */
export const WITH_INITIALS: DraftAction = { type: 'chooseInitials', on: true };

export function bytesOf(text: string): ArrayBuffer {
  const bytes = new TextEncoder().encode(text);
  const data = new ArrayBuffer(bytes.length);
  new Uint8Array(data).set(bytes);
  return data;
}

/** A picture for every crop, its bytes saying which crop it is, counted as drawn. */
export function pictures(failing: readonly Crop[] = []): { draw: (crop: Crop) => Promise<ArrayBuffer>; drawn: Crop[] } {
  const drawn: Crop[] = [];
  return {
    drawn,
    draw: async (crop) => {
      drawn.push(crop);
      if (failing.includes(crop)) throw new Error('The page could not be drawn.');
      return bytesOf(`png ${crop.page} ${crop.rect.join(' ')}`);
    },
  };
}

/** The template the book's notes name, from the built-ins. */
export function bookTemplate(draft: BookDraft, mode: CreateMode = 'with'): BookTemplate {
  const statblocks = readStatblocks(draft).filter((statblock) => statblock.templateId === undefined);
  const templates = templatesFrom([]);
  return templateFor({ statblocks, templates, fits: rankTemplates(keyCounts(statblocks), templates, FIVE_E), templateId: FIVE_E, mode, fileName: draft.pdf.fileName, unnamed: 'x' });
}

/** All that waits in the book, as an import that lost nothing finishes it. */
export function everythingIn(draft: BookDraft): FinishedItems {
  const { statblocks, tokens } = importList(draft);
  return { statblocks: statblocks.map(({ id }) => id), tokens: tokens.map(({ id }) => id) };
}

export async function save(vault: MemoryVault, draft: BookDraft, draw: (crop: Crop) => Promise<ArrayBuffer>, mode: CreateMode = 'with', tokens: TokenLibrary | null = null, cutOut?: BookSaveInput['cutOut'], now: LibraryNow | null = null): Promise<{ draft: BookDraft; failed: number } & Pick<BookSaveResult, 'patched' | 'conflicts' | 'keptPictures' | 'keptFiles'> & { readonly finished: FinishedItems }> {
  const book = bookTemplate(draft, mode);
  const kinds = kindTemplatesOf(readStatblocks(draft), templatesFrom([]), mode, 'x', book.made ? [book.template] : []);
  let current = draft;
  const input: BookSaveInput = {
    libraryNow: now ?? (tokens && mayShowTokens(draft) ? await libraryNow(tokens) : null),
    vault, draft, book, kinds, picture: draw, names: NAMES, options: { pause: () => Promise.resolve() }, tokens, cutOut,
    vaultPicture: async (path) => {
      const bytes = await vault.readBinary(path);
      if (!bytes) throw new Error('No such picture.');
      return bytes;
    },
    initials: ({ letters }, side) => Promise.resolve(bytesOf(`initials ${letters} ${side}`)),
    record: (record) => {
      current = draftReducer(current, { type: 'recordSaved', ...record });
    },
  };
  let finished: FinishedItems = { statblocks: [], tokens: [] };
  const result = await saveBook({ ...input, ended: (items) => { finished = items; } });
  // What the save told as it went is what it hands back: a save cut off goes on from the same record.
  if (JSON.stringify([current.saved, current.library]) !== JSON.stringify([result.saved, result.library])) throw new Error('The save recorded otherwise than it returned.');
  return { draft: current, failed: result.failed.length, patched: result.patched, conflicts: result.conflicts, keptPictures: result.keptPictures, keptFiles: result.keptFiles, finished };
}
