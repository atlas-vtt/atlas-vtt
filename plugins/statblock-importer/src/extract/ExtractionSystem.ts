import type { StoreApi } from 'zustand/vanilla';
import type { AtlasSource } from '../atlas/atlas';
import type { BookReading } from '../scanJob/reading/bookReading';
import type { ReadInto } from '../scanJob/reading/statblockReader';
import type { ScanBook } from '../scanJob/book/ScanBook';
import { keyCounts, rankTemplates, type FitTemplate } from '../scanJob/templateFit';
import { bookTemplateOf, openingMode, readInto, sameChoice, type ReadingSources, type SystemChoice, type SystemMemory } from './bookSystem';
import { bookStatblocks, type ExtractionState } from './extractionState';
import { importCollection } from './importCollection';

/**
 * The game system an Extraction reads its Book for, and the templates read for it: the user's choice, what the text
 * reader reads into for it, and how the vault's templates fit the Book's statblocks.
 */

export interface ExtractionSystemDeps {
  readonly store: StoreApi<ExtractionState>;
  readonly atlas: AtlasSource;
  /** The game system chosen for the Book, kept by its entry. */
  readonly system: SystemMemory;
  readonly reading: Pick<BookReading, 'template'>;
  /** The collection the Book is in, as its entry keeps it; `null` for none known. */
  readonly bookCollection: () => string | null;
  readonly book: Pick<ScanBook, 'edit' | 'refit'>;
  /** A Book its text reader read is read again for another game system, its boxes and changed values kept. */
  readonly readsAgain: () => boolean;
  /** Reads the Book again through what it was taught; `settle` hears whether the reading was laid over the Draft. */
  readonly readAgain: (settle?: (laid: boolean) => void) => void;
  readonly disposed: () => boolean;
}

export class ExtractionSystem {
  /**
   * The game system the text reader reads into: the user's choice, kept by `system` once the Book was read for it
   * (a Book read again for another system keeps the one before until that reading is laid over the Draft); `null` for a
   * Book read before the choice, whose reading ranked every template.
   */
  private readFor: SystemChoice | null;

  constructor(private readonly deps: ExtractionSystemDeps) {
    this.readFor = deps.system.chosen() ?? null;
  }

  /** The template the Book is read into for the system chosen, else `fallback`. */
  templateOf(fallback: string | null): string | null {
    return bookTemplateOf(this.readFor, this.sources(), fallback);
  }

  /**
   * The Book is read for another game system: a Book its text reader read is read again, through what its boxes and
   * answers taught, and laid over the Draft with the user's work kept, for one of Atlas's systems with the templates the
   * reading takes for each kind; one of scanned pages only takes the template, since its reading knows no template.
   */
  chooseSystem(choice: SystemChoice): void {
    const { draft } = this.deps.store.getState();
    if (this.deps.disposed() || !draft || sameChoice(choice, this.readFor ?? undefined)) return;
    const again = this.deps.readsAgain();
    this.readFor = choice;
    if (again && choice.kind === 'system' && this.into() !== null) {
      this.deps.readAgain((laid) => this.settle(choice, laid));
      return;
    }
    this.choose(choice);
    const templateId = bookTemplateOf(choice, this.sources(), draft.templateId);
    this.deps.book.edit({ type: 'chooseSystem', templateId, createMode: openingMode(templateId) });
    if (again) this.deps.readAgain();
  }

  /** Keeps `choice` as the Book's game system, and as the one the next Book is offered first. */
  choose(choice: SystemChoice): void {
    this.readFor = choice;
    this.deps.store.setState({ templateId: this.templateOf(this.deps.reading.template) });
    this.deps.system.choose(choice);
  }

  /** The templates the Book is read into for the system chosen. */
  into(sources = this.sources()): ReadInto {
    return readInto(this.readFor, sources);
  }

  /** What the Book's templates are worked out from: Atlas's systems and the collection the Book imports into, as they are now, and the templates read last. */
  sources(): ReadingSources {
    const { draft, templates } = this.deps.store.getState();
    const atlas = this.deps.atlas.getSnapshot();
    const systemId = this.readFor?.kind === 'system' ? this.readFor.systemId : null;
    return { systems: atlas?.systems?.() ?? null, collection: importCollection(atlas?.tokens ?? null, draft?.collectionId ?? this.deps.bookCollection(), systemId), templates };
  }

  /** Reads the templates again and fits them: templates made or changed since count. */
  async refreshTemplates(): Promise<void> {
    const templates = await this.deps.atlas.templates();
    if (this.deps.disposed()) return;
    this.fit(templates);
  }

  /** Ranks `templates` for the statblocks of the book's template, and works out the template the notes name again. */
  fit(templates: readonly FitTemplate[]): void {
    const fits = rankTemplates(keyCounts(bookStatblocks(this.deps.store.getState())), templates, this.deps.reading.template ?? this.deps.store.getState().draft?.templateId ?? null);
    this.deps.store.setState({ templates, fits });
    this.deps.book.refit();
  }

  /** Fits the templates read last to the statblocks as they are now. */
  refit(): void {
    const { templates } = this.deps.store.getState();
    if (templates) this.fit(templates);
  }

  /** The Book read again for `choice` was laid over the Draft, or failed: the choice is kept, or the one before stands again. */
  private settle(choice: SystemChoice, laid: boolean): void {
    if (this.deps.disposed() || !sameChoice(choice, this.readFor ?? undefined)) return;
    if (laid) this.choose(choice);
    else this.readFor = this.deps.system.chosen() ?? null;
  }
}
