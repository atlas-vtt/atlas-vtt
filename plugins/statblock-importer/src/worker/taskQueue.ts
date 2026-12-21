/**
 * The client's queue of worker tasks: opening and closing first, then renders (a card's picture is
 * what the GM waits for), then analysis; first in, first out within a lane. Pure, so the order is
 * tested without a worker.
 */

export type Lane = 'control' | 'render' | 'text' | 'preload' | 'analysis' | 'index';

const LANES: readonly Lane[] = ['control', 'render', 'text', 'preload', 'analysis', 'index'];

export class TaskQueue<T> {
  private readonly lanes = new Map<Lane, T[]>(LANES.map((lane) => [lane, []]));

  push(lane: Lane, task: T): void {
    this.lanes.get(lane)?.push(task);
  }

  /** Puts a task before every other task of its lane. */
  unshift(lane: Lane, task: T): void {
    this.lanes.get(lane)?.unshift(task);
  }

  /** The next task to run, by lane, of those `may` lets run now. */
  shift(may: (task: T) => boolean = () => true): T | undefined {
    for (const lane of LANES) {
      const tasks = this.lanes.get(lane) ?? [];
      const at = tasks.findIndex(may);
      if (at >= 0) return tasks.splice(at, 1)[0];
    }
    return undefined;
  }

  /** Takes up to `limit` queued tasks in `lane` matching `match`, keeping the rest in order. */
  shiftMatching(lane: Lane, match: (task: T) => boolean, limit: number): T[] {
    const tasks = this.lanes.get(lane);
    if (!tasks || limit <= 0) return [];
    const taken: T[] = [];
    for (let i = 0; i < tasks.length && taken.length < limit;) {
      const candidate = tasks[i];
      if (candidate !== undefined && match(candidate)) {
        taken.push(candidate);
        tasks.splice(i, 1);
      } else {
        i++;
      }
    }
    return taken;
  }

  /** Moves queued tasks matching `match` from any lower-priority lane into `toLane`; returns whether any moved. */
  promote(match: (task: T) => boolean, toLane: Lane, onMove?: (task: T) => void): boolean {
    const targetRank = LANES.indexOf(toLane);
    const dest = this.lanes.get(toLane);
    if (targetRank < 0 || !dest) return false;
    let moved = false;
    for (let rank = targetRank + 1; rank < LANES.length; rank++) {
      const tasks = this.lanes.get(LANES[rank]!);
      if (!tasks) continue;
      for (let i = 0; i < tasks.length;) {
        const candidate = tasks[i];
        if (candidate !== undefined && match(candidate)) {
          tasks.splice(i, 1);
          onMove?.(candidate);
          dest.push(candidate);
          moved = true;
        } else {
          i++;
        }
      }
    }
    return moved;
  }

  /** Takes a task out before it runs; `false` when it is not waiting. */
  remove(task: T): boolean {
    for (const tasks of this.lanes.values()) {
      const index = tasks.indexOf(task);
      if (index >= 0) {
        tasks.splice(index, 1);
        return true;
      }
    }
    return false;
  }

  /** Empties the queue and returns what was waiting. */
  drain(): T[] {
    const waiting = LANES.flatMap((lane) => this.lanes.get(lane) ?? []);
    for (const lane of LANES) this.lanes.set(lane, []);
    return waiting;
  }

  get size(): number {
    let size = 0;
    for (const tasks of this.lanes.values()) size += tasks.length;
    return size;
  }
}
