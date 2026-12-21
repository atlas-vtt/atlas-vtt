/**
 * What the user's acts and Atlas's own say of each book, written apart from the importer: whether the importer holds it,
 * and the collections it was put in, in order, Atlas's first place for it at the start. The book belongs in the last of
 * them that is still a collection (renamed ones followed by their new name), else in the default one. A place may allow
 * more than one collection: Atlas's place at the start, once Atlas lost its books, may or may not have reached the
 * importer's entry before.
 */

interface ModelBook {
  held: boolean;
  /** How often the book was forgotten. */
  life: number;
  places: string[][];
  /** The importer's own place at the start, where Atlas's stood over it: what the importer hands in once Atlas lost its books. */
  under?: string;
}

export class SyncModel {
  private readonly books = new Map<string, ModelBook>();
  /** The places a forgotten book had: Atlas may still hold its card in one of them, the sync not having taken it out yet when the book comes back. */
  private readonly ghosts = new Map<string, string[]>();

  constructor(private readonly defaultId: string) {}

  /** What each side held from an earlier session: where both held it, Atlas's place stands. */
  had(sha256: string, here: string | null | 'none', there: string | null): void {
    const held = here !== 'none';
    const under = here === 'none' ? undefined : here ?? this.defaultId;
    this.books.set(sha256, !held ? { held, life: 0, places: [] } : there !== null ? { held, life: 0, places: [[there]], ...(under !== undefined && { under }) } : { held, life: 0, places: here !== null ? [[here]] : [] });
  }

  holds(sha256: string): boolean {
    return this.books.get(sha256)?.held ?? false;
  }

  /**
   * Where a book the importer did not hold stands once it comes back: in Atlas's place where Atlas has it, or in a place
   * of its card Atlas has not taken out yet; else (that card being one the sync takes out) new, in the default collection.
   */
  private comeBack(sha256: string, atlasPlace: string | null): string[][] {
    const places = [...new Set([...(atlasPlace === null ? [] : [atlasPlace]), ...this.ghosts.get(sha256) ?? []])];
    return places.length === 0 ? [] : [[...places, this.defaultId]];
  }

  /** The user opened the book's PDF: a book the importer did not hold is new. */
  opened(sha256: string, atlasPlace: string | null): void {
    if (this.holds(sha256)) return;
    this.books.set(sha256, { held: true, life: this.lifeOf(sha256), places: this.comeBack(sha256, atlasPlace) });
  }

  /** The user added the book to a collection: one held moved there, or a new book there. */
  added(sha256: string, collectionId: string, atlasPlace: string | null): void {
    const known = this.books.get(sha256);
    if (known?.held) known.places.push([collectionId]);
    else this.books.set(sha256, { held: true, life: this.lifeOf(sha256), places: [...this.comeBack(sha256, atlasPlace), [collectionId]] });
  }

  /** The user chose a collection for the book, in the importer or in Atlas. */
  chose(sha256: string, collectionId: string): void {
    const known = this.books.get(sha256);
    if (known?.held) known.places.push([collectionId]);
  }

  private lifeOf(sha256: string): number {
    return this.books.get(sha256)?.life ?? 0;
  }

  /**
   * The user's add to a collection, asked for at `mark`, is done; one forgotten since was not added. A move in Atlas
   * that landed while the add awaited its disk write or sync may have landed after the add placed the book.
   */
  addedSince(sha256: string, collectionId: string, atlasPlace: string | null, mark: { readonly life: number; readonly places: number }): void {
    if (this.lifeOf(sha256) !== mark.life) return;
    const known = this.books.get(sha256);
    if (known?.held) {
      const between = known.places.slice(mark.places);
      known.places.push([...new Set([collectionId, ...between.flat()])]);
    } else {
      this.added(sha256, collectionId, atlasPlace);
    }
  }

  /** Where the book's places stand now, for a move in Atlas that lands later (`movedSince`). */
  mark(sha256: string): { readonly life: number; readonly places: number } {
    return { life: this.lifeOf(sha256), places: this.books.get(sha256)?.places.length ?? 0 };
  }

  /**
   * The user's move in Atlas, asked for at `mark`, landed: the user's latest choice, unless the user chose in the
   * importer meanwhile, which may have reached Atlas first or last.
   */
  movedSince(sha256: string, collectionId: string, mark: { readonly life: number; readonly places: number }): void {
    const known = this.books.get(sha256);
    if (!known?.held) return;
    const between = known.life === mark.life ? known.places.slice(mark.places) : known.places;
    known.places.push([...new Set([collectionId, ...between.flat()])]);
  }

  /** Atlas placed the book itself (its collection went while no provider was registered). */
  placed(sha256: string, collectionId: string): void {
    this.chose(sha256, collectionId);
  }

  forgot(sha256: string): void {
    const known = this.books.get(sha256);
    if (known?.held) this.ghosts.set(sha256, [...new Set([...this.ghosts.get(sha256) ?? [], ...known.places.flat()])]);
    this.books.set(sha256, { held: false, life: this.lifeOf(sha256) + 1, places: [] });
  }

  /** A collection's folder was renamed: Atlas finds the books it held there by the collection's uid. */
  renamed(from: string, to: string, heldThere: readonly string[]): void {
    for (const sha256 of heldThere) {
      const known = this.books.get(sha256);
      if (known?.held) known.places = known.places.map((place) => place.map((each) => (each === from ? to : each)));
    }
  }

  /** Atlas's books file lost every book: Atlas's place at the start may have reached the importer's entry, or not. */
  lost(): void {
    for (const known of this.books.values()) {
      const [first] = known.places;
      if (known.under !== undefined && first) first.push(known.under);
      delete known.under;
    }
  }

  /**
   * The collections the book may be in, given the collections there are now: each place it may have, where that is a
   * collection still; else the place before (the place never reached Atlas) or the default one (Atlas had it there and
   * placed it anew once that collection went).
   */
  expected(sha256: string, exists: (collectionId: string) => boolean): readonly string[] {
    const places = this.books.get(sha256)?.places ?? [];
    const outcomes = (at: number): string[] => (at < 0 ? [this.defaultId] : (places[at] ?? []).flatMap((place) => (exists(place) ? [place] : [...outcomes(at - 1), this.defaultId])));
    return [...new Set(outcomes(places.length - 1))];
  }
}
