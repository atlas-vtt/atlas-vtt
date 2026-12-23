import { MAX_PLAYER_STROKE_POINTS, type GmMessage, type PlayerDrawMessage, type PlayerDrawPoints, type PlayerStroke } from '../protocol/index.ts';
import type { DrawingStroke } from '../../types';
import { drawPointsRate, drawRate, eraseRate, pointsOf, writeRate } from './drawCheck.ts';
import type { MapSize, MoveRate } from './moveCheck.ts';
import type { WriteLane } from './waitingWrites.ts';

type Point = DrawingStroke['points'][number];

/** What a player's drawings on a floor need of the table around them. */
export interface PlayerDrawingPorts {
  send(body: GmMessage, to: string): void;
  now(): number;
  /** Whether the GM lets players draw now (Atlas's setting, read at every message). */
  allowed(): boolean;
  /** Whether a player sits at the table and looks at this floor. */
  seated(player: string): boolean;
  /** The map's size, which drawings must stay near; null while it is unknown. */
  map(): MapSize | null;
  /** Where a request is written, or waits while an undo step is open. */
  readonly writes: WriteLane;
  /** A request was dealt with: the players are told what is theirs now. */
  changed(): void;
  /** The drawing a player was making (the request `n`) was made, or was not. */
  strokeEnded?(player: string, n: number, made: boolean): void;
}

/** The ids one player names their own drawings and texts by: short, counted per player, and of no use to anyone else. */
interface Aliases {
  readonly byId: Map<string, string>;
  readonly byAlias: Map<string, string>;
  next: number;
}

/** The ids each player names their own drawings and texts by, handed out as they are first told. */
export class PlayerAliases {
  private readonly players = new Map<string, Aliases>();

  /** The id `player` names the scene's `id` by: the same each time. */
  of(player: string, id: string): string {
    let known = this.players.get(player);
    if (known === undefined) this.players.set(player, known = { byId: new Map(), byAlias: new Map(), next: 1 });
    let alias = known.byId.get(id);
    if (alias === undefined) {
      alias = (known.next++).toString(36);
      known.byId.set(id, alias);
      known.byAlias.set(alias, id);
    }
    return alias;
  }

  /** Forgets the ids of `player`'s that `kept` does not keep: those of drawings and texts that are gone. */
  keep(player: string, kept: (id: string) => boolean): void {
    const known = this.players.get(player);
    if (known === undefined) return;
    for (const [id, alias] of known.byId) {
      if (kept(id)) continue;
      known.byId.delete(id);
      known.byAlias.delete(alias);
    }
  }

  /** The scene's id `player` means by `alias`; none for one this player was never told. */
  idOf(player: string, alias: string): string | undefined {
    return this.players.get(player)?.byAlias.get(alias);
  }

  clear(): void {
    this.players.clear();
  }
}

/** Which of each player's requests came, by the numbers the page gives them, which only grow, and which are still to be dealt with. */
export class RequestNumbers {
  private readonly players = new Map<string, { last: number; readonly open: number[] }>();

  /** Whether the request `n` never came before. */
  isNew(player: string, n: number): boolean {
    return n > (this.players.get(player)?.last ?? 0);
  }

  /** The request `n` came; false for one that came before. */
  came(player: string, n: number): boolean {
    if (!this.isNew(player, n)) return false;
    const { open } = this.players.get(player) ?? { open: [] };
    this.players.set(player, { last: n, open: [...open, n] });
    return true;
  }

  dealt(player: string, n: number): void {
    const known = this.players.get(player);
    if (known !== undefined) this.players.set(player, { ...known, open: known.open.filter((open) => open !== n) });
  }

  /** The number up to which every request of the player's was dealt with. */
  seen(player: string): number {
    const known = this.players.get(player);
    const waits = known?.open[0];
    return waits === undefined ? known?.last ?? 0 : waits - 1;
  }

  playerLeft(player: string): void {
    this.players.delete(player);
  }

  clear(): void {
    this.players.clear();
  }
}

/** A message of a player's Draw tool that is answered: neither the drawing under way nor points sent ahead. */
export type DrawRequest = Exclude<PlayerDrawMessage, PlayerStroke | PlayerDrawPoints>;

/** How fast each player may ask: for drawings, for erasings, and for every other write. */
export class RequestRates {
  private readonly draws = drawRate();
  private readonly erases = eraseRate();
  private readonly others = writeRate();

  take(player: string, { t }: DrawRequest, now: number): boolean {
    return (t === 'draw-erase' ? this.erases : t === 'draw-add' || t === 'draw-stamp' ? this.draws : this.others).take(player, now);
  }
}

/** Points of a long drawing sent ahead of its request. */
interface Ahead {
  readonly n: number;
  readonly points: Point[];
  /** A message of them was lost, came out of order or over the rate: the request they belong to is refused. */
  broken: boolean;
}

/** The points each player sent ahead of the request they are making: one request's at a time, within the rate of such messages. */
export class PointsAhead {
  private readonly players = new Map<string, Ahead>();
  private readonly rate: MoveRate = drawPointsRate();

  take(from: string, message: PlayerDrawPoints, now: number): void {
    let ahead = this.players.get(from);
    if (ahead === undefined || ahead.n !== message.n) {
      ahead = { n: message.n, points: [], broken: false };
      this.players.set(from, ahead);
    }
    const points = pointsOf(message.pts);
    if (ahead.broken || message.from !== ahead.points.length || ahead.points.length + points.length > MAX_PLAYER_STROKE_POINTS || !this.rate.take(from, now)) {
      ahead.broken = true;
      return;
    }
    ahead.points.push(...points);
  }

  /** The points of a drawing or of a line set anew, with those sent ahead, which go: the next request's may come before this one is written. Null where some are missing, and for any other request. */
  whole(from: string, message: DrawRequest): Point[] | null {
    const told = message.t === 'draw-add' ? message : message.t === 'draw-change' && 'line' in message ? message.line : null;
    const points = told === null ? null : this.all(from, message.n, told.from, told.pts);
    if (this.players.get(from)?.n === message.n) this.players.delete(from);
    return points;
  }

  /** The points of the request `n` with those sent ahead of it; null where some are missing or there are more than a drawing may have. */
  private all(from: string, n: number, sentAhead: number | undefined, flat: readonly number[]): Point[] | null {
    const points = pointsOf(flat);
    if (sentAhead === undefined || sentAhead === 0) return points.length <= MAX_PLAYER_STROKE_POINTS ? points : null;
    const ahead = this.players.get(from);
    if (ahead === undefined || ahead.n !== n || ahead.broken || ahead.points.length !== sentAhead) return null;
    return ahead.points.length + points.length <= MAX_PLAYER_STROKE_POINTS ? [...ahead.points, ...points] : null;
  }

  playerLeft(player: string): void {
    this.players.delete(player);
  }

  clear(): void {
    this.players.clear();
  }
}
