import type { BookRestCall } from '../../protocol/index.ts';
import type { RestOffer, RestRequest } from '../../../recovery/restOffer';
import type { PlayedCharacter } from './characters.ts';
import type { RestAlly, RestGate, TakenRest } from './restGate.ts';

/** A rest the GM may call, by its name, and the characters whose sheets offer it. */
export interface PartyRestOption {
  readonly name: string;
  readonly characters: readonly { readonly key: string; readonly name: string }[];
}

/** The rest called now, and the characters whose players still choose. */
export interface PartyRestView {
  readonly name: string;
  readonly waiting: readonly string[];
}

export interface PartyRestPorts {
  readonly rests: Pick<RestGate, 'offers' | 'take'>;
  randomId(): string;
  /** Every character played, with its player. */
  played(): readonly { readonly player: string; readonly character: PlayedCharacter }[];
  allies(character: string): readonly RestAlly[];
  isOnline(player: string): boolean;
  send(player: string, call: BookRestCall): void;
  /** A character rested: its player is sent their statblock again. */
  rested(player: string, character: string): void;
  /** Characters whose rest could not be taken as called, by name. */
  untaken(names: readonly string[], rest: string): void;
  changed(): void;
}

interface Called {
  readonly player: string;
  readonly key: string;
  readonly name: string;
  readonly path: string;
  readonly button: string;
}

/** Names as people compare them: two templates' "Long rest" are one rest. */
const sameRest = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Whether a rest asks its player anything: how much to spend of what they hold, or which actions to take. */
const asks = (offer: RestOffer): boolean => offer.choices.length > 0 || offer.spends.some((spend) => spend.max > 0);

/** The rest with nothing spent and nothing picked. */
const plain = (offer: Pick<RestOffer, 'id' | 'spends'>): RestRequest => ({ button: offer.id, spends: offer.spends.map(() => 0) });

/**
 * A rest the GM calls once for the party: each character rests by its own statblock's button of that
 * name. One that asks nothing is taken at once; where it asks its player something (hit dice to spend,
 * actions to pick) their page asks them, and their answer is taken without another question to the GM.
 * Those who have not answered the GM can rest as they are, spending nothing, or let go.
 */
export class PartyRest {
  private call: { readonly id: string; readonly name: string; waiting: readonly Called[] } | null = null;
  /** What each character offers, read once until something about it changes: the panel asks at every redraw. */
  private readonly read = new Map<string, readonly RestOffer[]>();

  constructor(private readonly ports: PartyRestPorts) {}

  /** The rests the GM may call now, the most widely offered first. */
  options(): PartyRestOption[] {
    const options: { name: string; characters: { key: string; name: string }[] }[] = [];
    for (const { character } of this.ports.played()) {
      for (const offer of this.offersOf(character)) {
        const option = options.find(({ name }) => sameRest(name, offer.name)) ?? (options[options.push({ name: offer.name, characters: [] }) - 1]!);
        option.characters.push({ key: character.key, name: character.sheet.name });
      }
    }
    return options.sort((a, b) => b.characters.length - a.characters.length);
  }

  view(): PartyRestView | null {
    return this.call === null ? null : { name: this.call.name, waiting: this.call.waiting.map(({ name }) => name) };
  }

  /** Calls the rest `name` for the characters `keys`; one called before is let go. */
  async start(name: string, keys: readonly string[]): Promise<void> {
    this.end();
    const called = this.ports.played().flatMap(({ player, character }): { member: Called; offer: RestOffer }[] => {
      const path = character.statblockPath;
      const offer = path === null || !keys.includes(character.key) ? undefined : this.ports.rests.offers(path, character.key)?.find((each) => sameRest(each.name, name));
      return path === null || offer === undefined ? [] : [{ offer, member: { player, key: character.key, name: character.sheet.name, path, button: offer.id } }];
    });
    const choosing = called.filter(({ offer }) => asks(offer)).map(({ member }) => member);
    if (choosing.length > 0) this.call = { id: this.ports.randomId(), name, waiting: choosing };
    for (const member of choosing) this.tell(member);
    this.ports.changed();
    const failed: string[] = [];
    for (const { offer, member } of called) if (!asks(offer) && await this.take(member, plain(offer)) === 'refused') failed.push(member.name);
    if (failed.length > 0) this.ports.untaken(failed, name);
  }

  /**
   * A player's request for the rest the GM called and that waits for them, however they came to ask
   * (a page from before calls knows none): taken at once. Null where no call waits for it, and the
   * request is one like any other.
   */
  answer(player: string, key: string, ask: RestRequest): Promise<TakenRest> | null {
    const member = this.call?.waiting.find((each) => each.player === player && each.key === key && each.button === ask.button);
    if (member === undefined) return null;
    this.settle([member]);
    return this.take(member, ask);
  }

  /** A character took the rest another way, by a request the GM approved: the call waits for them no longer. */
  took(key: string, button: string): void {
    const members = this.call?.waiting.filter((each) => each.key === key && each.button === button) ?? [];
    if (members.length > 0) this.settle(members);
  }

  /** Those who have not answered rest as they are: nothing spent. One whose rest needs a choice is told of and left out. */
  async finish(): Promise<void> {
    if (this.call === null) return;
    const { name, waiting } = this.call;
    this.end();
    const failed: string[] = [];
    for (const member of waiting) {
      const offer = this.ports.rests.offers(member.path, member.key)?.find(({ id }) => id === member.button);
      if (offer === undefined || await this.take(member, plain(offer)) === 'refused') failed.push(member.name);
    }
    if (failed.length > 0) this.ports.untaken(failed, name);
  }

  /** Lets the call go: nobody else rests by it. */
  end(): void {
    if (this.call === null) return;
    this.settle(this.call.waiting);
  }

  /** A page reached the table: it is told of the call that waits for it. */
  reached(player: string): void {
    for (const member of this.call?.waiting ?? []) if (member.player === player) this.tell(member);
  }

  /** What characters offer may be other now. */
  forget(): void {
    this.read.clear();
  }

  private async take(member: Called, ask: RestRequest): Promise<TakenRest> {
    const outcome = await this.ports.rests.take(member.path, member.key, ask, this.ports.allies(member.key)).catch((error: unknown): TakenRest => {
      console.error('[Atlas] Taking a called rest failed:', error);
      return 'refused';
    });
    if (outcome === 'done') this.ports.rested(member.player, member.key);
    return outcome;
  }

  /** `members` wait no longer; the last of them ends the call. */
  private settle(members: readonly Called[]): void {
    if (this.call === null) return;
    const waiting = this.call.waiting.filter((each) => !members.includes(each));
    this.call = waiting.length === 0 ? null : { ...this.call, waiting };
    for (const { player } of members) if (this.ports.isOnline(player)) this.ports.send(player, { t: 'book-rest-call', call: null });
    this.ports.changed();
  }

  private tell({ player, button }: Called): void {
    if (this.call !== null && this.ports.isOnline(player)) this.ports.send(player, { t: 'book-rest-call', call: this.call.id, button });
  }

  private offersOf(character: PlayedCharacter): readonly RestOffer[] {
    const path = character.statblockPath;
    if (path === null) return [];
    const held = this.read.get(character.key) ?? this.ports.rests.offers(path, character.key) ?? [];
    this.read.set(character.key, held);
    return held;
  }
}
