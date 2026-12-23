import { GM_MARKS, MARKS_INTERVAL_MS, MAX_LASER_SPAN_MS, MAX_MARK_KEPT, MAX_MARK_LASER_NUMBERS, type GmMessage, type LaserState, type MarksMessage, type MeasureState, type PlayerCursor, type PlayerLaser, type PlayerMeasure, type PlayerStroke, type SharedStroke } from '../protocol/index.ts';
import type { UnderWaySource } from '../../annotations/underWay';
import type { FogCoverage } from '../../fog/fogCoverage';
import type { SceneSource } from '../../host/sceneSource';
import type { Measurements } from '../../pixi/measure/measurements';
import { CursorShare, type CursorSharePorts } from './CursorShare.ts';
import { GmMeasureAudiences, hasNone, measureEntry, type MarkAudience } from './gmMeasureAudiences.ts';
import type { KeptBy, PlayersView, TokenAlias } from './gmMeasures.ts';
import { MarksOut, type MarksFor, type MarksOutPorts } from './marksOut.ts';
import { GmStrokes } from './gmStrokes.ts';
import { checkLaser, checkMeasure, markRate } from './markCheck.ts';
import type { MapSize, MoveRate } from './moveCheck.ts';
import { PlayerStrokes } from './playerStrokes.ts';
import { legacyMeasures, type CursorSource, type LaserSource } from '../marks/index.ts';
import { Feed, type FeedPorts, type FeedScene } from './feed/Feed.ts';

/** The GM's own marks on the shared tab: its renderer's measurements, its laser, and where the tokens stand. Who sees which token is each player's own picture's to say (`MarkSharePorts.audiences`). */
export interface GmMarkSource extends Pick<PlayersView, 'footprints'> {
  /** The renderer's measurement records; null in an Atlas build without them, whose measurements players then do not see. */
  readonly measurements: SceneSource<Measurements> | null;
  readonly laser: LaserSource;
  /** The GM's own cursor over the map; without it players see none of the GM's. */
  readonly cursor?: CursorSource;
  /** The GM's laser colour and size (Atlas's settings). */
  laserLook(): { readonly color: string; readonly size: number };
  /** The drawing the GM is making on the shared tab; without it players see a drawing once it is made. */
  readonly stroke?: UnderWaySource;
  /** The committed fog of the level shown, which a drawing under way is judged by as a finished one is; null while it cannot be read. */
  fog?(): FogCoverage | null;
}

/** Players' marks, for the GM to see over the map. */
export type PlayerMarks = Pick<MarksMessage, 'lasers' | 'measures'>;

export interface MarkSharePorts extends FeedPorts, Partial<Pick<CursorSharePorts, 'nameOf' | 'showPlayerCursors'>>, MarksOutPorts {
  /**
   * Sends to all through the live lane, where there is one: before any game message that waits, and
   * a newer `marks` takes the place of one not sent yet, so nothing queues for a slow uplink. Without
   * it marks go in order with the rest.
   */
  sendLive?(body: GmMessage, key: string, to?: string): void;
  /** The GM's measurements and laser on the shared tab, the same object while its renderer is the same; null while it has none, and without it players see none of the GM's marks. */
  gmMarks?(): GmMarkSource | null;
  /**
   * The players told the GM's measurements alike: those of each picture now, with the tokens that picture shows now,
   * which alone say who is told of a mark on a token. Asked anew for every message, and never kept.
   */
  audiences(): readonly MarkAudience[];
  /** The GM's accent colour as `#rrggbb`, which the GM's measurements are drawn in; null while it cannot be read. */
  accent?(): string | null;
  /**
   * Draws the players' marks for the GM: every player's as they are now, called as each arrives. A
   * laser's `pts` are those new since the call before, so only the laser that just arrived has any.
   */
  showPlayerMarks?(marks: PlayerMarks): void;
  /** Whether the GM lets everyone see each other's cursor; without it nobody's cursor is taken or sent. */
  cursorsShown?(): boolean;
  /** The id players know a token by, which an aura names the token it lies around by; without it players are told no aura. */
  tokenAlias?: TokenAlias;
  /** Who kept a measurement of the scene's and the id they let it go by (`PlayerMeasures.told`); null for the GM's own. Without it none is told as a player's. */
  keptBy?: KeptBy;
  /**
   * Whether the drawing `player` is making in `scene` is followed: where the GM would take the
   * drawing itself, the cell its sizes are shares of; else null. Without it no player's is.
   */
  strokesTaken?(player: string, scene: string): { readonly cell: number } | null;
  /** The committed fog of this floor, which a player's drawing under way is judged by where the GM's own marks are not read; null while it cannot be. */
  fog?(): FogCoverage | null;
  /** Draws the drawings players are making for the GM, as everyone else is told them. */
  showPlayerStrokes?(strokes: readonly SharedStroke[]): void;
}

/** A player's laser that sent nothing for this long is gone (the client sends while it shows, at least twice a second). */
export const LASER_SILENCE_MS = 1000;
const NO_STROKES: readonly SharedStroke[] = [];

/** Obsidian's default accent, for when the theme's cannot be read. */
const DEFAULT_ACCENT = '#8a5cf5';

/** A player's trail points not sent on yet, and the time they cover: null when a message of them told none. */
interface WaitingTrail {
  readonly pts: number[];
  readonly span: number | null;
}

interface PlayerLaserState {
  state: LaserState;
  /** What came since the last `marks` message; null when nothing did. */
  waiting: WaitingTrail | null;
  at: number;
}

interface PlayerMeasureState {
  state: MeasureState;
  /** The time the messages since the last `marks` message cover: null when one of them told none, undefined when none came. */
  covered: number | null | undefined;
}

type LaserEntry = MarksMessage['lasers'][number];
type ToldMeasures = ReturnType<GmMeasureAudiences['told']>;

/** A laser as `marks` and the GM's overlay take it: its look and pointer, with these trail points and the time they cover. */
const laserEntry = (who: string, { color, size, at, on }: LaserState, pts: readonly number[], span: number | null): LaserEntry => ({ who, color, size, at, pts, on, ...(span !== null && { span }) });

/** The time messages cover together: null once one of them told none, and no more than a message may tell. */
const spansAdded = (covered: number | null, span: number | undefined): number | null => (covered === null || span === undefined ? null : Math.min(MAX_LASER_SPAN_MS, covered + span));

/**
 * Everyone's marks in the shared scene, sent as one `marks` message at most every `MARKS_INTERVAL_MS`
 * through the live lane, only when something changed (`MarksOut`): the GM's measurements players may see,
 * each told by what the picture of its audience shows (`GmMeasureAudiences`: to all at once where every
 * picture agrees), the drawing the GM is making where players will see it (`GmStrokes`),
 * the GM's laser, each player's checked laser and measurements, the drawing each player is making
 * while the GM lets players draw (`PlayerStrokes`), and, while the GM lets
 * everyone see them, everyone's cursors (`CursorShare`). Each client leaves out its own. The GM's own overlay does not wait for that pace: it is shown a player's marks
 * as they arrive.
 *
 * A player's measurements told in full go on in full, and beside them in the older words, which
 * are made from them here as the GM's own are (`legacyMeasures`): whatever a page said in those
 * words beside its full ones is not sent on. Only the GM's measurements have a colour of their
 * own, an effect or an aura: a player's are taken without (`checkMeasure`), and drawn in the GM's
 * accent, as the GM's own are where they name no colour: a colour never says who measured.
 */
export class MarkShare {
  readonly feed: Feed;
  private readonly gm = new GmMeasureAudiences();
  private readonly strokes = new GmStrokes();
  private readonly playerStrokes = new PlayerStrokes();
  /** The players' drawings under way the GM's overlay was last shown. */
  private strokesShown: readonly SharedStroke[] = NO_STROKES;
  private readonly lasers = new Map<string, PlayerLaserState>();
  private readonly measures = new Map<string, PlayerMeasureState>();
  private readonly laserRate: MoveRate = markRate();
  private readonly measureRate: MoveRate = markRate();
  private readonly strokeRate: MoveRate = markRate();
  private readonly cursors: CursorShare;
  private source: GmMarkSource | null = null;
  private stopSource: (() => void) | null = null;
  private readonly out: MarksOut;
  /** What everyone was told alike last: every mark but the GM's measurements. Null while the scene was told none. */
  private common: MarksMessage | null = null;
  /** Looks again when the first mark ends by time alone (`rearm`). */
  private wake: number | undefined;

  /** `map` is the shared map's size, which marks must stay near; null when it is unknown. */
  constructor(private readonly ports: MarkSharePorts, private readonly map: () => MapSize | null) {
    this.out = new MarksOut(ports);
    // Another scene starts without marks.
    this.feed = new Feed(ports, { interval: MARKS_INTERVAL_MS, channels: [{ resend: (to) => this.catchUp(to), reset: () => this.out.reset() }], build: () => this.send(), reset: (scene) => this.reset(scene), opened: () => this.update() });
    this.cursors = new CursorShare({
      now: () => ports.now(),
      shown: () => ports.cursorsShown?.() === true,
      nameOf: (player) => ports.nameOf?.(player) ?? null,
      pointing: (who) => this.pointing(who),
      ...(ports.showPlayerCursors !== undefined && { showPlayerCursors: (cursors) => ports.showPlayerCursors?.(cursors) }),
    });
  }

  private reset(scene: FeedScene | null): void {
    this.common = null;
    this.lasers.clear();
    this.measures.clear();
    this.gm.reset();
    this.strokes.reset();
    this.playerStrokes.reset();
    this.showStrokes(NO_STROKES);
    this.cursors.reset();
    this.ports.showPlayerMarks?.({ lasers: [], measures: [] });
    // No scene follows no marks of the GM's: a scene shared again reads them afresh.
    if (scene === null) this.update();
  }

  /** The id of the shared scene, or null while none is. */
  private get scene(): string | null {
    return this.feed.scene?.id ?? null;
  }

  /** The drawings under way of `players` (of everyone without) go at once: the GM cleared what those players drew. */
  dropStrokes(players?: ReadonlySet<string>): void {
    if (this.playerStrokes.drop((player) => players !== undefined && !players.has(player))) this.feed.update();
  }

  /** The request `n` of a player's Draw tool was dealt with: the drawing they were making is on the map now, or is not. */
  strokeEnded(player: string, n: number, made: boolean): void {
    this.playerStrokes.ended(player, n, made, this.ports.now());
    this.feed.update();
  }

  /** A player's laser, measurements, cursor or drawing under way: checked, then kept until they change, go silent or the player leaves. */
  receive(from: string, message: PlayerLaser | PlayerMeasure | PlayerCursor | PlayerStroke): void {
    const now = this.ports.now();
    const context = { scene: this.scene, map: this.map() };
    if (message.t === 'stroke') {
      const taken = this.strokeRate.take(from, now) ? (this.ports.strokesTaken?.(from, message.scene) ?? null) : null;
      // One that is not followed is not shown either: whatever of it was, goes.
      if (taken === null) this.playerStrokes.playerLeft(from);
      else this.playerStrokes.receive(from, message, taken.cell, context.map, now);
    } else if (message.t === 'cursor') {
      if (!this.cursors.receive(from, message, context)) return;
    } else if (message.t === 'laser') {
      const state = this.laserRate.take(from, now) ? checkLaser(message, context) : null;
      if (state === null) return;
      const waiting = this.lasers.get(from)?.waiting ?? { pts: [], span: 0 };
      const pts = [...waiting.pts, ...state.pts].slice(-MAX_MARK_LASER_NUMBERS);
      this.lasers.set(from, { state, waiting: { pts, span: spansAdded(waiting.span, state.span) }, at: now });
      this.show({ laser: from });
    } else {
      const checked = this.measureRate.take(from, now) ? checkMeasure(message, context) : null;
      if (checked === null) return;
      // A measurement's colour says what it is for, never who made it: a player's is drawn in the colour the GM's own have.
      const state = { ...checked, color: this.accent() };
      const covered = this.measures.get(from)?.covered;
      if (hasNone(state)) this.measures.delete(from);
      else this.measures.set(from, { state, covered: spansAdded(covered === undefined ? 0 : covered, state.span) });
      this.show({ measure: from });
    }
    this.feed.update();
  }

  /** A player left: their marks go. */
  playerLeft(player: string): void {
    const hadLaser = this.lasers.delete(player);
    const hadMeasures = this.measures.delete(player);
    const hadCursor = this.cursors.playerLeft(player);
    const hadStroke = this.playerStrokes.playerLeft(player);
    if (!hadLaser && !hadMeasures && !hadCursor && !hadStroke) return;
    this.show();
    this.feed.update();
  }

  /**
   * Looks again: the shared tab's renderer may be another, a player's laser may have gone silent, and
   * what a player's picture shows of the tokens may have changed without a measurement changing.
   */
  update(): void {
    const source = this.scene === null ? null : (this.ports.gmMarks?.() ?? null);
    if (source !== this.source) this.follow(source);
    const now = this.ports.now();
    let silent = false;
    for (const [player, laser] of this.lasers) {
      if (now - laser.at > LASER_SILENCE_MS) {
        this.lasers.delete(player);
        silent = true;
      }
    }
    if (silent) this.show();
    // A drawing under way goes the moment the GM would no longer take it: players may not draw any more, or its maker left this floor.
    const scene = this.scene;
    if (this.playerStrokes.any && this.playerStrokes.drop((player) => scene !== null && this.ports.strokesTaken?.(player, scene) != null)) this.feed.update();
    this.cursors.update();
    if (this.scene !== null) this.feed.update();
    this.rearm();
  }

  /** What a player's picture shows of the tokens may be another: who is told of the marks on them is asked again. */
  seenChanged(): void {
    this.feed.update();
  }

  /**
   * The marks as they stand, to a player who joins or whose map shows again, or to all, also where there are none
   * now, so marks they held from before go. A player not placed yet hears nothing until they are.
   */
  catchUp(to?: string): void {
    if (this.common !== null) this.out.resend(this.marksFor(this.common, this.gmMeasures(this.ports.now(), false)), to);
  }

  stop(): void {
    this.follow(null);
    this.feed.cancel();
    if (this.wake !== undefined) this.ports.clearTimer(this.wake);
    this.wake = undefined;
  }

  private follow(source: GmMarkSource | null): void {
    this.stopSource?.();
    this.stopSource = null;
    this.source = source;
    this.gm.reset();
    this.strokes.reset();
    if (source === null) return;
    // Atlas tells of a measurement several times within one event (drawn, kept, cleared): it is read once the event is done.
    const { measurements } = source;
    const measured = (): void => queueMicrotask(() => {
      if (this.source !== source || measurements === null) return;
      this.gm.follow(measurements.get(), () => source.footprints(), this.ports.audiences(), this.ports.now());
      this.feed.update();
    });
    const request = (): void => this.feed.update();
    const drawn = (): void => {
      this.strokes.moved(this.ports.now());
      this.feed.update();
    };
    const stops = [
      measurements?.subscribe(measured) ?? (() => undefined), source.laser.subscribe(request), source.cursor?.subscribe(request) ?? (() => undefined),
      source.stroke?.subscribe(drawn) ?? (() => undefined),
    ];
    this.stopSource = () => stops.forEach((stop) => stop());
    measured();
  }

  /**
   * Shows the GM every player's marks as they are now. `arrived` names the player whose laser or
   * measurements just came: only that mark is shown with what its message brought, its new trail
   * points and its span, since the overlay adds each to what it has.
   */
  private show(arrived: { readonly laser?: string; readonly measure?: string } = {}): void {
    if (this.ports.showPlayerMarks === undefined) return;
    const lasers = [...this.lasers].map(([who, { state }]) => (who === arrived.laser ? laserEntry(who, state, state.pts, state.span ?? null) : laserEntry(who, state, [], null)));
    const measures = [...this.measures].map(([who, { state }]) => measureEntry(who, state, who === arrived.measure ? (state.span ?? null) : null));
    this.ports.showPlayerMarks({ lasers, measures });
  }

  private send(): void {
    if (this.scene === null) return;
    const playerLasers = [...this.lasers].map(([who, { state, waiting }]) => laserEntry(who, state, waiting?.pts ?? [], waiting?.span ?? null));
    for (const laser of this.lasers.values()) laser.waiting = null;
    const playerMeasures = [...this.measures].map(([who, { state, covered }]) => measureEntry(who, this.inBothWords(state), covered ?? null));
    for (const held of this.measures.values()) held.covered = undefined;
    const cursors = this.cursors.take(this.source?.cursor ?? null);
    const now = this.ports.now();
    const fog = this.source?.fog?.() ?? this.ports.fog?.() ?? null;
    const stroke = this.source?.stroke === undefined ? undefined : this.strokes.take(this.source.stroke.get(), fog, now);
    // A player's drawing is judged by the fog of the floor they draw on, whichever floor the GM looks at.
    const playerStrokes = this.playerStrokes.any ? this.playerStrokes.take(this.ports.fog?.() ?? fog, now) : NO_STROKES;
    // The GM is shown the players' drawings as everyone else is told them, in the same step: each tells the points since the last.
    this.showStrokes(playerStrokes);
    const strokes = [...(stroke === undefined ? [] : [{ who: GM_MARKS, ...stroke }]), ...playerStrokes];
    const scene = this.scene;
    const lasers = [...this.gmLaser(), ...playerLasers.filter((laser) => laser.at !== null || laser.on || laser.pts.length > 0)];
    this.common = { t: 'marks', scene, lasers, measures: playerMeasures, ...(cursors !== undefined && { cursors }), ...(strokes.length > 0 && { strokes }) };
    this.out.tell(this.marksFor(this.common, this.gmMeasures(now, true)), now);
    this.rearm();
  }

  /** The marks of each audience: what everyone is told alike, with the GM's measurements as that audience is told them. */
  private marksFor(common: MarksMessage, gm: ToldMeasures): MarksFor[] {
    return gm.map(({ players, entries }) => ({ players, body: { ...common, measures: [...entries, ...common.measures] } }));
  }

  /**
   * Looks again when the first mark ends by time alone: a player's laser falls silent, a cursor comes to
   * rest, a drawing's maker falls silent or its moment as kept passes, or the cursors are due to go out again.
   */
  private rearm(): void {
    if (this.wake !== undefined) this.ports.clearTimer(this.wake);
    this.wake = undefined;
    const now = this.ports.now();
    const lasers = [...this.lasers.values()].map(({ at }) => at + LASER_SILENCE_MS + 1);
    const ends = [...lasers, this.cursors.restsAt(this.source?.cursor ?? null, now), this.out.keepAliveAt(), this.playerStrokes.endsAt(), this.strokes.endsAt(now)];
    const next = Math.min(...ends.filter((at): at is number => at !== undefined && at > now));
    if (this.scene !== null && Number.isFinite(next)) this.wake = this.ports.setTimer(() => this.update(), next - now);
  }

  /** Shows the GM the players' drawings under way; nothing where none are shown and none were. */
  private showStrokes(strokes: readonly SharedStroke[]): void {
    if (strokes.length === 0 && this.strokesShown.length === 0) return;
    this.strokesShown = strokes;
    this.ports.showPlayerStrokes?.(strokes);
  }

  /** Whether someone's laser shows its pointer now. */
  private pointing(who: string): boolean {
    if (who === GM_MARKS) return this.source !== null && this.source.laser.state().at !== null;
    return (this.lasers.get(who)?.state.at ?? null) !== null;
  }

  private gmLaser(): MarksMessage['lasers'] {
    const source = this.source;
    if (source === null) return [];
    const { at, on } = source.laser.state();
    const { pts, span } = source.laser.takeTrail(MAX_MARK_LASER_NUMBERS);
    return at === null && !on && pts.length === 0 ? [] : [{ who: GM_MARKS, ...source.laserLook(), at, pts, on, ...(span !== undefined && { span }) }];
  }

  /** The colour measurements that name none are drawn in: the GM's accent. */
  private accent(): string {
    return this.ports.accent?.() ?? DEFAULT_ACCENT;
  }

  /** The GM's measurements as each audience is told them now, none without the GM's marks; `next`: with the time since they were last told. */
  private gmMeasures(now: number, next: boolean): ToldMeasures {
    return this.gm.told(this.ports.audiences(), this.accent(), now, next, this.ports.tokenAlias, this.ports.keptBy);
  }

  /** A player's measurements told in full, with the older words made from them for the pages that read no others; others as they came. */
  private inBothWords(state: MeasureState): MeasureState {
    return state.full ? { ...state, ...legacyMeasures(state.full, this.gm.walled, MAX_MARK_KEPT) } : state;
  }
}
