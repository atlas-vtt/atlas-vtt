import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { ANA, BEN, openTable, type OpenTable } from './bookTableHarness.ts';
import { workspace } from './fakeTable.ts';
import { advanceSettled as advance } from './settled.ts';

vi.mock('obsidian', () => ({ Notice: class {}, normalizePath: (path: string) => path, requestUrl: () => Promise.resolve({ status: 201, json: null }), PluginSettingTab: class {}, Setting: class {}, Platform: { isDesktopApp: true, isMobile: false, isPhone: false } }));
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

/** Whose hands the page of `player` shows as up. */
function upOn(table: OpenTable, player: string): string[] {
  const last = table.pages.of(player).inbox.filter((body) => body.t === 'hands').at(-1);
  return last?.t === 'hands' ? last.hands.map(({ name }) => name) : [];
}

describe('hands raised at a running table', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    workspace.leaves = [];
    workspace.presented = null;
  });

  afterEach(() => {
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('go down with who left while the GM\'s own link was gone, and stay up with who is still there', async () => {
    const table = await openTable(new BookShelf(), PLAYERS);
    table.from(ANA, { t: 'hand', up: true });
    table.from(BEN, { t: 'hand', up: true });
    await advance(1_000);
    expect(upOn(table, BEN)).toEqual(['Ana', 'Ben']);

    table.relay.outbox.close(1006);
    await advance(1_000);
    // The relay welcomes the GM back with who is there, and never says that Ana went.
    table.relay.outbox.welcome([PLAYERS[1]!]);
    await advance(1_000);
    expect(upOn(table, BEN)).toEqual(['Ben']);
    expect(table.online.table?.hands.list().map(({ name }) => name)).toEqual(['Ben']);
    table.online.stop();
  });
});
