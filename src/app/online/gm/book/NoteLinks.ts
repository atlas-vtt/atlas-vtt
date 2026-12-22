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
  /** The texts of one player's own. */
  own(player: string): Pick<LinkSources, 'sheet' | 'items'>;
  /** The texts every player reads. */
  shared(): Pick<LinkSources, 'quests' | 'found'>;
}

const keyOf = (place: NotePlace): string => `${place.path}\n${place.heading ?? ''}`;

/**
 * The notes players open by the links in what the GM's Atlas sent them. Which notes those are is the
 * gate's alone to say, at every request: a player is told an id for each link that opens one now, and
 * asks by the id. The id is random and stands for a place in the vault, so it opens nothing once the
 * note is gone from there or its folder is closed. A link that opens nothing is not named at all,
 * whether its note exists or not.
 */
export class NoteLinks {
  private readonly ids = new Map<string, string>();
  private readonly places = new Map<string, NotePlace>();
  /** The links each player was last told of. */
  private readonly told = new Map<string, SentLinks>();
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
    this.timer = this.ports.setTimer(() => {
      this.timer = null;
      this.tell();
    }, GATHER_MS);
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
    return place === undefined ? null : (await this.read(place, undefined))?.text ?? null;
  }

  private tell(): void {
    const everyone = this.linksIn(this.ports.shared());
    for (const player of this.ports.online()) {
      const links = { ...this.linksIn(this.ports.own(player)), ...everyone };
      const last = this.told.get(player) ?? {};
      this.told.set(player, links);
      if (JSON.stringify(links) !== JSON.stringify(last)) this.ports.send({ t: 'book-links', links }, player);
    }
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

  private read(place: NotePlace, stored: AssetStoring | undefined): Promise<LinkedReading | null> {
    return this.ports.gate.read(place, stored).catch((error: unknown): null => {
      console.error('[Atlas] Reading a linked note failed:', error);
      return null;
    });
  }

  private async open(player: string, id: string): Promise<void> {
    const place = this.places.get(id);
    const reading = place === undefined ? null : await this.read(place, this.ports.stored);
    if (this.stopGate === null) return;
    if (reading === null) return this.ports.send({ t: 'linked-note', id, note: null }, player);
    const links = [...reading.links].map(([target, to]): NoteLink => ({ target, id: this.idOf(to) })).slice(0, MAX_NOTE_LINKS);
    this.ports.send({ t: 'linked-note', id, note: { ...reading.note, ...(links.length > 0 && { links }) } }, player);
  }
}
