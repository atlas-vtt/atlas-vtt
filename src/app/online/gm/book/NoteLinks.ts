import { isRecord, MAX_NOTE_LINKS, NOTE_LINK_PLACES, parseNoteAsk, type GmMessage, type NoteLink, type NoteLinkPlace, type NoteLinks as SentLinks } from '../../protocol/index.ts';
import { noteLinkTargets } from '../../../services/noteLinkTargets';
import type { AssetStoring } from '../assets/assetUses.ts';
import type { Timers } from '../companionTimers.ts';
import { MoveRate } from '../moveCheck.ts';
import type { NoteLinkGate, NotePlace } from './noteLinkGate.ts';

/** Links of one text a player was sent: what each is known by on their page, with what it names, and the note the text stands in ('' for none). */
export interface LinkSource {
  readonly source: string;
  readonly targets: Iterable<readonly [known: string, target: string]>;
}

/** The links of a text a page shows as it is written: each is known by what it names. */
export const linksAsWritten = (text: string): (readonly [string, string])[] => noteLinkTargets(text).map((target) => [target, target]);

/** The links a player's texts hold now, place by place, as the GM wrote them. */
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
  sources(player: string): LinkSources;
}

const keyOf = (place: NotePlace): string => `${place.path}\n${place.heading ?? ''}`;

/**
 * The notes players open by the links in what the GM's Atlas sent them. A player is told an id for
 * each link that stands in a text of the GM's they hold now and leads to a note they may read, and
 * asks for the note by that id alone: a name, a path or an id of nobody's opens nothing. An id opens
 * its note only while the player holds a link to it, or one in a note such a link leads to, however
 * deep: once the GM takes the link out, moves the note or stops it, the id is worth nothing. What
 * is a link of the GM's is each source's to say (`sheetLinks` for a sheet a player writes in).
 */
export class NoteLinks {
  private readonly ids = new Map<string, string>();
  private readonly places = new Map<string, NotePlace>();
  /** The ids each player holds a link to now, and what they were last told of them. */
  private readonly held = new Map<string, { readonly ids: ReadonlySet<string>; readonly told: string }>();
  /** The links in each note as it was last read: where they lead from there. */
  private readonly within = new Map<string, ReadonlySet<string>>();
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
    if (to === undefined) this.held.clear();
    else this.held.delete(to);
    this.changed();
  }

  playerLeft(player: string): void {
    this.held.delete(player);
  }

  /** A player opens a link; false for any other message. */
  receive(from: string, body: unknown): boolean {
    if (!isRecord(body) || body.t !== 'note-ask') return false;
    const ask = parseNoteAsk(body);
    if (ask !== null && this.rate.take(from, this.ports.now())) void this.open(from, ask.id);
    return true;
  }

  /** The text of the note a link of a player's sheet opens for them, by its target there; null where it opens none. */
  async sheetNote(player: string, target: string): Promise<string | null> {
    const links = JSON.parse(this.held.get(player)?.told ?? '{}') as SentLinks;
    const place = this.places.get(links.sheet?.find((link) => link.target === target)?.id ?? '');
    const reading = place === undefined || !this.ports.gate.open() ? null : await this.ports.gate.read(place, undefined).catch(() => null);
    return reading?.note.body ?? null;
  }

  private tell(): void {
    const open = this.ports.gate.open();
    for (const player of this.ports.online()) {
      const links: Partial<Record<NoteLinkPlace, NoteLink[]>> = {};
      if (open) {
        const sources = this.ports.sources(player);
        for (const place of NOTE_LINK_PLACES) {
          const listed = this.linksOf(sources[place]);
          if (listed.length > 0) links[place] = listed;
        }
      }
      this.tellPlayer(player, links);
    }
  }

  private tellPlayer(player: string, links: SentLinks): void {
    const told = JSON.stringify(links);
    const last = this.held.get(player)?.told ?? '{}';
    this.held.set(player, { told, ids: new Set(NOTE_LINK_PLACES.flatMap((place) => (links[place] ?? []).map((link) => link.id))) });
    if (told !== last) this.ports.send({ t: 'book-links', links }, player);
  }

  /** The links of some texts that lead to a note players may read. One written alike in two texts that leads to two notes leads nowhere: a page could not tell them apart. */
  private linksOf(sources: readonly LinkSource[]): NoteLink[] {
    const found = new Map<string, string | null>();
    for (const { source, targets } of sources) {
      for (const [known, target] of targets) {
        const place = this.ports.gate.placeOf(target, source);
        if (place === null) continue;
        const id = this.idOf(place);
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

  /** Whether a player may open the note behind an id: they hold a link to it, or to a note whose links lead there. */
  private mayOpen(player: string, id: string): boolean {
    const seen = new Set(this.held.get(player)?.ids ?? []);
    for (const each of seen) {
      if (each === id) return true;
      for (const further of this.within.get(each) ?? []) seen.add(further);
    }
    return false;
  }

  private async open(player: string, id: string): Promise<void> {
    const place = this.places.get(id);
    const { gate, stored } = this.ports;
    const reading = place === undefined || !gate.open() || !this.mayOpen(player, id) ? null : await gate.read(place, stored).catch((error: unknown): null => {
      console.error('[Atlas] Reading a linked note failed:', error);
      return null;
    });
    if (this.stopGate === null) return;
    // What held while it was read must still hold: the GM may have taken the link out meanwhile
    if (reading === null || !gate.open() || !this.mayOpen(player, id)) return this.ports.send({ t: 'linked-note', id, note: null }, player);
    const links = [...reading.links].map(([target, to]): NoteLink => ({ target, id: this.idOf(to) })).slice(0, MAX_NOTE_LINKS);
    this.within.set(id, new Set(links.map((link) => link.id)));
    this.ports.send({ t: 'linked-note', id, note: { ...reading.note, ...(links.length > 0 && { links }) } }, player);
  }
}
