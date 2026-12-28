import { CURSOR_KEEPALIVE_MS, type GmMessage, type MarksMessage } from '../protocol/index.ts';

export interface MarksOutPorts {
  send(body: GmMessage, to?: string): void;
  /** The live lane, where there is one: a newer message under the same key takes the place of one not sent yet. */
  sendLive?(body: GmMessage, key: string, to?: string): void;
}

/** A marks message and the players it is for: `all` only while the whole table shares one picture. */
export interface MarksFor {
  readonly players: 'all' | readonly string[];
  readonly body: MarksMessage;
}

/** The live lane's key for `marks`: one waits at most. */
export const MARKS_KEY = 'marks';

export const isEmptyMarks = (marks: MarksMessage): boolean => marks.lasers.length === 0 && marks.measures.length === 0 && (marks.cursors?.length ?? 0) === 0 && (marks.strokes?.length ?? 0) === 0;

/** A marks message as it stands, as text: without the ways its pointers took and the times it tells; and whether it tells of a way or a time, which each page is told once. */
function standing(body: MarksMessage): { readonly text: string; readonly moved: boolean } {
  const pointers = [...body.lasers, ...(body.cursors ?? [])];
  const moved = pointers.some(({ pts }) => pts.length > 0) || [...pointers, ...body.measures].some(({ span }) => (span ?? 0) > 0);
  const still = {
    ...body,
    lasers: body.lasers.map((laser) => ({ ...laser, pts: [], span: undefined })),
    measures: body.measures.map((measure) => ({ ...measure, span: undefined })),
    cursors: body.cursors?.map((cursor) => ({ ...cursor, pts: [], span: undefined })),
  };
  return { text: JSON.stringify(still), moved };
}

/**
 * Sends each player their marks, to all in one message only where they are for `all`, else to each player by
 * themselves (the connection batches those into one frame). Who gets which marks is handed in with them and never
 * kept: what was told before only leaves out what did not change. Marks go through the live lane alone, sent again too,
 * so a newer message never comes before an older one; one that overtakes its scene waits for it on the page. A player
 * who was told no mark yet is not told that there is none, and cursors that show go out now and then while nothing
 * changes, so a page can tell a GM that went silent.
 */
export class MarksOut {
  /** What a message to all said last (`standing`); null where the last ones went to single players, or none did. */
  private all: string | null = null;
  /** What single players were told since. */
  private each = new Map<string, string>();
  /** Whose pages may hold a mark of this scene. */
  private holders: 'all' | Set<string> = new Set();
  private cursorsShown = false;
  private sentAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly ports: MarksOutPorts) {}

  /** Tells the marks as they are at `now` (ms) to whom they changed for. */
  tell(marks: readonly MarksFor[], now: number): void {
    this.cursorsShown = marks.some(({ body }) => (body.cursors?.length ?? 0) > 0);
    const again = this.cursorsShown && now - this.sentAt >= CURSOR_KEEPALIVE_MS;
    if (this.hand(marks, again)) this.sentAt = now;
  }

  /** When the cursors told last are due to go out again though nothing changed; undefined while none were told. */
  keepAliveAt(): number | undefined {
    return this.cursorsShown ? this.sentAt + CURSOR_KEEPALIVE_MS : undefined;
  }

  /** The marks as they are now to one player, or to everyone they are for, whatever they were told before. */
  resend(marks: readonly MarksFor[], to?: string): void {
    if (to === undefined) return void this.hand(marks, true);
    const own = marks.find(({ players }) => players === 'all' || players.includes(to));
    if (own === undefined) return;
    this.each.set(to, standing(own.body).text);
    this.out(own.body, to);
  }

  /** Another scene: nothing told before counts. */
  reset(): void {
    this.all = null;
    this.each.clear();
    this.holders = new Set();
    this.cursorsShown = false;
  }

  /** Hands everyone theirs where it changed, or whatever it says (`again`); whether anything went out. */
  private hand(marks: readonly MarksFor[], again: boolean): boolean {
    const { all, each } = this;
    this.all = null;
    this.each = new Map();
    let sent = false;
    for (const { players, body } of marks) {
      const { text, moved } = standing(body);
      if (players === 'all') {
        this.all = text;
        if (again || moved || text !== all || [...each.values()].some((told) => told !== text)) sent = this.out(body) || sent;
        continue;
      }
      for (const player of players) {
        this.each.set(player, text);
        if (again || moved || text !== (each.get(player) ?? all)) sent = this.out(body, player) || sent;
      }
    }
    return sent;
  }

  private out(body: MarksMessage, to?: string): boolean {
    if (isEmptyMarks(body) && !this.mayHold(to)) return false;
    if (to === undefined) this.holders = 'all';
    else if (this.holders !== 'all') this.holders.add(to);
    if (this.ports.sendLive === undefined) this.ports.send(body, to);
    else this.ports.sendLive(body, MARKS_KEY, to);
    return true;
  }

  /** Whether the page of `to` (without: anyone's) was ever told a mark of this scene, which it may hold still. */
  private mayHold(to?: string): boolean {
    return this.holders === 'all' || (to === undefined ? this.holders.size > 0 : this.holders.has(to));
  }
}
