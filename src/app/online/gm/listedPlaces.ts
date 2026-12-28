import type { SharedToken } from '../protocol/index.ts';
import type { PacerClock } from '../marks/index.ts';

type Place = { readonly x: number; readonly y: number };
type Held = Readonly<Record<string, unknown>>;

export interface ListedPlacesPorts extends PacerClock {
  /** Until when the live lane carries a held token's place, by the id players know it by; without it every place goes in the list. */
  liveCarriedUntil?(alias: string): number | undefined;
}

/**
 * Where the last list put each token, and which tokens being dragged it kept there: players follow a drag through
 * the live lane, and the list lands it with the drop, not as many times again as the drag moves.
 */
export class ListedPlaces {
  /** By the id players know each token by. */
  private places: ReadonlyMap<string, Place> = new Map();
  /** The GM ids of the dragged tokens the last list kept where they were listed. */
  private kept: ReadonlySet<string> = new Set();
  /** Looks again once the lane stops carrying a kept token. */
  private recheck: number | undefined;

  /** `again` works the list out anew. */
  constructor(private readonly ports: ListedPlacesPorts, private readonly again: () => void) {}

  reset(): void {
    this.places = new Map();
    this.kept = new Set();
    this.cancelRecheck();
  }

  /** The list players were sent. */
  sent(tokens: readonly SharedToken[]): void {
    this.places = new Map(tokens.map((token) => [token.id, { x: token.x, y: token.y }]));
  }

  /** `tokens` with each one being dragged (`held`, by GM id, which `idOf` tells of a token's) at the place the last list gave it while the live lane carries it. */
  keep(tokens: SharedToken[], held: Held, idOf: (alias: string) => string | undefined): SharedToken[] {
    const now = this.ports.now();
    const kept = new Set<string>();
    let until = Number.POSITIVE_INFINITY;
    const shown = tokens.map((token) => {
      const listed = this.places.get(token.id);
      const id = idOf(token.id);
      const carried = id !== undefined && Object.hasOwn(held, id) ? this.ports.liveCarriedUntil?.(token.id) : undefined;
      if (listed === undefined || id === undefined || carried === undefined || carried <= now) return token;
      kept.add(id);
      until = Math.min(until, carried);
      return listed.x === token.x && listed.y === token.y ? token : { ...token, x: listed.x, y: listed.y };
    });
    this.kept = kept;
    this.cancelRecheck();
    // A drag that rests lands its place once the lane has said nothing of it for a while
    if (kept.size > 0) {
      this.recheck = this.ports.setTimer(() => {
        this.recheck = undefined;
        this.again();
      }, until - now + 1);
    }
    return shown;
  }

  /** Whether a token the last list kept where it was listed is no longer held. */
  dropped(held: () => Held): boolean {
    if (this.kept.size === 0) return false;
    const now = held();
    return [...this.kept].some((id) => !Object.hasOwn(now, id));
  }

  private cancelRecheck(): void {
    if (this.recheck !== undefined) this.ports.clearTimer(this.recheck);
    this.recheck = undefined;
  }
}
