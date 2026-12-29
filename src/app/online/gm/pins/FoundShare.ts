import type { App } from 'obsidian';
import { isRecord, parsePlayerMessage, type FoundEntry, type GmMessage, type PlayerPinFound, type PlayerSignFound } from '../../protocol/index.ts';
import { atlasPlayerSettings } from '../atlasLighting.ts';
import type { FoundLogEntry, GmLogEntry } from '../log/logEntries.ts';
import { foundForPlayers, sendEntry } from '../log/logFanout.ts';
import type { TableLog } from '../log/TableLog.ts';
import { MoveRate } from '../moveCheck.ts';
import type { SceneShare } from '../SceneShare.ts';
import { FoundTexts } from './FoundTexts.ts';
import { NotesApart } from './NotesApart.ts';
import type { AssetStoring } from '../assets/assetUses.ts';
import type { NotePin } from '../../../types';
import { isReadablePin } from './ReadablePins.ts';
import type { LinkSource } from '../book/NoteLinks.ts';
import type { WorldMapSign } from '../book/worldMapGate.ts';

/** Pins a player may open: a burst of `FIND_BURST`, then one a second. */
export const FIND_BURST = 5;
export const FINDS_PER_SECOND = 1;

export interface FoundSharePorts {
  readonly app: App;
  send(body: GmMessage, to?: string): void;
  now(): number;
  /** The name a player goes by at the table, or null when they are not at it. */
  nameOf(player: string): string | null;
  /** How players are handed a found note's text and images the store keeps for them. */
  readonly stored?: AssetStoring | undefined;
  /** The shared scene's map layers, while one is shared; null otherwise. A pin is looked up in the picture of the player who opens it. */
  layers(): SceneShare['layers'] | null;
  /** The readable pin of the world map `player` knows as `alias` among those they were handed (`BookShare.signOf`), or null. */
  sign?(alias: string, player: string): WorldMapSign | null;
  /** The links in the notes players found may be others now. */
  linksChanged?(): void;
  /** A pin was found: who shows found pins shows it so. */
  found?(): void;
}

/** A pin a player opens, as the GM has it: the scene file it is saved in, its id there and the note it links. */
interface OpenedPin {
  readonly map: string;
  readonly pin: string;
  readonly link: string;
}

/**
 * The readable pins players find. A player who opens a pin they see now (checked again here: the pin
 * readable, in the players' picture of the shared scene, the player at the table), or a sign of the
 * world map they were handed, finds it the first time (`TableLog.pinFound`): the log tells everyone who
 * found it and holds its note to read. Later opens, by anyone, bring the same entry to whoever opens it.
 * Where the log shows no line of it (the GM wants none, `logFoundPins`, or took it out, or it left the
 * log), its note is read anew for the player who opens it, and goes to them alone (`NotesApart`). A found
 * note's whole text and images are stored for players and named by id in its entry (`FoundTexts`), nothing else.
 */
export class FoundShare {
  private readonly rate = new MoveRate(FIND_BURST, FINDS_PER_SECOND);
  private readonly texts: FoundTexts;
  /** The notes the log shows no line of. */
  private readonly apart: NotesApart;

  constructor(private readonly log: TableLog, private readonly ports: FoundSharePorts) {
    this.apart = new NotesApart((body, to) => ports.send(body, to));
    this.texts = new FoundTexts(ports.app, { entries: () => this.entries(), revise: (entry) => (this.logged(entry.id) === undefined ? this.apart : log).revise(entry), linksChanged: () => ports.linksChanged?.() }, ports.stored);
  }

  start(): void {
    this.texts.start();
  }

  stop(): void {
    this.texts.stop();
  }

  /** The links in the found notes a player holds, for `NoteLinks`: the log's, and those only they opened. */
  links(player: string): LinkSource[] {
    return this.texts.links([...this.log.entries().map(({ id }) => id), ...this.apart.readBy(player)]);
  }

  /** The notes of these finds (by entry id) as a player who opens their pins reads them. */
  foundOf(ids: ReadonlySet<string>): FoundEntry[] {
    return foundForPlayers(this.entries().filter((entry) => ids.has(entry.id)));
  }

  /** The found notes' references may go another way now: their notes are read again, and changed entries go out. */
  refreshAssets(): void {
    this.texts.refreshAll();
  }

  /** What the find of the pin `pinId` of the map `mapPath` is known by, or null while nobody has found it. */
  entryOf(mapPath: string, pinId: string): string | null {
    return this.log.found.of(mapPath, pinId)?.id ?? null;
  }

  /** What the finds are known by, by `foundPinKey`. */
  foundPins(): Map<string, string> {
    return this.log.found.ids();
  }

  /**
   * The pins of the shared map `mapPath` as the GM has them now: a found pin pointed at another note
   * or heading hands players that one from now on, in the same entry; where players may not read what
   * it links (the readable rule), the entry keeps the text it has and follows no note.
   */
  followPins(mapPath: string, pins: Readonly<Record<string, NotePin>>): void {
    for (const entry of this.entries()) {
      if (entry.pin?.map !== mapPath) continue;
      const pin = pins[entry.pin.pin];
      if (pin !== undefined && pin.notePath !== entry.pin.link) this.texts.relink(entry, { ...entry.pin, link: pin.notePath }, isReadablePin(pin));
    }
  }

  /** A player's message: a pin or sign they open; false when it is none, which the others then read. */
  receive(from: string, body: unknown): boolean {
    if (!isRecord(body) || (body.t !== 'pin-found' && body.t !== 'sign-found')) return false;
    const message = parsePlayerMessage(body);
    if ((message?.t === 'pin-found' || message?.t === 'sign-found') && this.ports.nameOf(from) !== null && this.rate.take(from, this.ports.now())) void this.find(from, message);
    return true;
  }

  /** The pin a player opens, while they may open it (a pin while they see it); null for any other. */
  private opened(from: string, message: PlayerPinFound | PlayerSignFound): OpenedPin | null {
    if (message.t === 'sign-found') return this.ports.sign?.(message.sign, from) ?? null;
    const listed = this.ports.layers()?.readablePin(from, message.scene, message.pin) ?? null;
    return listed === null ? null : { map: listed.map, pin: listed.pin.id, link: listed.pin.notePath };
  }

  private async find(from: string, message: PlayerPinFound | PlayerSignFound): Promise<void> {
    const opened = this.opened(from, message);
    if (opened === null) return;
    const { map, pin, link } = opened;
    if (this.sendLine(map, pin, from)) return;
    const read = await this.texts.read(link, map);
    // Another player may have found it, or its line may have gone, while the note was read.
    if (read === null || this.sendLine(map, pin, from)) return;
    const { note } = read.handout;
    const found = { map, pin, link };
    const find = this.log.found.of(map, pin);
    if (find !== undefined) {
      const { id, at, who, name } = find;
      this.apart.hand({ id, at, who, name, kind: 'found', ...note, pin: found }, from);
      return this.texts.keep(id, read, found);
    }
    const logged = atlasPlayerSettings(this.ports.app).logFoundPins !== false;
    const entry = this.log.pinFound(from, note, found, logged);
    if (entry === null) return;
    if (!logged) this.apart.hand(entry, from);
    this.texts.keep(entry.id, read, found);
    this.ports.layers()?.update();
    this.ports.found?.();
  }

  /** Sends the log's line of a found pin to a player who opened it, who may no longer hold it (it left their part of the log); false where the log has none. */
  private sendLine(map: string, pin: string, to: string): boolean {
    const id = this.log.found.of(map, pin)?.id;
    const line = id === undefined ? undefined : this.logged(id);
    return line !== undefined && sendEntry((body, player) => this.ports.send(body, player), to, this.log.entries(), line);
  }

  /** The log's line of the find `id`, or undefined where it shows none. */
  private logged(id: string): GmLogEntry | undefined {
    return this.log.entries().find((entry) => entry.id === id);
  }

  /** Every found note players hold: the log's lines, and those it shows no line of. */
  private entries(): FoundLogEntry[] {
    return [...this.log.entries().filter((entry) => entry.kind === 'found'), ...this.apart.entries()];
  }
}
