import { describe, expect, it } from 'vitest';
import { undoPreview, type ImportUndo } from '../../src/scanJob/book/importUndo';

const before = { saved: [], library: [], imported: {} };

describe('what Undo import says it will do', () => {
  it('counts the tokens an import made, which leave the library, apart from those it only changed, which are changed back', () => {
    const changedOnly: ImportUndo = { files: [], made: [], changed: new Map([['t1', { name: 'Fen Wisp' }], ['t2', {}]]), removed: [], stamps: new Map(), before };
    expect(undoPreview(changedOnly, { saved: [], library: [] })).toEqual({ notes: 0, pictures: 0, restored: 0, tokens: 0, changedTokens: 1 });
    const madeAndChanged: ImportUndo = { ...changedOnly, made: ['t3'], changed: new Map([['t3', { name: 'Ash Heron' }], ['t1', { statblockPath: 'Bestiary/Fen Wisp.md' }]]) };
    expect(undoPreview(madeAndChanged, { saved: [], library: [] })).toMatchObject({ tokens: 1, changedTokens: 1 });
  });
});
