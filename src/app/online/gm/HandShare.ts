import { Pacer } from '../marks/index.ts';
import { isRecord, parsePlayerHand, type GmMessage, type TablePerson } from '../protocol/index.ts';
import type { ArmedCards } from './armedCards.ts';
import type { Timers } from './companionTimers.ts';

/** A player's hand goes up or down, and players hear of hands, at most this often: one who raises and lowers theirs over and over costs the GM and the table no more. */
const HANDS_SEND_MS = 500;

/** A raised hand as the GM is shown it: a card over the online control. */
export interface HandCard {
  readonly key: string;
  readonly player: string;
  readonly name: string;
  /** The card has stood in its place long enough to be meant (`ArmedCards`). */
  readonly armed: boolean;
}

/** What the GM does with a raised hand. */
export interface HandActions {
  /** The player had their say: their hand goes down. */
  answered(player: string): void;
}

export interface HandSharePorts {
  readonly timers: Timers;
  readonly cards: ArmedCards;
  send(body: GmMessage, to?: string): void;
  nameOf(player: string): string | null;
  /** Whether the player is connected, as the relay last told. */
  isHere(player: string): boolean;
  /** The cards changed. */
  changed(): void;
}

export const handKey = (player: string): string => `hand:${player}`;

/**
 * The hands players raise, in the order they went up: a card for the GM, and told to everyone at the
 * table. A hand goes down when its player lowers it, the GM answers it or its player leaves. It is a
 * sign of the moment and kept nowhere.
 */
export class HandShare implements HandActions {
  private raised: readonly TablePerson[] = [];
  /** What each player last said of their own hand, and the pace it is taken at. */
  private readonly said = new Map<string, { up: boolean; readonly pacer: Pacer }>();
  private readonly pacer: Pacer;
  private readonly heard = (): void => {
    if (this.raised.length > 0) this.ports.changed();
  };
  private readonly stopListening: () => void;

  constructor(private readonly ports: HandSharePorts) {
    this.pacer = new Pacer(ports.timers, HANDS_SEND_MS, () => this.ports.send({ t: 'hands', hands: this.raised }));
    this.stopListening = ports.cards.listen(this.heard);
  }

  list(): readonly HandCard[] {
    return this.raised.map(({ id, name }) => ({ key: handKey(id), player: id, name, armed: this.ports.cards.isArmed(handKey(id)) }));
  }

  receive(from: string, body: unknown): boolean {
    if (!isRecord(body) || body.t !== 'hand') return false;
    const hand = parsePlayerHand(body);
    if (hand !== null && this.ports.nameOf(from) !== null) this.heed(from, hand.up);
    return true;
  }

  answered(player: string): void {
    if (!this.ports.cards.isArmed(handKey(player))) return;
    this.forget(player);
    this.lower(player);
  }

  /** Also when the GM removes them: the relay says who left only while the GM's own link stands. */
  playerLeft(player: string): void {
    this.forget(player);
    this.lower(player);
  }

  /**
   * To one who came, or everyone; none up is told too, since a page back from a lost link may still
   * show one. The relay says nothing of who left while the GM's own link was gone: their hands go
   * down before everyone is told again.
   */
  resend(to?: string): void {
    if (to === undefined) {
      for (const player of [...this.said.keys()]) if (!this.ports.isHere(player)) this.forget(player);
      if (this.takeDown((id) => !this.ports.isHere(id))) this.ports.changed();
      this.pacer.cancel();
    }
    this.ports.send({ t: 'hands', hands: this.raised }, to);
  }

  dispose(): void {
    this.pacer.cancel();
    for (const player of [...this.said.keys()]) this.forget(player);
    this.stopListening();
    this.raised = [];
  }

  /** The player says their hand is up or down: their last word holds, however many came before it. */
  private heed(player: string, up: boolean): void {
    const said = this.said.get(player) ?? { up, pacer: new Pacer(this.ports.timers, HANDS_SEND_MS, () => (this.said.get(player)?.up === true ? this.raise(player) : this.lower(player))) };
    said.up = up;
    this.said.set(player, said);
    said.pacer.request();
  }

  /** What the player last said counts no more. */
  private forget(player: string): void {
    this.said.get(player)?.pacer.cancel();
    this.said.delete(player);
  }

  private raise(player: string): void {
    const name = this.ports.nameOf(player);
    if (name === null || this.raised.some(({ id }) => id === player)) return;
    this.raised = [...this.raised, { id: player, name }];
    this.ports.cards.show(handKey(player), this.heard);
    this.changed();
  }

  private lower(player: string): void {
    if (this.takeDown((id) => id === player)) this.changed();
  }

  private takeDown(gone: (player: string) => boolean): boolean {
    const down = this.raised.filter(({ id }) => gone(id));
    this.raised = this.raised.filter(({ id }) => !gone(id));
    for (const { id } of down) this.ports.cards.remove(handKey(id), this.heard);
    return down.length > 0;
  }

  private changed(): void {
    this.ports.changed();
    this.pacer.request();
  }
}
