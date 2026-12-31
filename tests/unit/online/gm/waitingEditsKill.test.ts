import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requests } from '../../../mocks/obsidian';
import { REFUSAL_BOOK_MS } from '../../../../src/app/online/gm/book/BookShare.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import type { StoredBook } from '../../../../src/app/online/gm/book/bookStore.ts';
import { ownBookOf } from '../../../../src/app/online/gm/book/playerWritings.ts';
import { setQuestGate } from '../../../../src/app/online/gm/book/questGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { WAITING_AGAIN_MS } from '../../../../src/app/online/gm/book/waiting/WaitingEdits.ts';
import { SAVE_END_MS } from '../../../../src/app/online/gm/savedBooks/SavedBooks.ts';
import type { TokenEntity } from '../../../../src/app/types';
import { workspace } from './fakeTable.ts';
import { BEN, MIRA, openTable, writable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes } from './statblockNotes.ts';
import { filedBooks, WaitingRelay } from './waitingRelay.ts';
import { ALL_ONCE, BEN_SEQ, BEN_WRITES, counted, filedAtStart, HEROES, MIRA_PATH, NOTE, OUTCOMES, OWNERS, PLAYERS, TEMPLATE } from './waitingHarness.ts';

vi.mock('../../../../src/app/online/gm/gmMarks.ts', () => ({
  GmMarks: class {
    source(): null {
      return null;
    }
    showPlayers(): void {}
    showPlayerCursors(): void {}
    showPlayerStrokes(): void {}
    dispose(): void {}
  },
}));
vi.mock('../../../../src/app/online/gm/atlasLighting.ts', async (original) => ({ ...(await original<typeof import('../../../../src/app/online/gm/atlasLighting.ts')>()), accentColour: () => '#112233' }));

/** What a kill at one step leaves: the campaign's file as written down, Mira's note, her token's values, and what the relay keeps. */
interface Left {
  readonly step: string;
  readonly disk: Map<string, StoredBook>;
  readonly note: string;
  readonly resources: TokenEntity['resources'];
  readonly relay: WaitingRelay;
}

/** Ben's writes that go into another file than the books (a note, a token): killed between the two, the next Atlas finds it made, not remembered, and answers both. */
const APART = new Set(['value', 'word', 'ability', 'resource'].map((name) => BEN_SEQ[name]));

describe('Obsidian killed at any step while it makes what waited for a player who is away, then opened again', () => {
  let relay: WaitingRelay;
  let notes: StatblockNotes;
  let table: OpenTable | null = null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    vi.stubGlobal('window', globalThis);
    requests.answer = (request) => Promise.resolve(relay.answer(request) ?? { status: 204, json: null });
    workspace.leaves = [];
    workspace.presented = null;
    notes = new StatblockNotes().install();
    setQuestGate({ quests: () => Promise.resolve([]), asset: () => undefined, links: () => [], onChange: () => () => undefined });
  });

  afterEach(() => {
    table?.online.stop();
    table?.online.stop();
    requests.answer = null;
    setQuestGate(null);
    setStatblockGate(null);
    workspace.assets = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Opens a table, Ana there and Ben away, on what `left` holds, which it changes, and collects once its scene takes writes; `step` hears every step of it. */
  async function open(left: Omit<Left, 'step'>, step: (name: string) => void = () => undefined): Promise<{ opened: OpenTable; disk: Map<string, StoredBook> }> {
    table?.online.stop();
    table?.online.stop();
    await advance(SAVE_END_MS);
    const { disk } = left;
    notes.put(MIRA_PATH, TEMPLATE, left.note);
    relay = left.relay;
    relay.step = step;
    let release = (): void => undefined;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    requests.answer = async (request) => {
      if (request.url.endsWith('/collect')) await ready;
      return relay.answer(request) ?? { status: 204, json: null };
    };
    const opened = await openTable(new BookShelf(filedBooks(disk, step)), PLAYERS.slice(0, 1), OWNERS, PLAYERS, { ...HEROES, mira: { ...HEROES.mira, resources: left.resources } });
    table = opened;
    writable(opened.tab);
    release();
    await advance(REFUSAL_BOOK_MS + WAITING_AGAIN_MS * 4);
    return { opened, disk };
  }

  const resourcesOf = (opened: OpenTable | null): TokenEntity['resources'] => opened?.tab.store.getState().objects.tokens[MIRA]?.resources;

  it('makes every change once, and tells every one that was not made as it was, whichever step it was killed at', async () => {
    const start = new WaitingRelay();
    start.put(BEN, BEN_WRITES);
    const kills: Left[] = [];
    const disk = filedAtStart();
    const resources = { hp: { current: 4, max: 12 }, doom: { current: 27182, max: 99999 } };
    // Every step of a whole run, as a kill there would leave it
    const take = (step: string): void => void kills.push({ step, disk: new Map(disk), note: notes.text(MIRA_PATH), resources: structuredClone(resourcesOf(table)), relay: relay.copy() });
    const whole = await open({ disk, note: NOTE, resources, relay: start }, take);
    expect(counted(disk, notes.text(MIRA_PATH), resourcesOf(whole.opened)?.hp?.current)).toEqual(ALL_ONCE);
    const steps = kills.map(({ step }) => step);
    for (const step of ['collect', 'disk', 'settle-before', 'settle']) expect(steps).toContain(step);
    expect(steps.filter((step) => step === `wrote ${ownBookOf(BEN)}`).length).toBeGreaterThanOrEqual(BEN_WRITES.length);


    for (const left of kills) {
      const { opened, disk: after } = await open({ ...left, disk: new Map(left.disk), relay: left.relay.copy() });
      expect(counted(after, notes.text(MIRA_PATH), resourcesOf(opened)?.hp?.current), left.step).toEqual(ALL_ONCE);
      expect(relay.waits(), left.step).toBe(false);
      const settled = relay.settledOf(BEN);
      for (const { seq } of BEN_WRITES) {
        const told = settled[seq];
        expect(told === OUTCOMES[seq] || (OUTCOMES[seq] === 'taken' && told === 'both' && APART.has(seq)), `${left.step}: ${seq} ${told}`).toBe(true);
      }
    }
  });
});
