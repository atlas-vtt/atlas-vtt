import { pilePlaces } from '../../stores/tokenStacking';
import type { TokenEntity } from '../../types';

/** Places lifted/grabbed tokens above every other token and above selected-token UI (`SELECTED_RAISE = 1_000_000`). */
const LIFT_RAISE = 2_000_000;

/** The places of the viewed level's tokens in the pile (`pilePlaces`), worked out again only when a token comes, goes, changes layer or is lifted. */
export class TokenPile {
  private places: ReadonlyMap<string, number> = new Map();
  private ids: string[] = [];
  private layers: number[] = [];
  private lifted: ReadonlySet<string> = new Set();

  /** Takes the tokens as they are now; true when a token came, went or changed layer since the last call. */
  update(tokens: Readonly<Record<string, TokenEntity>>): boolean {
    const list = Object.values(tokens);
    if (list.length === this.ids.length && list.every((token, i) => token.id === this.ids[i] && (token.layer ?? 0) === this.layers[i])) return false;
    this.ids = list.map((token) => token.id);
    this.layers = list.map((token) => token.layer ?? 0);
    this.places = pilePlaces(tokens);
    return true;
  }

  /** Lifts `ids` above all other tokens while pressed or dragged; true when the lifted set changed. */
  lift(ids: readonly string[]): boolean {
    const next = new Set(ids);
    if (next.size === this.lifted.size && [...next].every((id) => this.lifted.has(id))) return false;
    this.lifted = next;
    return true;
  }

  placeOf(id: string): number {
    return (this.places.get(id) ?? 0) + (this.lifted.has(id) ? LIFT_RAISE : 0);
  }
}
