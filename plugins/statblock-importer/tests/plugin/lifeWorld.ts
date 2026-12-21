import { vi } from 'vitest';
import { act } from 'react';
import { booksOf } from '../../src/atlas/atlasBooks';
import { assetManagerOf, viewsOf } from '../../src/atlas/atlasViews';
import { t } from '../../src/i18n';
import type { LibraryVault } from '../../src/library/libraryVault';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import { BookStore } from '../../src/store/bookStore';
import { pdfVault } from '../library/librarySupport';
import { book } from '../scanJob/bookSaveSupport';
import { atlasWith, fiveE, memoryAdapter } from '../scanJob/scanFixtures';
import { atlasSource, PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { atlasDisk, atlasStandIn, type AtlasStandIn } from '../support/atlasApi';
import type { StandInView } from '../support/atlasStandInViews';
import { bytes, importerRig, pdfApp, pdfWorkers, PAGES, type ImporterRig } from '../support/importerRig';

// A book's life in the importer as a world a test drives step by step: the importer as `main.ts` puts it together, over
// Atlas's views that come and go with Atlas, while every await of the importer's own waits until the world answers it:
// the vault's file index, a read of a PDF to find it or draw its cover, a PDF's bytes, a worker opening it, every write
// and removal in the importer's folder, and each await of Atlas bringing a view forward.

export const LIFE_BOOKS = ['a'.repeat(64), 'b'.repeat(64)];
export const letterOf = (sha256: string): string => sha256.slice(0, 1).toUpperCase();
export const pathOf = (sha256: string): string => `Books/${letterOf(sha256)}.pdf`;

export type ParkKind = 'host' | 'pdf' | 'disk' | 'vault';

interface Park {
  readonly kind: ParkKind;
  /** For a host: the call of `overlayHost` across Atlas's loads, and which of its awaits this is. */
  readonly call?: number;
  readonly turn?: number;
  /** For a PDF: the book a worker opens. */
  readonly sha256?: string;
  readonly answer: () => void;
}

/** What answering an await set going, as the model hears it. */
export type Answered = { readonly kind: 'host'; readonly call: number; readonly turn: number } | { readonly kind: 'pdf'; readonly sha256: string } | null;

/** A panel shown or stashed over one of Atlas's tabs. */
export interface ShownPanel {
  readonly label: string;
  readonly tab: number;
  readonly stashed: boolean;
  /** The page a link turned its reader to; `null` for none. */
  readonly page: string | null;
}


export class LifeWorld {
  readonly parks: Park[] = [];
  readonly disk = atlasDisk();
  readonly source = atlasSource();
  readonly adapter = memoryAdapter();
  readonly faults: string[] = [];
  readonly workers = pdfWorkers((sha256, answer) => this.park({ kind: 'pdf', sha256, answer }));
  readonly store: BookStore;
  readonly rig: ImporterRig;
  atlas: AtlasStandIn | null = null;
  unloaded = false;
  /** How often the importer asked Atlas for a view's host, across Atlas's loads. */
  hostCalls = 0;
  private readonly tabIds = new Map<StandInView, number>();
  private nextTab = 1;
  private parking = false;
  private writesClosed = false;
  private readonly turns = new Map<number, number>();
  private stopSync: (() => void) | null = null;

  constructor() {
    const { adapter } = this;
    const parked = <A extends unknown[]>(call: (...args: A) => Promise<void>) => (...args: A): Promise<void> => (this.parking ? new Promise<void>((resolve) => { this.park({ kind: 'disk', answer: resolve }); }).then(() => call(...args)) : call(...args));
    this.store = new BookStore({ ...adapter, write: parked(adapter.write), writeBinary: parked(adapter.writeBinary), remove: parked(adapter.remove), rename: parked(adapter.rename) }, PLUGIN_DIR);
    this.watchWrites();
    const pdfs = new Map(LIFE_BOOKS.map((sha256) => [pathOf(sha256), sha256]));
    const files = pdfVault(Object.fromEntries(pdfs));
    const wait = <T>(kind: 'vault', value: () => Promise<T>): Promise<T> => new Promise<void>((resolve) => { this.park({ kind, answer: resolve }); }).then(value);
    const vault: LibraryVault = { ...files, ready: () => wait('vault', () => files.ready()), read: (path) => wait('vault', () => files.read(path)) };
    const app = pdfApp(pdfs, (path) => wait('vault', async () => bytes(pdfs.get(path) ?? '')));
    app.saveLocalStorage(PANEL_PREFS_KEY, { mode: 'floating', rect: null });
    this.rig = importerRig({ app, store: this.store, workers: this.workers, vault, atlas: this.source, stampOf: (path) => ({ path, size: 64, mtime: 1 }) });
  }

  /**
   * Book A has a draft, book B a whole reading, from an earlier session, B's PDF moved since to where the library finds it
   * by its name once the file index is whole; then the importer starts, with Atlas there.
   */
  async start(): Promise<void> {
    const [first, second] = LIFE_BOOKS;
    const pdf = (sha256: string, vaultPath: string) => ({ ...book().pdf, sha256, fileName: `${letterOf(sha256)}.pdf`, vaultPath, pageCount: PAGES, byteLength: 64 });
    if (first) await this.store.drafts.write({ ...book(), pdf: pdf(first, pathOf(first)) });
    if (second) await this.store.readings.write({ version: 1, pdf: pdf(second, `Old/${letterOf(second)}.pdf`), reader: { reader: 'scan', version: 1 }, template: 'builtin:5e-2024-monster', statblocks: [fiveE(1, 'Aboleth')], skippedPages: [], progress: { kind: 'complete' } });
    this.parking = true;
    this.stopSync = this.rig.sync.start();
    this.loadAtlas();
  }

  /** The unload is through: what it flushed is asked for; from now on any write or removal of a book's file asked for is a fault. */
  closeWrites(): void {
    this.writesClosed = true;
  }

  /**
   * Every write and removal of a book's files the importer asks for: once the unload is through, each one is a fault. A
   * change the store was asked for before goes on as one (a moved PDF's files follow it after its entry did).
   */
  private watchWrites(): void {
    const parts = { books: this.store, drafts: this.store.drafts, readings: this.store.readings, reader: this.store.readers, pdfs: this.store.pdfs, teaching: this.store.teachings, covers: this.store.covers, recognition: this.store.recognitions } as const;
    const writes = ['write', 'writeBeside', 'update', 'remove', 'seen', 'worked', 'place', 'choose', 'moved', 'forget'];
    for (const [folder, files] of Object.entries(parts)) {
      const calls = files as unknown as Record<string, unknown>;
      for (const name of writes) {
        const call = calls[name];
        if (typeof call !== 'function') continue;
        calls[name] = (...args: unknown[]): unknown => {
          if (this.writesClosed && (folder === 'books' || !/BookStore\./.test(new Error().stack ?? ''))) this.faults.push(`${folder} of a book ${name === 'remove' || name === 'forget' ? 'removed' : `written (${name})`} after the importer unloaded`);
          return Reflect.apply(call, files, args);
        };
      }
    }
  }

  private park(park: Park): void {
    this.parks.push(park);
  }

  /** An Atlas loaded on the vault with two map tabs. */
  loadAtlas(): void {
    if (this.atlas || this.unloaded) return;
    const base = this.hostCalls;
    const stand = atlasStandIn({
      disk: this.disk,
      viewTurn: (call) => new Promise<void>((resolve) => {
        const turn = (this.turns.get(base + call) ?? 0) + 1;
        this.turns.set(base + call, turn);
        this.park({ kind: 'host', call: base + call, turn, answer: resolve });
      }),
    });
    this.atlas = stand;
    stand.views.open();
    stand.views.open();
    this.nameTabs();
    const overlayHost = (): ReturnType<AtlasStandIn['api']['views']['overlayHost']> => {
      this.hostCalls += 1;
      return stand.api.views.overlayHost();
    };
    this.source.set(atlasWith({ books: booksOf(stand.api as never), views: viewsOf({ views: { overlayHost } } as never), assetManager: assetManagerOf(stand.api as never) }));
  }

  unloadAtlas(): void {
    const gone = this.atlas;
    if (!gone) return;
    this.atlas = null;
    gone.unload();
    this.source.set(null);
  }

  /** The importer unloads, as its plugin's `onunload` takes it down. */
  unload(): void {
    if (this.unloaded) return;
    this.unloaded = true;
    this.rig.importer.bookOverlay.closeAll();
    this.stopSync?.();
    void this.rig.library.dispose(this.rig.sessions.dispose());
  }

  /** Atlas's tabs get ids in the order they open, as the model gives them. */
  nameTabs(): void {
    for (const tab of this.atlas?.views.tabs() ?? []) if (!this.tabIds.has(tab)) this.tabIds.set(tab, this.nextTab++);
  }

  tab(at: number): StandInView | null {
    const tabs = this.atlas?.views.tabs() ?? [];
    return tabs[at % Math.max(1, tabs.length)] ?? null;
  }

  tabId(view: StandInView | null): number | null {
    return view ? this.tabIds.get(view) ?? null : null;
  }

  /** Answers the `at`-th await of `kind` waiting (of any kind where none of it waits); what it was, for the model. */
  answer(kind: ParkKind, at: number): Answered {
    const of = this.parks.filter((park) => park.kind === kind);
    const from = of.length > 0 ? of : this.parks;
    const park = from[at % Math.max(1, from.length)];
    if (!park) return null;
    this.parks.splice(this.parks.indexOf(park), 1);
    park.answer();
    if (park.kind === 'host' && park.call !== undefined && park.turn !== undefined) return { kind: 'host', call: park.call, turn: park.turn };
    return park.kind === 'pdf' && park.sha256 ? { kind: 'pdf', sha256: park.sha256 } : null;
  }

  /** The panels shown or stashed; one leaving keeps its last look but its opacity until its exit ends. */
  panels(): ShownPanel[] {
    const frames = [...document.querySelectorAll<HTMLElement>('.asi-panel')].filter((frame) => frame.dataset.place === 'stashed' || frame.style.opacity !== '0');
    return frames.map((frame) => {
      const leaf = frame.closest('.workspace-leaf');
      const view = this.atlas?.views.tabs().find((each) => each.leaf === leaf) ?? null;
      return { label: frame.getAttribute('aria-label') ?? '', tab: this.tabId(view) ?? -1, stashed: frame.dataset.place === 'stashed', page: frame.querySelector<HTMLElement>('.where')?.dataset.page ?? null };
    });
  }

  /**
   * Presses Stash, or the close button, on the shown panel of the book, as a user tells it by its name (which starts
   * with the book's letter): whether it was there; `unknown` where a panel shows without a name (a book opened anew
   * whose entry is not made yet), which the user cannot tell apart, and nothing is pressed.
   */
  press(sha256: string, name: 'stash' | 'close'): boolean | 'unknown' {
    const shown = [...document.querySelectorAll<HTMLElement>('.asi-panel')].filter((each) => each.dataset.place !== 'stashed' && each.style.opacity !== '0');
    const frame = shown.find((each) => (each.getAttribute('aria-label') ?? '').startsWith(letterOf(sha256)));
    if (!frame && shown.some((each) => each.getAttribute('aria-label') === t('shell.tabTitleEmpty'))) return 'unknown';
    const target = name === 'close' ? frame?.querySelector<HTMLButtonElement>('.asi-panel__close') : frame?.querySelector<HTMLButtonElement>(`button[aria-label="${t('panel.stashKey', { key: 'M' })}"]`);
    target?.click();
    return target !== undefined && target !== null;
  }

  /** Answers every await, Atlas's views last and oldest first, until nothing waits; the awaits of Atlas's views it answered, in order. */
  async answerAll(): Promise<{ call: number; turn: number }[]> {
    const hosts: { call: number; turn: number }[] = [];
    for (let round = 0; round < 400 && this.parks.length > 0; round++) {
      await act(async () => {
        const next = this.parks.find((park) => park.kind !== 'host') ?? this.parks[0];
        if (next) {
          this.parks.splice(this.parks.indexOf(next), 1);
          next.answer();
          if (next.kind === 'host' && next.call !== undefined && next.turn !== undefined) hosts.push({ call: next.call, turn: next.turn });
        }
        await settle();
      });
      this.nameTabs();
    }
    return hosts;
  }
}

/** Awaits what Atlas does for the user, letting the test's clock run 1 ms at a time meanwhile, as Atlas's own awaits need. */
export async function done<T>(promise: Promise<T>): Promise<T> {
  let settled = false;
  const watched = promise.finally(() => { settled = true; });
  for (let tick = 0; tick < 200 && !settled; tick++) await vi.advanceTimersByTimeAsync(1);
  return watched;
}

/** Lets what a step set going run: Atlas's answers come a task later, and a panel's exit is a frame; 2 ms of the test's clock pass. */
export const settle = (): Promise<void> => vi.advanceTimersByTimeAsync(2).then(() => undefined);
