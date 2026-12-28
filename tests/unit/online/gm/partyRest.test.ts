// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../mocks/obsidian';
import { parseGmMessage, type BookRestCall, type BookStatblock } from '../../../../src/app/online/protocol/index.ts';
import { ARM_MS } from '../../../../src/app/online/gm/armedCards.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import type { RestSummary } from '../../../../src/app/recovery/restEvents';
import { setRestGate, type RestGate, type TakenRest } from '../../../../src/app/online/gm/book/restGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { restCards, sameRestCards } from '../../../../src/app/online/gm/dock/knockStack.ts';
import type { PartyRestActions } from '../../../../src/app/online/gm/dock/partyRestModel.ts';
import { renderPartyRest } from '../../../../src/app/online/gm/dock/partyRestRow.ts';
import * as notice from '../../../../src/app/ui/notice';
import { checkRest, type RestOffer, type RestRequest } from '../../../../src/app/recovery/restOffer';
import { workspace, stopNow } from './fakeTable.ts';
import { ANA, BEN, cave, openTable, type OpenTable } from './bookTableHarness.ts';
import { advanceSettled as advance } from './settled.ts';
import { StatblockNotes, templateOf } from './statblockNotes.ts';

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

/** A rest the GM calls once for the party, and requests for the same rest answered together. */

const TEMPLATE = templateOf([{ key: 'name', label: 'Name', type: 'text' }, { key: 'speed', label: 'Speed', type: 'text' }], [{ id: 'speed001', type: 'stat', field: 'speed', look: 'run-in' }]);
const note = (name: string): string => `---\nstatblock: true\natlas-template: ${TEMPLATE.id}\nname: ${name}\nspeed: 30 ft.\n---\n`;
/** Brannoch may spend hit dice on a short rest; Mira's template names the rest in capitals and asks nothing. */
const OFFERS: Record<string, RestOffer[]> = {
  'pc-brannoch': [{ id: 'short', name: 'Short rest', spends: [{ rule: 0, label: 'Hit Dice', each: '1d8', max: 3 }], choices: [] }, { id: 'long', name: 'Long rest', spends: [], choices: [] }],
  'pc-mira': [{ id: 'kurz', name: 'SHORT REST', spends: [], choices: [] }],
};

describe('a rest for the party', () => {
  let table: OpenTable;
  let taken: { character: string; request: RestRequest }[];
  /** How the next rests end, and what holds them up. */
  let outcome: TakenRest;
  let hold: Promise<void> | null;
  let running: number;
  let most: number;
  let byHand: (path: string, button: string) => void;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    workspace.leaves = [];
    workspace.presented = null;
    const notes = new StatblockNotes().install();
    notes.put('Brannoch.md', TEMPLATE, note('Brannoch'));
    notes.put('Mira.md', TEMPLATE, note('Mira'));
    taken = [];
    [outcome, hold, running, most] = ['done', null, 0, 0];
    setRestGate({
      offers: (_path, character) => OFFERS[character] ?? null,
      check: (_path, character, request) => {
        const fit = checkRest(OFFERS[character] ?? [], request);
        return fit === null ? null : { button: fit.button.name, picks: [], rules: [] };
      },
      take: async (_path, character, request) => {
        most = Math.max(most, running += 1);
        await hold;
        running -= 1;
        if (outcome === 'done') taken.push({ character, request });
        return outcome;
      },
      onRested: (listener) => {
        byHand = (notePath, id) => listener({ characterId: 'x', characterName: '', notePath, button: { id, name: '' }, picks: [], changes: [], skipped: [], text: '' } satisfies RestSummary);
        return () => undefined;
      },
    } satisfies RestGate);
    table = await openTable(new BookShelf(), [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }], { 'pc-brannoch': ANA, 'pc-mira': BEN }, undefined, {
      brannoch: { assetId: 'pc-brannoch', statblockPath: 'Brannoch.md' }, mira: { assetId: 'pc-mira', statblockPath: 'Mira.md' },
    });
    table.ownership.give(['a'], { a: { assetId: 'pc-brannoch' } }, ANA);
    table.ownership.give(['b'], { b: { assetId: 'pc-mira' } }, BEN);
    await advance(3_000);
  });

  afterEach(() => {
    stopNow(table.online);
    setStatblockGate(null);
    setRestGate(null);
    vi.useRealTimers();
  });

  const party = (): NonNullable<OpenTable['online']['table']>['rests']['party'] => table.online.table!.rests.party;
  const calls = (player: string): BookRestCall[] => table.pages.of(player).since(new Map()).flatMap((body) => (body.t === 'book-rest-call' ? [body] : []));
  const sheetId = (player: string): string => {
    const last = table.pages.of(player).since(new Map()).filter(({ t }) => t === 'book-statblock').at(-1);
    const read = last === undefined ? null : parseGmMessage(last);
    return ((read?.t === 'book-statblock' ? read.statblock : null) as BookStatblock).characterId!;
  };
  const answer = (more: Record<string, unknown> = {}): void => table.from(ANA, { t: 'book-rest', request: 'a'.repeat(24), character: sheetId(ANA), button: 'short', spends: [2], ...more });

  it('is offered by its name whatever the templates call it, to those whose sheet has it', () => {
    expect(party().options()).toEqual([
      { name: 'Short rest', characters: [{ key: 'pc-brannoch', name: 'Brannoch' }, { key: 'pc-mira', name: 'Mira' }] },
      { name: 'Long rest', characters: [{ key: 'pc-brannoch', name: 'Brannoch' }] },
    ]);
  });

  it('is taken at once where it asks nothing, and asks the others\' players, whose answer needs no second word of the GM', async () => {
    await party().start('Short rest', ['pc-brannoch', 'pc-mira']);
    expect(taken).toEqual([{ character: 'pc-mira', request: { button: 'kurz', spends: [] } }]);
    expect(party().view()).toEqual({ name: 'Short rest', waiting: ['Brannoch'] });
    const [call] = calls(ANA);
    expect(call).toMatchObject({ button: 'short' });
    expect(calls(BEN)).toEqual([]);
    answer();
    await advance(0);
    expect(taken[1]).toEqual({ character: 'pc-brannoch', request: { button: 'short', spends: [2] } });
    expect(table.online.table!.rests.cards()).toEqual([]);
    expect(table.pages.of(ANA).since(new Map()).filter(({ t }) => t === 'book-rest-answer')).toMatchObject([{ outcome: 'done' }]);
    expect(party().view()).toBeNull();
    expect(calls(ANA).at(-1)).toEqual({ t: 'book-rest-call', call: null });
  });

  it('takes no request once the call is over, or for another rest: it waits for the GM as ever', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    answer({ button: 'long', spends: [] });
    party().end();
    answer();
    await advance(0);
    expect(taken).toEqual([]);
    expect(table.online.table!.rests.cards()).toHaveLength(1);
  });

  const said = (player: string): string[] => table.pages.of(player).since(new Map()).flatMap((body) => (body.t === 'book-rest-answer' ? [String(body.outcome)] : body.t === 'book-statblock' ? ['sheet'] : []));
  const askShort = (request = 'b'): void => table.from(BEN, { t: 'book-rest', request: request.repeat(24), character: sheetId(BEN), button: 'kurz', spends: [] });

  it('rests who had asked for it before the GM called it as they asked, once, with their sheet before the answer', async () => {
    const { rests } = table.online.table!;
    answer();
    askShort();
    await advance(ARM_MS + 100);
    const before = said(ANA).length;
    const cards = rests.cards().map(({ key }) => key);
    await party().start('Short rest', ['pc-brannoch', 'pc-mira']);
    expect(taken).toEqual([{ character: 'pc-brannoch', request: { button: 'short', spends: [2] } }, { character: 'pc-mira', request: { button: 'kurz', spends: [] } }]);
    expect(said(ANA).slice(before)).toEqual(['sheet', 'done']);
    expect(calls(ANA).filter(({ call }) => call !== null)).toEqual([]);
    expect(party().view()).toBeNull();
    expect(rests.cards()).toEqual([]);
    for (const key of cards) rests.approve(key);
    await party().finish();
    expect(taken).toHaveLength(2);
  });

  it('gives a rest once where the GM approves it, calls it and lets it finish in one moment', async () => {
    const { rests } = table.online.table!;
    let release = (): void => undefined;
    hold = new Promise((resolve) => { release = resolve; });
    answer();
    await advance(ARM_MS + 100);
    rests.approve(rests.cards()[0]!.key);
    const started = party().start('Short rest', ['pc-brannoch']);
    expect(party().view()).toBeNull();
    release();
    await started;
    await advance(0);
    expect(taken).toHaveLength(1);
  });

  it('counts the rest the GM takes of a character by hand: no card and no call gives it again', async () => {
    const { rests } = table.online.table!;
    askShort();
    await party().start('Short rest', ['pc-brannoch']);
    byHand('Mira.md', 'kurz');
    byHand('Brannoch.md', 'short');
    expect(rests.cards()).toEqual([]);
    expect(said(BEN).at(-1)).toBe('done');
    expect(party().view()).toBeNull();
    expect(taken).toEqual([]);
  });

  it('waits on for a player whose answer no longer fits, and tells their page again', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    outcome = 'refused';
    answer();
    await advance(0);
    expect(said(ANA).at(-1)).toBe('refused');
    expect(party().view()?.waiting).toEqual(['Brannoch']);
    expect(calls(ANA)).toHaveLength(2);
    outcome = 'done';
    answer({ request: 'c'.repeat(24), spends: [1] });
    await advance(0);
    expect(taken).toEqual([{ character: 'pc-brannoch', request: { button: 'short', spends: [1] } }]);
    expect(party().view()).toBeNull();
  });

  it('takes an answer sent twice once, and answers both', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    answer();
    answer({ request: 'c'.repeat(24) });
    await advance(0);
    expect(taken).toHaveLength(1);
    expect(said(ANA).filter((word) => word !== 'sheet')).toEqual(['done', 'done']);
    expect(table.online.table!.rests.cards()).toEqual([]);
  });

  it('is answered though a request for another rest waits, which goes with it', async () => {
    const { rests } = table.online.table!;
    answer({ button: 'long', spends: [] });
    expect(rests.cards()).toHaveLength(1);
    await party().start('Short rest', ['pc-brannoch']);
    expect(rests.cards()).toHaveLength(1);
    answer({ request: 'c'.repeat(24) });
    await advance(0);
    expect(taken.map(({ request }) => request.button)).toEqual(['short']);
    expect(rests.cards()).toEqual([]);
  });

  it('sends the sheet a rest left to whoever plays the character by then', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    table.ownership.give(['b'], { b: { assetId: 'pc-mira' } }, ANA);
    table.ownership.give(['a'], { a: { assetId: 'pc-brannoch' } }, BEN);
    await advance(3_000);
    const [ana, ben] = [said(ANA).length, said(BEN).length];
    await party().finish();
    expect(taken).toEqual([{ character: 'pc-brannoch', request: { button: 'short', spends: [0] } }]);
    expect(said(BEN).slice(ben)).toEqual(['sheet']);
    expect(said(ANA).slice(ana)).toEqual([]);
  });

  it('rests those who have not answered as they are, and leaves out whom the GM did not tick', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    await party().finish();
    expect(taken).toEqual([{ character: 'pc-brannoch', request: { button: 'short', spends: [0] } }]);
    expect(party().view()).toBeNull();
  });

  it('is told again to a page that comes back, whether the one before left or not, or the GM came back', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    const back: (() => void)[] = [
      () => { table.relay.outbox.leave(ANA); table.relay.outbox.join({ id: ANA, name: 'Ana' }); },
      () => table.relay.outbox.join({ id: ANA, name: 'Ana' }),
      () => table.relay.outbox.welcome([{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }]),
    ];
    for (const [at, comes] of back.entries()) {
      comes();
      table.from(ANA, { t: 'book-parts' });
      await advance(1_000);
      expect(calls(ANA)).toHaveLength(at + 2);
    }
  });

  it('is told once however often a page says that it reads its book, and again once its player has the character back', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    for (let i = 0; i < 100; i += 1) table.from(ANA, { t: 'book-parts' });
    expect(calls(ANA)).toHaveLength(1);
    for (const player of [BEN, ANA]) {
      table.ownership.give(['a'], { a: { assetId: 'pc-brannoch' } }, player);
      await advance(3_000);
      for (const each of [ANA, BEN]) table.from(each, { t: 'book-parts' });
    }
    expect([calls(ANA).length, calls(BEN).length]).toEqual([2, 1]);
    // Another call is another word.
    await party().start('Short rest', ['pc-brannoch']);
    expect(calls(ANA).at(-1)?.call).not.toBeNull();
    const before = calls(ANA).length;
    table.from(ANA, { t: 'book-parts' });
    expect(calls(ANA)).toHaveLength(before);
  });

  it('approves requests for the same rest together, once each takes an answer', async () => {
    const { rests } = table.online.table!;
    table.from(BEN, { t: 'book-rest', request: 'b'.repeat(24), character: sheetId(BEN), button: 'kurz', spends: [] });
    answer();
    await advance(ARM_MS + 100);
    const [together, ...others] = sameRestCards(rests.cards(), rests);
    expect(others).toEqual([]);
    expect(together).toMatchObject({ name: '2 × SHORT REST', about: 'Mira, Brannoch', armed: true });
    expect(restCards(rests.cards(), rests)).toHaveLength(2);
    together?.actions[0]?.run();
    await advance(0);
    expect(taken.map(({ character }) => character).sort()).toEqual(['pc-brannoch', 'pc-mira']);
    // One after the other: each reads the notes as the one before it left them
    expect(most).toBe(1);
    expect(rests.cards()).toEqual([]);
  });

  describe('while another rest is being taken', () => {
    let release: () => void;
    let fail: (reason: Error) => void;
    beforeEach(() => {
      hold = new Promise((resolve, reject) => { [release, fail] = [resolve, reject]; });
    });

    /** Brannoch's request is being taken, and Mira's, approved with it, waits for its turn. */
    const approveBoth = async (): Promise<NonNullable<OpenTable['online']['table']>['rests']> => {
      const { rests } = table.online.table!;
      answer();
      askShort();
      await advance(ARM_MS + 100);
      rests.approveAll('Short rest');
      await advance(0);
      expect(most).toBe(1);
      return rests;
    };
    const rested = (): string[] => taken.map(({ character }) => character);

    it('takes none that waits once the table is over, and finishes the one it writes', async () => {
      await approveBoth();
      stopNow(table.online);
      release();
      await advance(3_000);
      expect(rested()).toEqual(['pc-brannoch']);
    });

    it('ends the party\'s rest with the table, without a word on those it did not reach', async () => {
      const long = party().start('Long rest', ['pc-brannoch']);
      const short = party().start('Short rest', ['pc-brannoch', 'pc-mira']);
      await advance(0);
      const { rests } = table.online.table!;
      expect(rests.party.view()?.waiting).toEqual(['Brannoch']);
      const told = vi.spyOn(notice, 'showNotice');
      stopNow(table.online);
      expect(rests.party.view()).toBeNull();
      release();
      await Promise.all([long, short]);
      expect(rested()).toEqual(['pc-brannoch']);
      expect(told).not.toHaveBeenCalled();
      told.mockRestore();
    });

    it('takes no request of a player who lost the character meanwhile, and tells them', async () => {
      await approveBoth();
      table.ownership.give(['b'], { b: { assetId: 'pc-mira' } }, null);
      await advance(1_000);
      release();
      await advance(0);
      expect(rested()).toEqual(['pc-brannoch']);
      expect(said(BEN).at(-1)).toBe('refused');
      expect(table.online.table!.rests.cards()).toEqual([]);
    });

    it('takes the one the GM calls for a character though its player lost it meanwhile', async () => {
      table.online.table!.rests.receive(BEN, { t: 'book-rest', request: 'b'.repeat(24), character: sheetId(BEN), button: 'kurz', spends: [] });
      const long = party().start('Long rest', ['pc-brannoch']);
      const short = party().start('Short rest', ['pc-mira']);
      table.ownership.give(['b'], { b: { assetId: 'pc-mira' } }, null);
      await advance(1_000);
      release();
      await Promise.all([long, short]);
      expect(rested()).toEqual(['pc-brannoch', 'pc-mira']);
    });

    it('takes none a second time where the GM gave it by hand meanwhile', async () => {
      const rests = await approveBoth();
      const before = said(BEN).length;
      byHand('Mira.md', 'kurz');
      expect(rests.cards().map(({ character }) => character)).toEqual(['Brannoch']);
      release();
      await advance(0);
      expect(rested()).toEqual(['pc-brannoch']);
      expect(said(BEN).slice(before)).toEqual(['sheet', 'done']);
    });

    it('takes no answer to a call the GM let go meanwhile, nor whoever of the called had no turn yet', async () => {
      askShort();
      await advance(ARM_MS + 100);
      const { rests } = table.online.table!;
      rests.approveAll('Short rest');
      await party().start('Short rest', ['pc-brannoch']);
      answer();
      party().end();
      release();
      await advance(0);
      expect(rested()).toEqual(['pc-mira']);
      expect(said(ANA).at(-1)).toBe('declined');
    });

    it.each([['calls the same rest again', false], ['lets it go and calls it anew', true]])('takes the answer to the newest call alone where the GM %s before its turn', async (_what, ends) => {
      const { rests } = table.online.table!;
      askShort();
      await advance(ARM_MS + 100);
      rests.approveAll('Short rest');
      await party().start('Short rest', ['pc-brannoch']);
      answer();
      if (ends) party().end();
      await party().start('Short rest', ['pc-brannoch']);
      expect(calls(ANA).at(-1)).toMatchObject({ button: 'short' });
      answer({ request: 'c'.repeat(24), spends: [0] });
      release();
      await advance(0);
      expect(taken).toEqual([{ character: 'pc-mira', request: { button: 'kurz', spends: [] } }, { character: 'pc-brannoch', request: { button: 'short', spends: [0] } }]);
      expect(said(ANA).at(-1)).toBe('done');
      expect(party().view()).toBeNull();
    });

    it('takes no answer to a call let go where nobody answered the next', async () => {
      askShort();
      await advance(ARM_MS + 100);
      table.online.table!.rests.approveAll('Short rest');
      await party().start('Short rest', ['pc-brannoch']);
      answer();
      party().end();
      await party().start('Short rest', ['pc-brannoch']);
      release();
      await advance(0);
      expect(rested()).toEqual(['pc-mira']);
      expect(party().view()).toEqual({ name: 'Short rest', waiting: ['Brannoch'] });
    });

    it.each([['once', false, ['pc-brannoch', 'pc-mira']], ['not at all where the GM gave it by hand', true, ['pc-brannoch']]] as const)('rests a character whom the GM gave to another player, called and gave back meanwhile, %s', async (_how, isGiven, expected) => {
      await approveBoth();
      const give = (player: string): void => table.ownership.give(['b'], { b: { assetId: 'pc-mira' } }, player);
      table.ownership.give(['a'], { a: { assetId: 'pc-brannoch' } }, null);
      give(ANA);
      await advance(1_000);
      const called = party().start('Short rest', ['pc-mira']);
      if (isGiven) byHand('Mira.md', 'kurz');
      give(BEN);
      await advance(1_000);
      release();
      await called;
      await advance(0);
      expect(rested()).toEqual([...expected]);
    });

    it('goes on with those that wait where one fails', async () => {
      await approveBoth();
      const failing = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      hold = null;
      fail(new Error('the note is gone'));
      await advance(0);
      expect(rested()).toEqual(['pc-mira']);
      expect(said(ANA).at(-1)).toBe('refused');
      expect(said(BEN).at(-1)).toBe('done');
      expect(failing).toHaveBeenCalledOnce();
      failing.mockRestore();
    });
  });
});

describe('the panel\'s row for it', () => {
  const OPTIONS = [{ name: 'Short rest', characters: [{ key: 'a', name: 'Mira' }, { key: 'b', name: 'Brannoch' }] }, { name: 'Long rest', characters: [{ key: 'a', name: 'Mira' }] }];

  function row(call: { name: string; waiting: string[] } | null = null, options = OPTIONS): { layer: HTMLElement; asked: unknown[]; press: (text: string) => void } {
    const layer = document.body.createDiv();
    const asked: unknown[] = [];
    const actions: PartyRestActions = { startRest: (...of) => void asked.push(of), finishRest: () => void asked.push('finish'), endRest: () => void asked.push('end') };
    const draw = (): void => {
      layer.empty();
      renderPartyRest(layer, { options, call }, actions, draw);
    };
    draw();
    return { layer, asked, press: (text) => [...layer.querySelectorAll('button')].filter((button) => button.textContent === text).at(-1)?.click() };
  }

  it('starts the chosen rest for those ticked', () => {
    const { layer, asked, press } = row();
    press('Party rest');
    const boxes = layer.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect([...boxes].map((box) => box.checked)).toEqual([true, true]);
    boxes[1]?.click();
    // What it is stands over it, and the button says what it does
    expect(layer.querySelector('.atlas-online-group-label')?.textContent).toBe('Party rest');
    press('Start rest');
    expect(asked).toEqual([['Short rest', ['a']]]);
    expect(layer.querySelector('input')).toBeNull();
  });

  it('says whom it waits for, and is not there where no sheet offers a rest', () => {
    const { layer, asked, press } = row({ name: 'Short rest', waiting: ['Mira', 'Brannoch'] });
    expect(layer.textContent).toContain('Short rest: waiting for Mira, Brannoch');
    press('Rest them now');
    expect(asked).toEqual(['finish']);
    expect(row(null, []).layer.childElementCount).toBe(0);
  });
});
