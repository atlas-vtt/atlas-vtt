import type { BookRestAnswer } from '../../protocol/index.ts';
import type { RestRequest } from '../../../recovery/restOffer';
import type { ArmedCards } from '../armedCards.ts';
import type { CheckedRest, TakenRest } from './restGate.ts';
import type { RestEnd } from './resting.ts';

/** A player's rest request as the GM is shown it: a card over the online control. */
export interface RestCard {
  /** The card's key among the cards over the control (one request per character). */
  readonly key: string;
  /** The name of the character who asks, as their sheet has it. */
  readonly character: string;
  readonly button: string;
  /** The actions picked in the rest's steps, each with whom it is taken for where that is another character. */
  readonly picks: readonly string[];
  /** What the rest will do, rule by rule. */
  readonly rules: readonly string[];
  /** The card has stood in its place for `ARM_MS`: until then it takes no answer, and looks it. */
  readonly armed: boolean;
  /** The GM approved and the rest is being taken. */
  readonly answered: boolean;
}

/** A request that came in, checked: who asks, for which character, what. */
export interface AskedRest {
  readonly player: string;
  /** The page's own id of the request, which the answer names. */
  readonly request: string;
  /** The character by the key of its book, and by its table id, which names its card. */
  readonly character: string;
  readonly characterId: string;
  readonly name: string;
  /** The character's statblock note. */
  readonly path: string;
  readonly ask: RestRequest;
}

export interface RestRequestPorts {
  check(path: string, character: string, request: RestRequest): CheckedRest | null;
  /** Takes the rest once its turn comes (`Resting`), if `asks` still holds then. */
  take(path: string, character: string, request: RestRequest, asks: () => boolean): Promise<RestEnd>;
  /** Whether the player plays the character still. */
  plays(player: string, character: string): boolean;
  /** Answers a request, to its player alone. */
  answer(player: string, answer: BookRestAnswer): void;
  /** Anything the cards show changed. */
  changed(): void;
}

interface Pending extends AskedRest {
  readonly card: RestCard;
}

/** Whether two cards read the same: who asks, for what, doing what. */
function sameCardText(a: RestCard, b: RestCard): boolean {
  const same = (x: readonly string[], y: readonly string[]): boolean => x.length === y.length && x.every((item, index) => item === y[index]);
  return a.character === b.character && a.button === b.button && same(a.picks, b.picks) && same(a.rules, b.rules);
}

/** A rest request's card among the cards over the control (`ArmedCards`). */
export const restKey = (characterId: string): string => `rest:${characterId}`;

/**
 * Players' rest requests while the GM decides: each a card over the online control, in the order
 * they came, at most one per character. A request is checked against what its character offers when
 * it comes (`check`), and its card takes no answer until it has stood for the cards' arming time.
 * A page asks again only once it let its request go (the table was cut off), so a new request of
 * the player whose request waits for the character takes its place on the same card, checked again
 * (the card arms anew where it says something else now), and the one it replaces gets no answer;
 * another player's is refused, as is any while the GM's approval is being taken.
 * Approve takes the rest (checked again, rolled, written and logged by Atlas) and tells the player
 * it was done, after their statblock went out again (`took`), or refused where it no longer fits; Decline
 * tells them no. A request whose player left goes without an answer, as do all when the table ends;
 * while the player is there and the table runs, every request is answered.
 */
export class RestRequests {
  private list: readonly Pending[] = [];
  private readonly heard = (): void => {
    if (this.refresh()) this.ports.changed();
  };
  private readonly stopListening: () => void;
  private disposed = false;

  constructor(private readonly ports: RestRequestPorts, private readonly cards: ArmedCards) {
    this.stopListening = cards.listen(this.heard);
  }

  /** The cards, in the order the requests came. */
  view(): readonly RestCard[] {
    return this.list.map((pending) => pending.card);
  }

  /**
   * A request came: it waits for the GM where it fits what the character offers and no other
   * player's request waits for the character. False where it is refused.
   */
  ask(asked: AskedRest): boolean {
    if (this.disposed) return false;
    const waiting = this.list.find((pending) => pending.character === asked.character);
    if (waiting !== undefined && (waiting.player !== asked.player || waiting.card.answered)) return false;
    const checked = this.ports.check(asked.path, asked.character, asked.ask);
    if (checked === null) {
      // The page let the waiting request go when it sent this one: it goes too, unanswered.
      if (waiting !== undefined) this.remove(waiting.card.key);
      return false;
    }
    if (waiting !== undefined) {
      this.replace(waiting, asked, checked);
      return true;
    }
    const key = restKey(asked.characterId);
    this.cards.show(key, this.heard);
    const card: RestCard = { key, character: asked.name, button: checked.button, picks: checked.picks, rules: checked.rules, armed: false, answered: false };
    this.list = [...this.list, { ...asked, card }];
    this.refresh();
    this.ports.changed();
    return true;
  }

  /** The GM approves a request: the rest is taken, and its player told how it went. Nothing while the card has not stood long enough to be meant. */
  approve(key: string): void {
    const pending = this.answerable(key);
    if (pending !== null) void this.take(pending);
  }

  /** The GM calls the rest `button` that a character's request waits for: it is taken as asked, whether its card takes an answer yet or not. Null where none waits. */
  grant(character: string, button: string): Promise<RestEnd> | null {
    const pending = this.list.find((other) => other.character === character && other.ask.button === button && !other.card.answered);
    return pending === undefined ? null : this.take(pending);
  }

  private async take(pending: Pending): Promise<RestEnd> {
    this.list = this.list.map((other) => (other === pending ? { ...other, card: { ...other.card, answered: true } } : other));
    this.ports.changed();
    const outcome = await this.ports.take(pending.path, pending.character, pending.ask, () => this.ports.plays(pending.player, pending.character));
    // This request alone: its player may have left meanwhile, and another request come for the character. A rest taken was answered by `took`.
    const left = this.list.find((other) => other.request === pending.request && other.player === pending.player);
    if (left !== undefined) this.answered(left, outcome === 'done' ? 'done' : 'refused');
    return outcome;
  }

  /** A character took the rest `button`, by one of these requests or another way: each that asks for it is answered as done, and no card is left to take it again. */
  took(character: string, button: string): void {
    for (const pending of this.list.filter((other) => other.character === character && other.ask.button === button)) this.answered(pending, 'done');
  }

  /** The page of a character let its waiting request go: it goes too, unanswered. */
  letGo(character: string): void {
    for (const pending of this.list.filter((other) => other.character === character && !other.card.answered)) this.remove(pending.card.key);
  }

  private answered(pending: Pending, outcome: TakenRest): void {
    this.remove(pending.card.key);
    this.ports.answer(pending.player, { t: 'book-rest-answer', request: pending.request, outcome });
  }

  /** The GM declines a request: its player is told, nothing changes. */
  decline(key: string): void {
    const pending = this.answerable(key);
    if (pending === null) return;
    this.remove(key);
    this.ports.answer(pending.player, { t: 'book-rest-answer', request: pending.request, outcome: 'declined' });
  }

  /** A player left the table: their requests go, unanswered. */
  playerLeft(player: string): void {
    for (const pending of this.list.filter((other) => other.player === player)) this.remove(pending.card.key);
  }

  /** The table is over: every request goes, unanswered, and its card with it. */
  dispose(): void {
    this.disposed = true;
    this.stopListening();
    for (const pending of this.list) this.cards.drop(pending.card.key, this.heard);
    this.list = [];
  }

  /** A waiting request's place is taken by a newer one of its player: same card, which arms anew where it says something else now. */
  private replace(waiting: Pending, asked: AskedRest, checked: CheckedRest): void {
    const card: RestCard = { ...waiting.card, character: asked.name, button: checked.button, picks: checked.picks, rules: checked.rules };
    this.list = this.list.map((other) => (other === waiting ? { ...asked, card } : other));
    if (!sameCardText(waiting.card, card)) this.cards.rearm(card.key, this.heard);
    this.refresh();
    this.ports.changed();
  }

  private answerable(key: string): Pending | null {
    const pending = this.list.find((other) => other.card.key === key);
    return pending === undefined || pending.card.answered || !pending.card.armed ? null : pending;
  }

  private remove(key: string): void {
    if (!this.list.some((pending) => pending.card.key === key)) return;
    this.list = this.list.filter((pending) => pending.card.key !== key);
    // The others close up: one of them may take the place of the card that was just pressed.
    this.cards.remove(key, this.heard);
    this.refresh();
    this.ports.changed();
  }

  /** Each card's `armed` as the clock says; whether any changed. */
  private refresh(): boolean {
    let flipped = false;
    this.list = this.list.map((pending) => {
      const armed = this.cards.isArmed(pending.card.key);
      if (pending.card.armed === armed) return pending;
      flipped = true;
      return { ...pending, card: { ...pending.card, armed } };
    });
    return flipped;
  }
}
