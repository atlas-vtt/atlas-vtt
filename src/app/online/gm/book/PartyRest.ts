import type { BookRestCall } from '../../protocol/index.ts';
import type { RestOffer, RestRequest } from '../../../recovery/restOffer';
import type { PlayedCharacter } from './characters.ts';
import type { RestGate } from './restGate.ts';
import { sameRest, type RestEnd } from './resting.ts';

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
  readonly rests: Pick<RestGate, 'offers'>;
  randomId(): string;
  /** Every character played, with its player. */
  played(): readonly { readonly player: string; readonly character: PlayedCharacter }[];
  /** The character takes the rest once its turn comes (`Resting`), if `asks` still holds then. */
  take(path: string, character: string, ask: RestRequest, asks: () => boolean): Promise<RestEnd>;
  isTaking(character: string, button: string): boolean;
  /** The request for the rest that already waits for the GM is granted; null where none waits. */
  grant(character: string, button: string): Promise<RestEnd> | null;
  isOnline(player: string): boolean;
  send(player: string, call: BookRestCall): void;
  /** Characters whose rest could not be taken as called, by name. */
  untaken(names: readonly string[], rest: string): void;
  changed(): void;
}

interface Called {
  readonly key: string;
  readonly name: string;
  readonly path: string;
  readonly button: string;
}

/** A rest called, and whose rest it waits for still. */
interface PartyCall {
  readonly id: string;
  readonly name: string;
  readonly letGo: AbortController;
  readonly waiting: readonly Called[];
  /** The players whose page knows of it, each with the character it was told of. */
  readonly told: Map<string, string>;
}

/** Whether a rest asks its player anything: how much to spend of what they hold, or which actions to take. */
const asks = (offer: RestOffer): boolean => offer.choices.length > 0 || offer.spends.some((spend) => spend.max > 0);

/** The rest with nothing spent and nothing picked. */
const plain = (offer: Pick<RestOffer, 'id' | 'spends'>): RestRequest => ({ button: offer.id, spends: offer.spends.map(() => 0) });

/**
 * A rest the GM calls once for the party: each character rests by its own statblock's button of that
 * name. One whose player asked for this rest already takes it as they asked, one that asks nothing is
 * taken at once; where it asks its player something (hit dice to spend, actions to pick) their page
 * asks them, and their answer is taken without another question to the GM. The call waits for a
 * character until it has rested, by whatever way (`took`): an answer that no longer fits leaves its
 * player to choose again. Those who have not answered the GM can rest as they are, spending nothing,
 * or let go, and with them whoever of the called has not had their turn yet.
 */
export class PartyRest {
  private call: PartyCall | null = null;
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
    this.settle(this.call?.waiting ?? []);
    const called = this.ports.played().flatMap(({ character }): { member: Called; offer: RestOffer }[] => {
      const path = character.statblockPath;
      const offer = path === null || !keys.includes(character.key) ? undefined : this.ports.rests.offers(path, character.key)?.find((each) => sameRest(each.name, name));
      // Resting right now, by a request approved a moment ago
      if (path === null || offer === undefined || this.ports.isTaking(character.key, offer.id)) return [];
      return [{ offer, member: { key: character.key, name: character.sheet.name, path, button: offer.id } }];
    });
    const choosing = called.filter(({ offer }) => asks(offer)).map(({ member }) => member);
    const letGo = new AbortController();
    if (choosing.length > 0) this.call = { id: this.ports.randomId(), name, letGo, waiting: choosing, told: new Map() };
    const resting = called.flatMap(({ offer, member }) => {
      const granted = this.ports.grant(member.key, member.button);
      // Beside their request where they made one: the GM's call holds though its player leaves the character
      if (!asks(offer)) return [{ offer, member, taken: this.take(member, plain(offer), () => !letGo.signal.aborted) }];
      if (granted !== null) return [{ offer, member, taken: granted }];
      this.tell(member);
      return [];
    });
    this.ports.changed();
    const failed: string[] = [];
    for (const { offer, member, taken } of resting) {
      const outcome = await taken;
      if (outcome === 'done') continue;
      if (asks(offer)) this.tell(member);
      else if (outcome === 'refused') failed.push(member.name);
    }
    if (failed.length > 0) this.ports.untaken(failed, name);
  }

  /**
   * A player's request for the rest the GM called and that waits for their character `key`, however
   * they came to ask (a page from before calls knows none): taken without a question to the GM. Null
   * where no call waits for it, and the request is one like any other. `plays`: whether the player who
   * answers plays the character still, asked again when its turn comes, as is whether this very call waits: an answer to one let go is none to the next.
   */
  answer(key: string, ask: RestRequest, plays: () => boolean): Promise<RestEnd> | null {
    const member = this.waitingFor(key, ask.button);
    if (member === undefined) return null;
    return this.take(member, ask, () => plays() && this.call?.waiting.includes(member) === true).then((outcome) => {
      if (outcome !== 'done') this.tell(member);
      return outcome;
    });
  }

  /** A character took the rest: the call waits for them no longer. */
  took(key: string, button: string): void {
    const members = this.call?.waiting.filter((each) => each.key === key && each.button === button) ?? [];
    if (members.length > 0) this.settle(members);
  }

  /** Those who have not answered rest as they are: nothing spent. One whose rest needs a choice is told of and left out. */
  async finish(): Promise<void> {
    if (this.call === null) return;
    const { id, name, waiting } = this.call;
    const failed: string[] = [];
    for (const member of waiting) {
      // Their own answer may have come while the others rested
      if (this.call?.id !== id || !this.call.waiting.includes(member)) continue;
      const offer = this.ports.rests.offers(member.path, member.key)?.find((each) => each.id === member.button);
      if (offer === undefined || await this.take(member, plain(offer), () => this.call?.waiting.includes(member) === true) === 'refused') failed.push(member.name);
    }
    if (this.call?.id === id) this.settle(this.call.waiting);
    if (failed.length > 0) this.ports.untaken(failed, name);
  }

  /** Lets the call go: nobody else rests by it. */
  end(): void {
    if (this.call === null) return;
    this.call.letGo.abort();
    this.settle(this.call.waiting);
  }

  /** A page says that it reads its book, which it may do as often as it likes: it is told once of the call that waits for the character it plays. */
  reached(player: string): void {
    const { call } = this;
    if (call === null) return;
    const member = call.waiting.find((each) => this.playersOf(each).includes(player));
    if (member === undefined) call.told.delete(player);
    else if (call.told.get(player) !== member.key) this.tellPlayer(call, member, player);
  }

  /** The player left or reached the table anew, or everyone did: their page knows of no call. */
  left(player?: string): void {
    if (player === undefined) this.call?.told.clear();
    else this.call?.told.delete(player);
  }

  /** What characters offer may be other now. */
  forget(): void {
    this.read.clear();
  }

  private take(member: Called, ask: RestRequest, asks: () => boolean): Promise<RestEnd> {
    return this.ports.take(member.path, member.key, ask, asks);
  }

  private waitingFor(key: string, button: string): Called | undefined {
    return this.call?.waiting.find((each) => each.key === key && each.button === button);
  }

  /** Who plays the character now: the GM may have given it to another while its rest is called. */
  private playersOf({ key }: Called): string[] {
    return this.ports.played().filter(({ player, character }) => character.key === key && this.ports.isOnline(player)).map(({ player }) => player);
  }

  /** `members` wait no longer; the last of them ends the call. */
  private settle(members: readonly Called[]): void {
    if (this.call === null) return;
    const waiting = this.call.waiting.filter((each) => !members.includes(each));
    this.call = waiting.length === 0 ? null : { ...this.call, waiting };
    for (const player of members.flatMap((member) => this.playersOf(member))) this.ports.send(player, { t: 'book-rest-call', call: null });
    this.ports.changed();
  }

  /** Tells a character's player of the call, while it waits for them. */
  private tell(member: Called): void {
    const { call } = this;
    if (call?.waiting.includes(member) !== true) return;
    for (const player of this.playersOf(member)) this.tellPlayer(call, member, player);
  }

  private tellPlayer(call: PartyCall, member: Called, player: string): void {
    call.told.set(player, member.key);
    this.ports.send(player, { t: 'book-rest-call', call: call.id, button: member.button });
  }

  private offersOf(character: PlayedCharacter): readonly RestOffer[] {
    const path = character.statblockPath;
    if (path === null) return [];
    const held = this.read.get(character.key) ?? this.ports.rests.offers(path, character.key) ?? [];
    this.read.set(character.key, held);
    return held;
  }
}
