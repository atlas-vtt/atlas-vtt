// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../mocks/obsidian';
import { parseGmMessage, type BookRestCall, type BookStatblock } from '../../../../src/app/online/protocol/index.ts';
import { ARM_MS } from '../../../../src/app/online/gm/armedCards.ts';
import { BookShelf } from '../../../../src/app/online/gm/book/BookShelf.ts';
import { setRestGate, type RestGate } from '../../../../src/app/online/gm/book/restGate.ts';
import { setStatblockGate } from '../../../../src/app/online/gm/book/statblockGate.ts';
import { restCards, sameRestCards } from '../../../../src/app/online/gm/dock/knockStack.ts';
import type { PartyRestActions } from '../../../../src/app/online/gm/dock/partyRestModel.ts';
import { renderPartyRest } from '../../../../src/app/online/gm/dock/partyRestRow.ts';
import { checkRest, type RestOffer, type RestRequest } from '../../../../src/app/recovery/restOffer';
import { workspace } from './fakeTable.ts';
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

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    workspace.leaves = [];
    workspace.presented = null;
    const notes = new StatblockNotes().install();
    notes.put('Brannoch.md', TEMPLATE, note('Brannoch'));
    notes.put('Mira.md', TEMPLATE, note('Mira'));
    taken = [];
    setRestGate({
      offers: (_path, character) => OFFERS[character] ?? null,
      check: (_path, character, request) => (checkRest(OFFERS[character] ?? [], request) === null ? null : { button: 'Short rest', picks: [], rules: [] }),
      take: (_path, character, request) => {
        taken.push({ character, request });
        return Promise.resolve('done');
      },
      onRested: () => () => undefined,
    } satisfies RestGate);
    table = await openTable(new BookShelf(), [{ id: ANA, name: 'Ana' }, { id: BEN, name: 'Ben' }], { 'pc-brannoch': ANA, 'pc-mira': BEN }, undefined, {
      brannoch: { assetId: 'pc-brannoch', statblockPath: 'Brannoch.md' }, mira: { assetId: 'pc-mira', statblockPath: 'Mira.md' },
    });
    table.ownership.give(['a'], { a: { assetId: 'pc-brannoch' } }, ANA);
    table.ownership.give(['b'], { b: { assetId: 'pc-mira' } }, BEN);
    await advance(3_000);
  });

  afterEach(() => {
    table.online.stop();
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

  it('rests a character once, who had asked for the same rest before the GM called it', async () => {
    const { rests } = table.online.table!;
    answer();
    await advance(ARM_MS + 100);
    await party().start('Short rest', ['pc-brannoch']);
    rests.approve(rests.cards()[0]!.key);
    await advance(0);
    expect(party().view()).toBeNull();
    await party().finish();
    expect(taken).toHaveLength(1);
  });

  it('rests those who have not answered as they are, and leaves out whom the GM did not tick', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    await party().finish();
    expect(taken).toEqual([{ character: 'pc-brannoch', request: { button: 'short', spends: [0] } }]);
    expect(party().view()).toBeNull();
  });

  it('is told again to a page that comes back', async () => {
    await party().start('Short rest', ['pc-brannoch']);
    table.from(ANA, { t: 'book-parts' });
    expect(calls(ANA)).toHaveLength(2);
  });

  it('approves requests for the same rest together, once each takes an answer', async () => {
    const { rests } = table.online.table!;
    table.from(BEN, { t: 'book-rest', request: 'b'.repeat(24), character: sheetId(BEN), button: 'kurz', spends: [] });
    answer();
    await advance(ARM_MS + 100);
    const [together, ...others] = sameRestCards(rests.cards(), rests);
    expect(others).toEqual([]);
    expect(together).toMatchObject({ name: '2 × Short rest', about: 'Mira, Brannoch', armed: true });
    expect(restCards(rests.cards(), rests)).toHaveLength(2);
    together?.actions[0]?.run();
    await advance(0);
    expect(taken.map(({ character }) => character).sort()).toEqual(['pc-brannoch', 'pc-mira']);
    expect(rests.cards()).toEqual([]);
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
    press('Short rest');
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
