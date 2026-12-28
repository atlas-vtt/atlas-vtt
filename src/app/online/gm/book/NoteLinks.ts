import { isRecord, MAX_NOTE_LINKS, NOTE_LINK_PLACES, parseNoteAsk, type GmMessage, type NoteLink, type NoteLinkPlace, type NoteLinks as SentLinks } from '../../protocol/index.ts';
import { noteLinkTargets } from '../../../services/noteLinkTargets';
import type { AssetStoring } from '../assets/assetUses.ts';
import type { Timers } from '../companionTimers.ts';
import { MoveRate } from '../moveCheck.ts';
import type { LinkedReading, NoteLinkGate, NotePlace } from './noteLinkGate.ts';

/** Links of one text a player was sent: what each is known by on their page, with what it names, and the note the text stands in ('' for none). */
export interface LinkSource {
  readonly source: string;
  readonly targets: Iterable<readonly [known: string, target: string]>;
}

/** The links of a text a page shows as it is written: each is known by what it names. */
export const linksAsWritten = (text: string): (readonly [string, string])[] => noteLinkTargets(text).map((target) => [target, target]);

/** The links a page's texts hold now, place by place. */
export type LinkSources = Readonly<Record<NoteLinkPlace, readonly LinkSource[]>>;

/** The texts of one player's own whose links open notes. */
export type OwnSources = Pick<LinkSources, 'sheet' | 'items' | 'found'>;

/** A note a link opened, as a page is sent it. */
export type LinkedNoteMessage = Extract<GmMessage, { readonly t: 'linked-note' }>;

/** Notes a player may open: a burst of `OPEN_BURST` (a page of embeds), then `OPENS_PER_SECOND`. */
export const OPEN_BURST = 40;
export const OPENS_PER_SECOND = 4;
/** How long changes are gathered before the links are worked out again. */
const GATHER_MS = 150;

export interface NoteLinksPorts extends Timers {
  readonly gate: NoteLinkGate;
  readonly stored?: AssetStoring | undefined;
  send(body: GmMessage, to: string): void;
  /** 24 hex characters from the cryptographic source. */
  randomId(): string;
  /** The players connected now. */
  online(): readonly string[];
  /** The texts of one player's own; null until their page, which starts anew, is sent its book. */
  own(player: string): OwnSources | null;
  /** The texts every player reads. */
  shared(): Pick<LinkSources, 'quests'>;
}

/** A place in the vault as a key of a map. */
export const keyOf = (place: NotePlace): string => `${place.path}\n${place.heading ?? ''}`;

/** The note at `place` as players read it (`NoteLinkGate.read`); null where it is gone, not theirs to read, or its reading failed. */
export const readLinked = (gate: NoteLinkGate, place: NotePlace, stored: AssetStoring | undefined): Promise<LinkedReading | null> =>
  gate.read(place, stored).catch((error: unknown): null => {
    console.error('[Atlas] Reading a linked note failed:', error);
    return null;
  });

/**
 * The notes players open by the links in what the GM's Atlas sent them. Which notes those are is the
 * gate's alone to say, at every request: a player is told an id for each link that opens one now, and
 * asks by the id. The id is random and stands for a place in the vault, so it opens nothing once the
 * note is gone from there or its folder is closed. An id opens its note only for a player who gets there
 * by the links they hold now: those in their texts, and on through the notes they were sent, so what went
 * to another player opens for that one alone. A link that opens nothing is not named at all, whether its
 * note exists or not.
 */
export class NoteLinks {
  private readonly ids = new Map<string, string>();
  private readonly places = new Map<string, NotePlace>();
  /** The links each player was last told of; none for one whose page starts anew. */
  private readonly told = new Map<string, SentLinks>();
  /** The ids in each note a player was sent, as it was sent last. They count only while the note itself is within reach, so they outlast a lost connection. */
  private readonly within = new Map<string, Map<string, readonly string[]>>();
  private readonly rate = new MoveRate(OPEN_BURST, OPENS_PER_SECOND);
  private timer: number | null = null;
  private stopGate: (() => void) | null = null;

  constructor(private readonly ports: NoteLinksPorts) {}

  start(): void {
    this.stopGate ??= this.ports.gate.onChange(() => this.changed());
    this.changed();
  }

  stop(): void {
    this.stopGate?.();
    this.stopGate = null;
    if (this.timer !== null) this.ports.clearTimer(this.timer);
    this.timer = null;
  }

  /** A player's texts, or where a link leads, may be others now. */
  changed(): void {
    if (this.stopGate === null || this.timer !== null) return;
    this.timer = this.ports.setTimer(() => this.tell(), GATHER_MS);
  }

  /** The links again, to one player or to all, whose page starts anew. */
  resend(to?: string): void {
    if (to === undefined) this.told.clear();
    else this.told.delete(to);
    this.changed();
  }

  playerLeft(player: string): void {
    this.told.delete(player);
  }

  /** A player opens a link; false for any other message. */
  receive(from: string, body: unknown): boolean {
    if (!isRecord(body) || body.t !== 'note-ask') return false;
    const ask = parseNoteAsk(body);
    if (ask !== null && this.rate.take(from, this.ports.now())) void this.open(from, ask.id);
    return true;
  }

  /** The whole text of the note a link of a player's sheet opens for them, by its target there; null where it opens none. */
  async sheetNote(player: string, target: string): Promise<string | null> {
    const place = this.places.get(this.told.get(player)?.sheet?.find((link) => link.target === target)?.id ?? '');
    return place === undefined ? null : (await readLinked(this.ports.gate, place, undefined))?.text ?? null;
  }

  /** The links a page holds whose texts hold `own`, and what every player reads: what `book-links` tells it. */
  linksFor(own: OwnSources, everyone = this.linksIn(this.ports.shared())): SentLinks {
    return { ...this.linksIn(own), ...everyone };
  }

  /**
   * The notes a page holding `links` may open, by those links and on through the notes they lead to, breadth first, at most
   * `max`, each as `open` sends it: read by `read`, which may answer from what it read before.
   */
  async reachable(links: SentLinks, max: number, read: (place: NotePlace) => Promise<LinkedReading | null>): Promise<LinkedNoteMessage[]> {
    const seen = new Set(NOTE_LINK_PLACES.flatMap((place) => links[place]?.map((link) => link.id) ?? []));
    const notes: LinkedNoteMessage[] = [];
    // A set hands out what is added while it is gone through: breadth first.
    for (const id of seen) {
      if (notes.length >= max) break;
      const place = this.places.get(id);
      const reading = place === undefined ? null : await read(place);
      if (reading === null) continue;
      const note = this.noteOf(id, reading);
      notes.push(note.message);
      for (const to of note.links) seen.add(to);
    }
    return notes;
  }

  private tell(): void {
    if (this.timer !== null) this.ports.clearTimer(this.timer);
    this.timer = null;
    const everyone = this.linksIn(this.ports.shared());
    for (const player of this.ports.online()) {
      const own = this.ports.own(player);
      if (own === null) continue;
      const links = this.linksFor(own, everyone);
      const last = this.told.get(player);
      this.told.set(player, links);
      // A page that starts anew may still hold the links of before: it hears of none, too.
      if (last === undefined || JSON.stringify(links) !== JSON.stringify(last)) this.ports.send({ t: 'book-links', links }, player);
    }
  }

  /** Whether the links a player holds now lead to a note, by itself or through others they were sent. */
  private reaches(player: string, id: string): boolean {
    const links = this.told.get(player) ?? {};
    const reached = new Set(NOTE_LINK_PLACES.flatMap((place) => links[place]?.map((link) => link.id) ?? []));
    // A set hands out what is added while it is gone through.
    for (const note of reached) for (const next of this.within.get(player)?.get(note) ?? []) reached.add(next);
    return reached.has(id);
  }

  private linksIn(sources: Partial<LinkSources>): SentLinks {
    const links: Partial<Record<NoteLinkPlace, NoteLink[]>> = {};
    for (const place of NOTE_LINK_PLACES) {
      const listed = this.linksOf(sources[place] ?? []);
      if (listed.length > 0) links[place] = listed;
    }
    return links;
  }

  /** The links of some texts that open a note. One written alike in two texts that does not open the same from both opens none: a page could not tell them apart. */
  private linksOf(sources: readonly LinkSource[]): NoteLink[] {
    const found = new Map<string, string | null>();
    for (const { source, targets } of sources) {
      for (const [known, target] of targets) {
        const place = this.ports.gate.placeOf(target, source);
        const id = place === null ? null : this.idOf(place);
        found.set(known, found.has(known) && found.get(known) !== id ? null : id);
      }
    }
    return [...found].flatMap(([target, id]) => (id === null ? [] : [{ target, id }])).slice(0, MAX_NOTE_LINKS);
  }

  private idOf(place: NotePlace): string {
    const key = keyOf(place);
    const known = this.ids.get(key);
    if (known !== undefined) return known;
    const id = this.ports.randomId();
    this.ids.set(key, id);
    this.places.set(id, place);
    return id;
  }

  private async open(player: string, id: string): Promise<void> {
    // What a change took away a moment ago opens no more.
    if (this.timer !== null) this.tell();
    // Not sent its book yet: the page asks again.
    if (!this.told.has(player)) return;
    const place = this.reaches(player, id) ? this.places.get(id) : undefined;
    const reading = place === undefined ? null : await readLinked(this.ports.gate, place, this.ports.stored);
    if (this.stopGate === null) return;
    if (reading === null) return this.ports.send({ t: 'linked-note', id, note: null }, player);
    const note = this.noteOf(id, reading);
    const sent = this.within.get(player) ?? new Map<string, readonly string[]>();
    this.within.set(player, sent.set(id, note.links));
    this.ports.send(note.message, player);
  }

  /** A note as a player is sent it, with the ids of the notes its links open. */
  private noteOf(id: string, reading: LinkedReading): { readonly message: LinkedNoteMessage; readonly links: readonly string[] } {
    const links = [...reading.links].map(([target, to]): NoteLink => ({ target, id: this.idOf(to) })).slice(0, MAX_NOTE_LINKS);
    return { message: { t: 'linked-note', id, note: { ...reading.note, ...(links.length > 0 && { links }) } }, links: links.map((link) => link.id) };
  }
}
