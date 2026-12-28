import type { BookItem } from '../../../../src/app/online/protocol/index.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { PARTY_BOOK } from '../../../../src/app/online/gm/book/partyMoves.ts';
import { workspace } from './fakeTable.ts';
import { ANA, BEN, keptBooks, openTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerDrags(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const PLAYERS = [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }];
const HEROES = { brannoch: { assetId: 'lib-brannoch' }, mira: { assetId: 'lib-mira' } };
/** An item as Atlas 0.24.0 kept it in a book: the comments of its note in every line of it. */
const OLD: BookItem = {
  id: '1'.repeat(24), at: 1, name: 'Bow %%SECRET%%', type: 'Weapon %%SECRET%%', rarity: 'Rare %%SECRET%%', tone: null, price: '%%SECRET%%', description: 'Old. %%SECRET%%', properties: [{ label: 'Trait %%SECRET%%', value: 'Light %%SECRET%%' }, { label: 'Curse', value: '%%SECRET%%' }],
};
const SHOWN = { id: OLD.id, at: 1, name: 'Bow', type: 'Weapon', rarity: 'Rare', tone: 'rare', price: null, description: 'Old.', properties: [{ label: 'Trait', value: 'Light' }] };

describe('an item kept in a book with the GM\'s comments in it', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
  });

  afterEach(async () => {
    await advance(0);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reaches whoever plays its character without them, and stays in the campaign\'s file as it was kept', async () => {
    const source = keptBooks();
    source.write('lib-brannoch', { ...EMPTY_BOOK, items: [OLD] });
    const { online, pages } = await openTable(new BookShelf(source), PLAYERS, undefined, undefined, HEROES);
    expect(pages.heard('book')[ANA]?.at(-1)).toMatchObject({ book: { items: [SHOWN] } });
    expect(JSON.stringify(pages.of(ANA).all())).not.toContain('SECRET');
    expect(source.dump()).toContain('SECRET');
    online.stop();
  });

  it('reaches nobody with them from the party\'s inventory or a changed bag', async () => {
    const source = keptBooks();
    source.write(PARTY_BOOK, { ...EMPTY_BOOK, items: [OLD] });
    source.write('lib-brannoch', { ...EMPTY_BOOK, items: [{ ...OLD, id: '2'.repeat(24) }] });
    const { online, pages, from } = await openTable(new BookShelf(source), PLAYERS, undefined, undefined, HEROES);
    from(ANA, { t: 'book-parts', bag: true });
    await advance(100);
    from(ANA, { t: 'book-party-take', items: [OLD.id], count: 1 });
    await advance(100);
    expect(pages.heard('book-party')[ANA]).toMatchObject([{ party: { items: [SHOWN] } }, { party: { items: [] } }]);
    expect(pages.heard('book-bag')[ANA]).toMatchObject([{ bag: { items: [{ name: 'Bow', price: null }, { name: 'Bow', price: null }] } }]);
    expect(JSON.stringify(pages.of(ANA).all())).not.toContain('SECRET');
    expect(source.dump()).toContain('SECRET');
    online.stop();
  });
});
