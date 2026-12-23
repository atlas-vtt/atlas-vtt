import { builtInRingPicture, IRON_RING_ID } from '../../tokenLooks/builtInRings';
import type { LookSubject } from '../../tokenLooks/lookSource';
import { resolveShownLook, wantedRing } from '../../tokenLooks/resolveLook';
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
  readonly library: TokenAsset | null;
}

type Change = LookChange<LookSubject>;

const ALL: Change = { all: true, touches: () => true };

/** What of a library token its placed tokens' looks depend on. */
const lookKey = (token: TokenAsset): string => JSON.stringify([token.imagePath, token.look ?? null, token.showRing ?? null]);

const sameOwn = (a: LookSubject, b: LookSubject): boolean => a.look === b.look && a.ringColor === b.ringColor && a.showRing === b.showRing;

/**
 * The look of every token on the GM's side (`LookSource`): its own changes over its library token's
 * look over the default ring, the rings as the ring library holds them. Asked while drawing, it answers
 * from what it worked out last for that token as long as nothing it depends on changed, and tells
 * which tokens to draw again when something did.
 */
export class TokenLookResolver implements LookSource<LookSubject> {
  private generation = 0;
  private readonly resolved = new WeakMap<LookSubject, Resolved>();
  private lastById = new Map<string, Resolved>();
  private byId = new Map<string, TokenAsset>();
  private byArt = new Map<string, TokenAsset>();
  private keys = new Map<string, string>();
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
    return picture.kind === 'built-in' ? builtInRingPicture(picture.ringId) : this.inputs.vaultUrl(picture.path);
  }

  onChange(listener: (change: Change) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.listeners.clear();
  }

  /** The library token a placed one follows (`libraryTokenOf`): the one it names, else the first that shows its art. */
  private libraryTokenOf(token: LookSubject): TokenAsset | null {
    return (token.assetId !== undefined ? this.byId.get(token.assetId) : undefined) ?? this.byArt.get(token.imagePath) ?? null;
  }

  private readLibrary(): { ids: Set<string>; art: Set<string> } {
    const tokens = this.inputs.libraryTokens();
    const keys = new Map(tokens.map((token) => [token.id, lookKey(token)]));
    const changed = { ids: new Set<string>(), art: new Set<string>() };
    for (const id of new Set([...keys.keys(), ...this.keys.keys()])) {
      if (keys.get(id) === this.keys.get(id)) continue;
      changed.ids.add(id);
      for (const token of [this.byId.get(id), tokens.find((candidate) => candidate.id === id)]) if (token) changed.art.add(token.imagePath);
    }
    this.keys = keys;
    this.byId = new Map(tokens.map((token) => [token.id, token]));
    this.byArt = new Map();
    for (const token of tokens) if (!this.byArt.has(token.imagePath)) this.byArt.set(token.imagePath, token);
    return changed;
  }

  private libraryChanged(): void {
    const { ids, art } = this.readLibrary();
    if (ids.size === 0) return;
    this.advance({ all: false, touches: (token) => (token.assetId !== undefined && ids.has(token.assetId)) || art.has(token.imagePath) });
  }

  private ringsChanged(changed: ReadonlySet<string>): void {
    const wears = (token: LookSubject): boolean => {
      const known = this.resolved.get(token);
      return !known || (known.wanted !== null && changed.has(known.wanted)) || (known.look.ring !== null && changed.has(known.look.ring.id));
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
