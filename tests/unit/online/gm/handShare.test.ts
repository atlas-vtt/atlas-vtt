// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { ARM_MS, ArmedCards } from '../../../../src/app/online/gm/armedCards.ts';
import { HandShare } from '../../../../src/app/online/gm/HandShare.ts';
import { handCards, renderCards } from '../../../../src/app/online/gm/dock/knockStack.ts';
import { parseGmMessage, parsePlayerMessage, type GmMessage } from '../../../../src/app/online/protocol/index.ts';

const MARA = 'a'.repeat(20);
const DURN = 'b'.repeat(20);

/** The table's hands on a clock the test moves, and what a player's page reads of them. */
class Rig {
  private time = 0;
  private ids = 0;
  /** How often the GM's cards were drawn anew. */
  draws = 0;
  private readonly due = new Map<number, { at: number; run: () => void }>();
  readonly sent: { body: GmMessage; to: string | undefined }[] = [];
  readonly hands: HandShare;

  constructor() {
    const timers = { now: () => this.time, setTimer: (run: () => void, ms: number) => (this.due.set((this.ids += 1), { at: this.time + ms, run }), this.ids), clearTimer: (id: number) => void this.due.delete(id) };
    this.hands = new HandShare({ timers, cards: new ArmedCards(timers), send: (body, to) => void this.sent.push({ body, to }), nameOf: (player) => ({ [MARA]: 'Mara', [DURN]: 'Durn' })[player] ?? null, isHere: () => true, changed: () => void (this.draws += 1) });
  }

  advance(ms: number): void {
    this.time += ms;
    for (const [id, timer] of [...this.due]) if (timer.at <= this.time && this.due.delete(id)) timer.run();
  }

  /** The names whose hands every page shows as up. */
  up(): string[] {
    const last = this.sent.map(({ body }) => parseGmMessage(JSON.parse(JSON.stringify(body)))).filter((body) => body?.t === 'hands').at(-1);
    return last?.t === 'hands' ? last.hands.map((hand) => hand.name) : [];
  }
}

let rig: Rig;
beforeEach(() => (rig = new Rig()));
const say = (player: string, up: unknown): boolean => rig.hands.receive(player, JSON.parse(JSON.stringify({ t: 'hand', up })));

describe('a raised hand', () => {
  it('is told to everyone in the order hands went up, and goes when its player lowers it or leaves', () => {
    say(DURN, true);
    say(MARA, true);
    rig.advance(1000);
    expect(rig.up()).toEqual(['Durn', 'Mara']);
    say(DURN, false);
    rig.advance(1000);
    expect(rig.up()).toEqual(['Mara']);
    rig.hands.playerLeft(MARA);
    rig.advance(1000);
    expect(rig.up()).toEqual([]);
  });

  it('stands as a card for the GM, whose one answer takes it down once the card was there long enough to be meant', () => {
    say(MARA, true);
    const draw = (): HTMLElement => {
      const host = document.body.createDiv();
      renderCards(host, handCards(rig.hands.list(), rig.hands));
      return host;
    };
    expect(draw().textContent).toBe('Mara raised a handDone');
    draw().querySelector('button')?.click();
    expect(rig.hands.list()).toHaveLength(1);
    rig.advance(ARM_MS);
    draw().querySelector('button')?.click();
    expect(rig.hands.list()).toHaveLength(0);
    rig.advance(1000);
    expect(rig.up()).toEqual([]);
  });

  it('raised over and over costs the table two messages a second at most, and ends as the player left it', () => {
    for (let press = 0; press < 101; press += 1) {
      say(MARA, press % 2 === 0);
      rig.advance(20);
    }
    rig.advance(1000);
    expect(rig.sent.length).toBeLessThanOrEqual(6);
    expect(rig.up()).toEqual(['Mara']);
  });

  it('raised over and over draws the GM\'s cards no oftener either, and one the GM answered meanwhile stays down', () => {
    for (let press = 0; press < 1000; press += 1) say(MARA, press % 2 === 0);
    rig.advance(1000);
    expect(rig.draws).toBeLessThanOrEqual(4);
    expect(rig.up()).toEqual([]);

    say(MARA, true);
    rig.advance(1000);
    rig.advance(ARM_MS);
    expect(rig.hands.list()).toMatchObject([{ armed: true }]);
    for (const up of [true, false, true]) say(MARA, up);
    rig.hands.answered(MARA);
    rig.advance(1000);
    expect(rig.hands.list()).toEqual([]);
  });

  it('is taken from nobody the table does not know, and nothing but a plain yes or no is read', () => {
    expect(say('c'.repeat(20), true)).toBe(true);
    say(MARA, 'yes');
    expect(rig.hands.list()).toEqual([]);
    expect(parsePlayerMessage({ t: 'hand', up: 1 })).toBeNull();
    expect(parsePlayerMessage({ t: 'hand', up: true, name: 'The GM' })).toEqual({ t: 'hand', up: true });
    expect(rig.hands.receive(MARA, { t: 'chat' })).toBe(false);
  });

  it('is told to who comes late, and that none is up too', () => {
    rig.hands.resend('late');
    expect(rig.sent.at(-1)).toEqual({ body: { t: 'hands', hands: [] }, to: 'late' });
    say(DURN, true);
    rig.hands.resend('late');
    expect(rig.sent.at(-1)).toEqual({ body: { t: 'hands', hands: [{ id: DURN, name: 'Durn' }] }, to: 'late' });
  });
});
