import { builtInRingPicture, IRON_RING_ID } from '../../tokenLooks/builtInRings';
import type { LookSubject } from '../../tokenLooks/lookSource';
import type { LookHolder } from '../../tokenLooks/lookTypes';
import { lookLibraryOf, resolveShownLook, wantedRing } from '../../tokenLooks/resolveLook';
import type { LookChange, LookSource, PictureRef, ShownLook, ShownRing } from '../../tokenLooks/shownLook';
import type { TokenAsset } from '../AssetService';

/** What the resolver reads, each with the event that says it changed. */
export interface TokenLookInputs {
  /** The library tokens as the index holds them now. */
  libraryTokens(): readonly TokenAsset[];
  onLibraryChange(listener: () => void): () => void;
  /** A listed ring (`RingLibrary.get`). */
  ring(id: string): ShownRing | null;
  onRingsChange(listener: (changed: ReadonlySet<string>) => void): () => void;
  /** The default ring setting: a ring's id, or null for none. */
  defaultRing(): string | null;
  onDefaultRingChange(listener: () => void): () => void;
  /** Where a file of the vault loads from; null while it is not there. */
  vaultUrl(path: string): string | null;
}

interface Resolved {
  readonly generation: number;
  readonly look: ShownLook;
  readonly wanted: string | null;
  /** What it was resolved from, so a token that only moved keeps its look object. */
  readonly placed: LookSubject;
  readonly library: LookHolder | null;
}

type Change = LookChange<LookSubject>;

const ALL: Change = { all: true, touches: () => true };

/**
 * What of a library token its placed tokens' looks depend on, as it was when read: the index changes
 * records in place (an art rename), so nothing of the live record tells what it was before.
 */
interface Seen {
  readonly imagePath: string;
  readonly showRing: boolean | undefined;
  readonly look: TokenAsset['look'];
  /** The look as text, worked out only for a look object not seen before. */
  readonly lookText: string;
}

function seen(token: TokenAsset, before: Seen | undefined): Seen {
  const { imagePath, showRing, look } = token;
  if (before && before.look === look && before.imagePath === imagePath && before.showRing === showRing) return before;
  const lookText = before && before.look === look ? before.lookText : JSON.stringify(look ?? null);
  return { imagePath, showRing, look, lookText };
}

const sameLook = (a: Seen, b: Seen): boolean => a.imagePath === b.imagePath && a.showRing === b.showRing && a.lookText === b.lookText;

const sameOwn = (a: LookSubject, b: LookSubject): boolean => a.look === b.look && a.ringColor === b.ringColor && a.showRing === b.showRing;

/**
 * The look of every token on the GM's side (`LookSource`): its own changes over its library token's
 * look over the default ring, the rings as the ring library holds them. Asked while drawing, it answers
 * from what it worked out last for that token as long as nothing it depends on changed, and tells
 * which tokens to draw again when something did.
 */
export class TokenLookResolver implements LookSource<LookSubject> {
  private generation = 0;
  private resolved = new WeakMap<LookSubject, Resolved>();
  private lastById = new Map<string, Resolved>();
  private byId = new Map<string, TokenAsset>();
  private byArt = new Map<string, TokenAsset>();
  private seen = new Map<string, Seen>();
  private defaultId: string | null;
  private readonly listeners = new Set<(change: Change) => void>();
  private readonly stops: Array<() => void>;

  constructor(private readonly inputs: TokenLookInputs) {
    this.defaultId = inputs.defaultRing();
    this.readLibrary();
    this.stops = [
      inputs.onLibraryChange(() => this.libraryChanged()),
      inputs.onRingsChange((changed) => this.ringsChanged(changed)),
      inputs.onDefaultRingChange(() => this.defaultChanged()),
    ];
  }

  shownLook(token: LookSubject): ShownLook {
    const known = this.resolved.get(token);
    if (known?.generation === this.generation) return known.look;
    const library = this.libraryTokenOf(token);
    const last = token.id === undefined ? undefined : this.lastById.get(token.id);
    const kept = last?.generation === this.generation && last.library === library && sameOwn(last.placed, token) ? last : null;
    const resolved: Resolved = kept ?? {
      generation: this.generation,
      look: resolveShownLook(token, library, this.defaultId, (id) => this.inputs.ring(id)),
      wanted: wantedRing(token, library, this.defaultId),
      placed: token,
      library,
    };
    this.resolved.set(token, resolved);
    if (token.id !== undefined) this.lastById.set(token.id, resolved);
    return resolved.look;
  }

  defaultRing(): ShownRing | null {
    return this.defaultId === null ? null : this.inputs.ring(this.defaultId) ?? this.inputs.ring(IRON_RING_ID);
  }

  pictureUrl(picture: PictureRef): string | null {
    if (picture.kind === 'built-in') return builtInRingPicture(picture.ringId);
    return picture.kind === 'vault' ? this.inputs.vaultUrl(picture.path) : null;
  }

  onChange(listener: (change: Change) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.listeners.clear();
  }

  /** The library token a placed one follows (`lookLibraryOf`), else the record its holder handed along. */
  private libraryTokenOf(token: LookSubject): LookHolder | null {
    return lookLibraryOf(token, (id) => this.byId.get(id), (imagePath) => this.byArt.get(imagePath)) ?? token.library ?? null;
  }

  /** Reads the library tokens; says the ids whose look changed and the art they showed before and after. */
  private readLibrary(): { ids: Set<string>; art: Set<string> } {
    const tokens = this.inputs.libraryTokens();
    if (this.unchanged(tokens)) return { ids: new Set(), art: new Set() };
    const next = new Map<string, Seen>();
    const changed = { ids: new Set<string>(), art: new Set<string>() };
    for (const token of tokens) {
      const before = this.seen.get(token.id);
      const now = seen(token, before);
      next.set(token.id, now);
      if (before && sameLook(before, now)) continue;
      changed.ids.add(token.id);
      changed.art.add(now.imagePath);
      if (before) changed.art.add(before.imagePath);
    }
    for (const [id, before] of this.seen) {
      if (next.has(id)) continue;
      changed.ids.add(id);
      changed.art.add(before.imagePath);
    }
    this.seen = next;
    // Records replaced by equal ones may stay: a placed token reads nothing else of them.
    if (changed.ids.size > 0) {
      this.byId = new Map(tokens.map((token) => [token.id, token]));
      this.byArt = new Map();
      for (const token of tokens) if (!this.byArt.has(token.imagePath)) this.byArt.set(token.imagePath, token);
    }
    return changed;
  }

  /** Whether every library token is the one read last with the same look: what most saves of the index find, cheaply. */
  private unchanged(tokens: readonly TokenAsset[]): boolean {
    if (tokens.length !== this.seen.size) return false;
    for (const token of tokens) {
      const before = this.seen.get(token.id);
      if (!before || before.look !== token.look || before.imagePath !== token.imagePath || before.showRing !== token.showRing) return false;
    }
    return true;
  }

  private libraryChanged(): void {
    const { ids, art } = this.readLibrary();
    if (ids.size === 0) return;
    this.advance({ all: false, touches: (token) => (token.assetId !== undefined && ids.has(token.assetId)) || art.has(token.imagePath) });
  }

  private ringsChanged(changed: ReadonlySet<string>): void {
    // What every token was resolved to before: a listener resolving a token anew must not change what the next one is told.
    const before = this.resolved;
    this.resolved = new WeakMap();
    const fellBack = this.defaultId !== null && changed.has(this.defaultId);
    const wears = (token: LookSubject): boolean => {
      const known = before.get(token);
      if (!known) return true;
      const { wanted, look: { ring } } = known;
      return (wanted !== null && changed.has(wanted)) || (ring !== null && changed.has(ring.id)) || (fellBack && wanted !== null && ring?.id !== wanted);
    };
    this.advance({ all: false, touches: wears });
  }

  private defaultChanged(): void {
    const next = this.inputs.defaultRing();
    if (next === this.defaultId) return;
    this.defaultId = next;
    this.advance(ALL);
  }

  private advance(change: Change): void {
    this.generation++;
    this.lastById = new Map();
    for (const listener of [...this.listeners]) listener(change);
  }
}
