import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requests } from '../../../mocks/obsidian';
import { parseSavedBook, withoutCharacter, type SaveBookRequest } from '../../../../src/app/online/protocol/index.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { EMPTY_BOOK } from '../../../../src/app/online/gm/book/bookStore.ts';
import { PARTY_BOOK } from '../../../../src/app/online/gm/book/partyMoves.ts';
import { setNoteLinkGate } from '../../../../src/app/online/gm/book/noteLinkGate.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { vaultNoteLinks } from '../../../../src/app/plugin/vaultNoteLinks';
import { FakeNotes } from './fakeNotes.ts';
import { playedCampaigns } from './fakeSeats.ts';
import { workspace } from './fakeTable.ts';
import { ANA, ANA_OWN, BRANNOCH, SAVED, openTable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null { return null; }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

const HERO = 'library-hero';
const player = { id: ANA, name: 'Ana', characters: ['second'] };
const note = { id: 'a'.repeat(24), title: 'Ana only', body: 'At the mill', at: 1 };
const pin = { id: 'b'.repeat(24), x: 0.5, y: 0.5, kind: 'danger' as const, title: 'Mill', body: 'Goblins' };
const item = { id: 'c'.repeat(24), name: 'Wand', description: '[[Fireball]]', type: null, rarity: null, price: null, properties: [], at: 1 };
let table: OpenTable;
const saves: SaveBookRequest[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  vi.stubGlobal('window', globalThis);
  saves.length = 0;
  requests.answer = async (request) => {
    if (request.method === 'PUT' && typeof request.body === 'string') saves.push(JSON.parse(request.body) as SaveBookRequest);
    return { status: 204, json: null };
  };
});

afterEach(() => {
  table?.online.stop();
  table?.online.stop();
  requests.answer = null;
  setNoteLinkGate(null);
  setQuestGate(null);
  workspace.assets = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('leaves exactly what Atlas saves after Ana loses the character, including the party inventory and its links', async () => {
  const vault = new FakeNotes({ 'Party/Fireball.md': 'Private spell. [[Burning]]', 'Party/Burning.md': 'Burns. [[Smoke]]', 'Party/Smoke.md': 'Cloud. [[Burning]]' });
  setNoteLinkGate(vaultNoteLinks(vault.app, { now: () => ['Party'], onChange: () => () => undefined }));
  setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
  const campaigns = playedCampaigns([player], { owners: { [BRANNOCH]: ANA }, playerTokens: {} });
  const shelf = new BookShelf();
  shelf.keep(ANA_OWN, { ...EMPTY_BOOK, notes: [note], pins: [pin], taken: [['abcd1234', 1, 'taken']] });
  const sharedNote = { ...note, id: 'e'.repeat(24), body: 'Shared legacy' };
  const sharedPin = { ...pin, id: 'f'.repeat(24), title: 'Bridge' };
  shelf.keep('second', { ...EMPTY_BOOK, notes: [sharedNote], pins: [sharedPin] });
  shelf.keep(HERO, { ...EMPTY_BOOK, items: [item], purse: [{ name: 'Gold', amount: 10 }], notes: [{ ...note, id: 'd'.repeat(24), body: 'Legacy' }, sharedNote], pins: [sharedPin] });
  shelf.keep(PARTY_BOOK, { ...EMPTY_BOOK, items: [{ ...item, name: 'Lamp', description: '[[Burning]]' }] });
  table = await openTable(shelf, [player], {}, [player], { brannoch: { assetId: HERO } }, undefined, campaigns);
  await advance(35_000);
  const saved = parseSavedBook(saves[0]?.book);
  if (!saved) throw new Error('Missing first save');
  expect(JSON.stringify(saved)).toContain('Private spell');
  expect(JSON.stringify(saved)).toContain('Legacy');
  expect(saves[0]?.characterTag).toBe(createHash('sha256').update(SAVED.code + ':' + HERO).digest('hex'));
  expect(JSON.stringify(saves)).not.toContain(HERO);
  campaigns.seats.setTokenOwners([BRANNOCH], null);
  await advance(70_000);
  const after = parseSavedBook(saves.at(-1)?.book);
  expect(after?.messages[0]).toMatchObject({ book: { character: null, notes: [sharedNote, note], pins: [sharedPin, pin] } });
  expect(JSON.stringify(after)).toContain('Cloud.');
  expect(saves.at(-1)?.characterTag).toBeUndefined();
  expect(withoutCharacter(saved)).toEqual(after);
  expect(parseSavedBook({ ...after, goneWho: 'brakka' })).toMatchObject({ goneWho: 'brakka' });
  expect(parseSavedBook({ ...after, goneWho: '' })).not.toHaveProperty('goneWho');
});
