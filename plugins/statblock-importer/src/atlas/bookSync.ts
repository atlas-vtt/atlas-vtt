import type { BookLibrary } from '../library/BookLibrary';
import type { AtlasBookNames } from './atlasBookNames';
import type { AtlasBookProvider, AtlasBooks, AtlasBookSummary, MovedBy } from './atlasBooks';
import type { AtlasSource } from './atlas';
import { agreements, applyMutation, callKey, nextStep, restAfter, seenNow, type AtlasCall, type AtlasKnown, type BookCollection, type TakenBook } from './bookSyncSteps';

/**
 * Keeps Atlas's library holding the importer's books, so the asset manager's Books tab shows them. The sync reconciles
 * the two sides one step at a time (`nextStep`): a step that calls Atlas is awaited, only what Atlas answered is
 * recorded, and the next step is decided from what holds then, so nothing read before an await is acted on after it.
 */

export interface BookSyncDeps {
  readonly library: Pick<BookLibrary, 'subscribe' | 'getSnapshot' | 'place' | 'onChoice'>;
  readonly coverPath: (sha256: string) => string;
  readonly atlas: AtlasSource;
  /** The provider as Atlas takes it, but for where Atlas says a book went, which the sync hears itself. */
  readonly provider: Omit<AtlasBookProvider, 'collectionChanged'>;
  /** Where the names Atlas lists are kept, and asked for again. */
  readonly names: Pick<AtlasBookNames, 'set' | 'onAsk'>;
}

/** One Atlas the books go to, from the importer's registration with it until it goes; one that went with a call unanswered holds up none after it. */
interface AtlasLink extends AtlasKnown {
  readonly books: AtlasBooks;
  listed: Map<string, AtlasBookSummary> | null;
  stale: boolean;
  needList: boolean;
  readonly unlisted: Set<string>;
  readonly taken: Map<string, TakenBook>;
  readonly resting: Map<string, number>;
  /** How often each resting call was refused in a row. */
  readonly refusals: Map<string, number>;
  /** The books Atlas said went somewhere while the call under way waited. */
  readonly told: Set<string>;
  /** The names were asked for while the call under way waited: a list under way may have been made before a rename. */
  relist: boolean;
  /** `listed` changed locally since `names.set` was last called. */
  namesDirty: boolean;
  /** The importer's books as the sync last heard the library change: another set is the user's change. */
  held: string;
  /** A run of steps is under way. */
  busy: boolean;
  done: Promise<void>;
  timer: number | null;
  unregister: () => void;
}

/** What Atlas answered: its books for a list, nothing for a change; or why it refused. */
type Answer = { readonly listed: readonly AtlasBookSummary[] | null } | { readonly refused: unknown };

export class BookSync {
  private link: AtlasLink | null = null;
  /**
   * What the sync knows of each book's collection in the importer, from the library's first reading on (`seenNow`).
   * Kept across Atlas's loads: a choice made while Atlas was away still counts.
   */
  private known: Map<string, BookCollection> | null = null;
  /** Non-zero while the sync itself is applying a `take` to the library, so its own update does not mark Atlas stale. */
  private taking = 0;

  constructor(private readonly deps: BookSyncDeps) {}

  /** Follows Atlas and the library; what it returns stops, for the importer's unload. */
  start(): () => void {
    const offs = [this.deps.atlas.subscribe(() => this.follow()), this.deps.library.subscribe(() => this.changed()), this.deps.library.onChoice((id) => this.chosen(id)), this.deps.names.onAsk(() => this.relist())];
    this.see();
    this.follow();
    return () => {
      for (const off of offs) off();
      this.end();
    };
  }

  /** Resolves once the sync has nothing to do but wait: for a call to rest, or a book's time to be due. */
  idle(): Promise<void> {
    return this.link?.done ?? Promise.resolve();
  }

  /**
   * Atlas came, went or came anew: the sync starts over with it, and registers the provider at once, so Atlas's Books
   * tab and its Retry show from the start. Where Atlas says a book went before its books are listed, the list is asked
   * for again (`told`).
   */
  private follow(): void {
    this.end();
    const books = this.deps.atlas.getSnapshot()?.books ?? null;
    if (!books) {
      this.deps.names.set([]);
      return;
    }
    const link: AtlasLink = {
      books, listed: null, stale: true, needList: false, unlisted: new Set(), taken: new Map(), resting: new Map(), refusals: new Map(), told: new Set(), relist: false, namesDirty: false, held: this.held(), busy: false, done: Promise.resolve(), timer: null, unregister: () => undefined,
    };
    this.link = link;
    link.unregister = books.setProvider({ ...this.deps.provider, collectionChanged: (id, collectionId, by) => this.told(link, id, collectionId, by === 'user' ? 'user' : 'atlas') });
    this.kick(link);
  }

  private end(): void {
    const { link } = this;
    if (!link) return;
    this.link = null;
    if (link.timer !== null) window.clearTimeout(link.timer);
    link.unregister();
  }

  /**
   * The library changed: Atlas's list is asked for again, and a change of the user's (a book added or forgotten, a
   * collection chosen in the importer) ends every wait; a reading's progress, or a collection taken from Atlas, does not.
   */
  private changed(): void {
    if (this.taking > 0) return;
    const before = this.known;
    this.see();
    const { link } = this;
    if (!link) return;
    if (!this.deps.library.getSnapshot().loaded && link.listed !== null) return;
    link.stale = true;
    const held = this.held();
    // A choice of the user's: a collection chosen where none was, or another one chosen over the one chosen before.
    const chose = [...this.known ?? []].some(([id, known]) => known.chosen && (!before?.get(id)?.chosen || before.get(id)?.seen !== known.seen));
    if (held !== link.held || chose) {
      link.held = held;
      link.resting.clear();
      link.refusals.clear();
    }
    this.kick(link);
  }

  /** The names Atlas gives the books are wanted as they are now (`AtlasBookNames.ask`): its list is read again. */
  private relist(): void {
    const { link } = this;
    if (!link) return;
    link.relist = true;
    link.stale = true;
    this.kick(link);
  }

  /** The user put the book in a collection in the importer: its collection is the user's latest choice, though its entry named it already. */
  private chosen(id: string): void {
    const known = this.known?.get(id);
    if (this.known && known) this.known.set(id, { ...known, chosen: true, given: null });
    const { link } = this;
    if (!link) return;
    link.stale = true;
    link.resting.clear();
    link.refusals.clear();
    this.kick(link);
  }

  private held(): string {
    return this.deps.library.getSnapshot().books.map((book) => book.sha256).join();
  }

  /**
   * Atlas says the book is in `collectionId` now. The user's move (`'user'`) reaches the importer's entry at once as the
   * user's latest choice, which a hand-in still under way cannot undo; where Atlas placed the book itself, the steps
   * decide (a choice made in the importer meanwhile stands), from a list asked for again.
   */
  private told(link: AtlasLink, id: string, collectionId: string, by: MovedBy): void {
    if (this.link !== link) return;
    const before = link.listed?.get(id);
    if (before) link.listed?.set(id, { ...before, collectionId });
    link.told.add(id);
    link.stale = true;
    if (by === 'user') {
      // Before the library's first reading the entry takes it once read, as the user's choice since.
      if (this.known?.has(id)) this.known.set(id, { seen: collectionId, chosen: true, given: null });
      void this.deps.library.place(id, collectionId);
    }
    this.kick(link);
  }

  /** Follows each book's collection in the importer as the library changes, every change heard as it happens. */
  private see(): void {
    const snapshot = this.deps.library.getSnapshot();
    if (snapshot.loaded) this.known = new Map(seenNow(snapshot, this.known));
  }

  private kick(link: AtlasLink): void {
    if (link.busy) return;
    link.busy = true;
    link.done = this.run(link);
  }

  private async run(link: AtlasLink): Promise<void> {
    try {
      while (this.link === link) {
        const now = Date.now();
        const step = nextStep(this.deps.library.getSnapshot(), link, { known: this.agreed(link), collections: this.collections(), coverPath: this.deps.coverPath, now });
        if (step.kind === 'idle') return;
        if (step.kind === 'wait') {
          this.wake(link, step.until - now);
          return;
        }
        if (step.kind === 'take') {
          // Seen before it is made, so the library's change it causes is no choice of the user's.
          this.known ??= new Map();
          this.known.set(step.id, { seen: step.collectionId, chosen: false, given: step.collectionId });
          this.taking += 1;
          try {
            void this.deps.library.place(step.id, step.collectionId);
          } finally {
            this.taking -= 1;
          }
          continue;
        }
        if (step.kind === 'handIn' && step.book.collectionId === null && !link.listed?.has(step.book.id)) this.keepPlace(step.book.id);
        link.told.clear();
        link.relist = false;
        const answer = await this.ask(link.books, step);
        if (this.link !== link) return;
        this.record(link, step, answer);
      }
    } catch (error: unknown) {
      console.error('[Atlas Books] The books could not be handed to Atlas', error);
    } finally {
      if (this.link === link && link.namesDirty && link.listed) {
        link.namesDirty = false;
        this.deps.names.set([...link.listed.values()]);
      }
      link.busy = false;
    }
  }

  /**
   * A book Atlas does not hold goes in naming no collection (Atlas has not read its collections yet, or lists not the
   * one of its entry): the importer's collection stays the one to name once Atlas lists it, as a choice of the user's.
   */
  private keepPlace(id: string): void {
    const known = this.known?.get(id);
    if (this.known && known && known.seen !== null && !known.chosen) this.known.set(id, { ...known, chosen: true });
  }

  /** Atlas's collections now; unknown before it has read them, when it lists none and names no default. */
  private collections(): ReadonlySet<string> | null {
    const tokens = this.deps.atlas.getSnapshot()?.tokens;
    return tokens && tokens.defaultCollection() !== null ? new Set(tokens.collections().map((collection) => collection.id)) : null;
  }

  /** What the sync knows of the books' collections, with the agreements Atlas's last list shows. */
  private agreed(link: AtlasLink): ReadonlyMap<string, BookCollection> {
    if (!this.known || !link.listed || link.stale || link.needList) return this.known ?? new Map<string, BookCollection>();
    const next = agreements(this.deps.library.getSnapshot(), link.listed, this.known);
    if (next !== this.known) this.known = new Map(next);
    return this.known;
  }

  private async ask(books: AtlasBooks, call: AtlasCall): Promise<Answer> {
    try {
      if (call.kind === 'list') return { listed: await books.list() };
      if (call.kind === 'handIn') await books.upsert(call.book);
      else await books.remove(call.id);
      return { listed: null };
    } catch (error: unknown) {
      return { refused: error };
    }
  }

  /** Records what Atlas answered to `call`, and nothing else. */
  private record(link: AtlasLink, call: AtlasCall, answer: Answer): void {
    const key = callKey(call);
    if ('refused' in answer) {
      const refusals = (link.refusals.get(key) ?? 0) + 1;
      link.refusals.set(key, refusals);
      link.resting.set(key, Date.now() + restAfter(refusals));
      console.error(`[Atlas Books] Atlas refused ${key}`, answer.refused);
      return;
    }
    link.refusals.delete(key);
    link.resting.delete(key);
    if (answer.listed) {
      link.listed = new Map(answer.listed.map((book) => [book.id, book]));
      link.unlisted.clear();
      link.needList = false;
      link.namesDirty = false;
      // What Atlas said while it listed may have come after the list was made: the list is asked for again.
      link.stale = link.told.size > 0 || link.relist;
      this.deps.names.set(answer.listed);
      return;
    }
    if (call.kind !== 'list') applyMutation(link, call, Date.now());
  }

  private wake(link: AtlasLink, after: number): void {
    if (link.timer !== null) window.clearTimeout(link.timer);
    link.timer = window.setTimeout(() => {
      link.timer = null;
      if (this.link === link) this.kick(link);
    }, after);
  }
}
