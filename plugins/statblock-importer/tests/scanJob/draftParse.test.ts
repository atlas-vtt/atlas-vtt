import { everythingIn } from './bookSaveSupport';
import { describe, expect, it } from 'vitest';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { draftFile, parseDraft } from '../../src/scanJob/book/draftParse';
import { bookPdf, fiveE } from './scanFixtures';

function draft(): BookDraft {
  const read = draftOf(bookPdf('f00d', 'Deep Dwellers.pdf', 8), [fiveE(1, 'Aboleth', {}, ['CHA:doubtful']), { ...fiveE(3, 'Goblin'), continuation: [300, 72, 560, 200] }], { templateId: null, createMode: 'new', folder: 'Bestiary' });
  const actions: DraftAction[] = [
    { type: 'setField', id: 'statblock-1', key: 'ac', value: 18 },
    { type: 'toggle', id: 'statblock-3' },
    { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: { page: 1, rect: [20, 30, 120, 130] } } },
    { type: 'addToken', name: 'Cave bat', crop: { page: 2, rect: [0, 0, 64, 64] } },
    { type: 'recordSaved', saved: [{ of: { kind: 'template' }, path: 'atlas-vtt/statblock-templates/Deep Dwellers.atlastemplate', written: 'w', made: 'm', templateId: 'deep-dwellers-abc123' }, { of: { kind: 'template', for: 'builtin:generic-hazard' }, path: 'atlas-vtt/statblock-templates/Hazard 2.atlastemplate', written: 'w', made: 'm', templateId: 'hazard-2-abc123' }], library: [{ of: { kind: 'art', id: 'statblock-1' }, tokenId: 'token-1', imagePath: 'Atlas/tokens/Aboleth.png', made: { art: 'a', name: 'Aboleth', statblockPath: null } }] },
  ];
  return actions.reduce(draftReducer, read);
}

describe('a draft read back', () => {
  it('reads a draft written before saves went into Atlas\'s library as one with no collection and no tokens there', () => {
    const written = draftReducer(draft(), { type: 'chooseCollection', collectionId: 'c1' });
    expect(parseDraft(JSON.stringify(draftFile(written)), 'f00d')).toEqual(written);
    const older = JSON.parse(JSON.stringify(draftFile(written))) as Record<string, unknown>;
    delete older.library;
    delete older.collectionId;
    expect(parseDraft(JSON.stringify(older), 'f00d')).toMatchObject({ collectionId: null, library: [] });
    expect(parseDraft(JSON.stringify({ ...older, library: [{ of: { kind: 'art', id: 'statblock-1' }, tokenId: 3 }] }), 'f00d')).toBeNull();
  });

  it('reads a draft written before a statblock had a template of its own as naming the book\'s', () => {
    const written = draftReducer(draft(), { type: 'chooseTemplate', id: 'statblock-3', templateId: 'ships' });
    const older = JSON.parse(JSON.stringify(draftFile(written))) as { statblocks: Record<string, unknown>[] };
    for (const statblock of older.statblocks) delete statblock.templateId;
    expect(parseDraft(JSON.stringify(older), 'f00d')?.statblocks.map((statblock) => statblock.templateId)).toEqual([null, null]);
    expect(parseDraft(JSON.stringify(draftFile(written)), 'f00d')?.statblocks.map((statblock) => statblock.templateId)).toEqual([null, 'ships']);
    const broken = JSON.parse(JSON.stringify(draftFile(written))) as { statblocks: Record<string, unknown>[] };
    if (broken.statblocks[0]) broken.statblocks[0].templateId = 7;
    expect(parseDraft(JSON.stringify(broken), 'f00d')).toBeNull();
  });

  it('reads art chosen from the vault, and art of a draft written before that as a square of its page', () => {
    const token = draftReducer(draft(), { type: 'setArt', id: 'statblock-3', art: { kind: 'vault', path: 'Art/Goblin.png', token: 'old1' } });
    expect(parseDraft(JSON.stringify(draftFile(token)), 'f00d')?.statblocks).toEqual(token.statblocks);
    const written = draftReducer(draft(), { type: 'setArt', id: 'statblock-3', art: { kind: 'vault', path: 'Art/Goblin.png' } });
    expect(parseDraft(JSON.stringify(draftFile(written)), 'f00d')?.statblocks.map((statblock) => statblock.art)).toEqual([{ kind: 'crop', crop: { page: 1, rect: [20, 30, 120, 130] } }, { kind: 'vault', path: 'Art/Goblin.png' }]);
    const older = JSON.parse(JSON.stringify(draftFile(written))) as { statblocks: Record<string, unknown>[] };
    if (older.statblocks[0]) older.statblocks[0].art = { page: 1, rect: [20, 30, 120, 130] };
    expect(parseDraft(JSON.stringify(older), 'f00d')?.statblocks[0]?.art).toEqual({ kind: 'crop', crop: { page: 1, rect: [20, 30, 120, 130] } });
    for (const art of [{ kind: 'vault', path: '' }, { kind: 'vault' }, { kind: 'drawn', page: 1, rect: [0, 0, 9, 9] }, { kind: 'crop', crop: { page: 1 } }]) {
      if (older.statblocks[0]) older.statblocks[0].art = art;
      expect(parseDraft(JSON.stringify(older), 'f00d'), JSON.stringify(art)).toBeNull();
    }
  });

  it('reads a token taken over from Atlas\'s library before as its picture alone, and forgets that token, which is the user\'s', () => {
    const file = JSON.parse(JSON.stringify(draftFile(draft()))) as { statblocks: Record<string, unknown>[]; library: unknown[] };
    const own = [...file.library];
    Object.assign(file.statblocks[1] ?? {}, { art: { kind: 'library', tokenId: 'old1', imagePath: 'atlas-vtt/assets/Goblin.png', linksNote: false } });
    file.library.push({ of: { kind: 'art', id: 'statblock-3' }, tokenId: 'old1', imagePath: 'atlas-vtt/assets/Goblin.png', made: { art: 'library|old1', name: 'Goblin', statblockPath: 'Bestiary/Goblin.md' }, chosen: true });
    const read = parseDraft(JSON.stringify(file), 'f00d');
    expect([read?.statblocks[1]?.art, read?.library]).toEqual([{ kind: 'vault', path: 'atlas-vtt/assets/Goblin.png' }, own]);
    Object.assign(file.statblocks[1] ?? {}, { art: { kind: 'library', tokenId: 'old1' } });
    expect(parseDraft(JSON.stringify(file), 'f00d')).toBeNull();
  });

  it('reads back the statblock a token was drawn for, and that statblocks without art get no token', () => {
    const written = draftReducer(draftReducer(draft(), { type: 'addToken', name: 'Goblin', crop: { page: 1, rect: [0, 0, 9, 9] }, statblock: 'statblock-3' }), { type: 'chooseInitials', on: false });
    const read = parseDraft(JSON.stringify(draftFile(written)), 'f00d');
    expect([read?.tokens.at(-1)?.statblock, read?.initials]).toEqual(['statblock-3', false]);
    expect(read).toEqual(written);
  });

  it('reads back that the vault took a statblock\'s art away, which keeps its token, and drops the mark beside art', () => {
    const written = draft();
    const marked = JSON.parse(JSON.stringify(draftFile(written))) as { statblocks: Record<string, unknown>[] };
    Object.assign(marked.statblocks[1] ?? {}, { artRemovedInVault: true });
    Object.assign(marked.statblocks[0] ?? {}, { artRemovedInVault: true });
    expect(parseDraft(JSON.stringify(marked), 'f00d')?.statblocks.map((statblock) => statblock.artRemovedInVault)).toEqual([undefined, true]);
  });
  it('is no draft when it is of another version, another PDF or broken', () => {
    const text = JSON.stringify(draftFile(draft()));
    expect(parseDraft(text, 'f00d')).toEqual(draft());
    expect(parseDraft(text, 'beef')).toBeNull();
    expect(parseDraft(text.replace('"version":1', '"version":2'), 'f00d')).toBeNull();
    expect(parseDraft(text.replace('"included":true', '"included":"yes"'), 'f00d')).toBeNull();
    expect(parseDraft(text.replace('"createMode":"new"', '"createMode":"maybe"'), 'f00d')).toBeNull();
    expect(parseDraft(text.slice(0, -10), 'f00d')).toBeNull();
    // The book's own template as a newer version keeps it: read without it, the draft would be written over that.
    expect(parseDraft(JSON.stringify({ ...JSON.parse(text) as object, schema: { version: 99 } }), 'f00d')).toBeNull();
  });
});

describe('what a draft knows of its PDF and its save', () => {
  const SHA = 'ab'.repeat(32);
  const PDF = bookPdf(SHA, 'Deep Dwellers.pdf', 8, { vaultPath: 'Books/Deep Dwellers.pdf', byteLength: 4096, firstPage: { width: 612, height: 792 } });

  it('reads a draft written before the library as one from outside the vault, saving every ticked statblock', () => {
    const older = JSON.parse(JSON.stringify(draftFile(draft()))) as Record<string, unknown> & { pdf: Record<string, unknown> };
    for (const key of ['saveScope', 'imported']) delete older[key];
    older.pdf = { sha256: 'f00d', fileName: 'Deep Dwellers.pdf', pageCount: 8 };
    expect(parseDraft(JSON.stringify(older), 'f00d')).toMatchObject({
      pdf: { sha256: 'f00d', fileName: 'Deep Dwellers.pdf', pageCount: 8, vaultPath: null, byteLength: null, firstPage: null },
      saveScope: 'ticked',
      imported: {},
    });
  });

  it('reads back where its PDF lies and what to save', () => {
    const seen = draftReducer({ ...draft(), pdf: PDF }, { type: 'chooseScope', scope: 'tokens' });
    const written = draftReducer(seen, { type: 'imported', from: seen, finished: everythingIn(seen), at: 1_700_000_000_000 });
    expect(parseDraft(JSON.stringify(draftFile(written)), SHA)).toEqual(written);
    expect(written).toMatchObject({ saveScope: 'tokens' });
    const odd = { ...written, saveScope: 'some', pdf: { ...PDF, vaultPath: '', firstPage: { width: 0, height: 9 } } };
    expect(parseDraft(JSON.stringify(draftFile(odd as typeof written)), SHA)).toMatchObject({ saveScope: 'ticked', pdf: { vaultPath: null, firstPage: null } });
  });

  it('keeps the vault path while the PDF comes from outside the vault', () => {
    const opened = { ...draft(), pdf: PDF };
    expect(draftReducer(opened, { type: 'seen', pdf: { ...PDF, vaultPath: null, byteLength: null, firstPage: null } })).toBe(opened);
    expect(draftReducer(opened, { type: 'seen', pdf: { ...PDF, fileName: 'Deeper.pdf', vaultPath: 'Moved/Deeper.pdf' } }).pdf).toEqual({ ...PDF, fileName: 'Deeper.pdf', vaultPath: 'Moved/Deeper.pdf' });
  });
});
