/**
 * What the events say of each book's life, written apart from the importer: whether it exists, whether a panel shows it,
 * over which tab, stashed or not, at which page, and under which of Atlas's names. Where the events alone cannot say
 * (when a PDF opened anew finishes and shows its book, or whether a reader had taken a link's place before its panel
 * moved), the model keeps every state the events allow: several branches, and several pages within one.
 */

/** A page a link asked for; `null`: none. */
export type Page = number | null;

export interface PanelModel {
  readonly tab: number;
  readonly stashed: boolean;
  /** The page its reader may show: the last place handed to it, each one it may be. */
  readonly pages: readonly Page[];
}

interface BookModel {
  exists: boolean;
  /** The user's own name for it in Atlas, each one it may be; `null`: its own. */
  custom: (string | null)[];
  /** The place the last link asked for that no page took, each one it may be; `[null]`: none. */
  asked: Page[];
  /** The call of Atlas's views its latest show waits for. */
  waiting: number | null;
  panel: PanelModel | null;
  /** The PDFs opened anew that show their book once they opened: how many wait for their PDF, how many may show from now on. */
  deferred: { waiting: number; ready: number };
  /** A worker opened its PDF: from then on its reader may have mounted and taken what its inbox held. */
  opened: boolean;
}

interface HostCall {
  readonly n: number;
  readonly book: number;
  readonly gen: number;
  /** The tab Atlas brings forward; `null`: a start page it opens at its first await. */
  tab: number | null;
  /** Its awaits: one more where it opens a start page. */
  readonly turns: number;
}

export interface LifeState {
  /** Which load of Atlas is the current one. */
  gen: number;
  atlas: boolean;
  tabs: { readonly id: number; readonly kind: 'map' | 'start' }[];
  active: number | null;
  nextTab: number;
  unloaded: boolean;
  books: BookModel[];
  calls: HostCall[];
  /** How often the importer asked Atlas for a view's host. */
  count: number;
}

export function initialState(books: number): LifeState {
  const state: LifeState = { gen: 0, atlas: false, tabs: [], active: null, nextTab: 1, unloaded: false, calls: [], count: 0, books: [] };
  for (let at = 0; at < books; at++) state.books.push({ exists: true, custom: [null], asked: [null], waiting: null, panel: null, deferred: { waiting: 0, ready: 0 }, opened: false });
  return atlasBack(state);
}

export const clone = (state: LifeState): LifeState => structuredClone(state);

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

/** What the inbox of the book's panel may still hold as it goes: its last place, unless its reader mounted and took it. */
function untaken(book: BookModel): Page[] {
  if (!book.panel) return [null];
  return unique(book.opened ? [...book.panel.pages, null] : book.panel.pages);
}

/** The book's panel goes with its view, the importer or Atlas: a place its page had not taken is kept for the next page. */
function gone(book: BookModel): void {
  if (!book.panel) return;
  if (book.asked.every((place) => place === null)) book.asked = untaken(book);
  book.panel = null;
}

export function show(state: LifeState, at: number, page: Page): void {
  const book = state.books[at];
  if (!book || state.unloaded || !state.atlas || !book.exists) return;
  if (page !== null) book.asked = [page];
  const active = state.tabs.find((tab) => tab.id === state.active);
  const tab = active ?? state.tabs.find((each) => each.kind === 'map') ?? state.tabs.find((each) => each.kind === 'start') ?? null;
  state.count += 1;
  state.calls.push({ n: state.count, book: at, gen: state.gen, tab: tab?.id ?? null, turns: tab ? 2 : 3 });
  book.waiting = state.count;
}

/** Closed by the importer, by its panel's button or by a forget: whatever of it waits ends, and what a link asked for goes. */
export function close(state: LifeState, at: number): void {
  const book = state.books[at];
  if (!book) return;
  book.waiting = null;
  book.panel = null;
  book.asked = [null];
}

export function stash(state: LifeState, at: number): void {
  const book = state.books[at];
  if (book?.panel) book.panel = { ...book.panel, stashed: true };
}

/** Forgotten: by the importer (`byAtlas` false), Atlas's name for it may outlive it, since Atlas may not have taken it out before it came back. */
export function forget(state: LifeState, at: number, byAtlas: boolean): void {
  const book = state.books[at];
  if (!book) return;
  close(state, at);
  book.exists = false;
  book.deferred = { waiting: 0, ready: 0 };
  book.custom = byAtlas ? [null] : unique([...book.custom, null]);
}

/** The user opened the book's PDF anew, from the vault or onto Atlas's Books tab: it exists, and shows once it opened. */
export function openAnew(state: LifeState, at: number): void {
  const book = state.books[at];
  if (!book || state.unloaded || !state.atlas) return;
  // A book whose PDF a worker opened may have its job already: then it shows without waiting for another.
  if (book.exists && book.opened) book.deferred.ready += 1;
  else book.deferred.waiting += 1;
  book.exists = true;
}

/** The user added the book's PDF on Atlas's Books tab: it exists, and is not opened. */
export function added(state: LifeState, at: number): void {
  const book = state.books[at];
  if (book && !state.unloaded && state.atlas) book.exists = true;
}

export function renamed(state: LifeState, at: number, name: string): void {
  const book = state.books[at];
  if (book) book.custom = [name];
}

export function pdfOpened(state: LifeState, at: number): void {
  const book = state.books[at];
  if (!book) return;
  book.opened = true;
  if (book.deferred.waiting === 0) return;
  book.deferred.waiting -= 1;
  book.deferred.ready += 1;
}

/** A book opened anew shows now; without Atlas its show only says so. */
export function fire(state: LifeState, at: number): void {
  const book = state.books[at];
  if (!book || book.deferred.ready === 0) return;
  book.deferred.ready -= 1;
  show(state, at, null);
}

export function activate(state: LifeState, tab: number): void {
  if (state.tabs.some((each) => each.id === tab)) state.active = tab;
}

export function closeTab(state: LifeState, tab: number): void {
  if (!state.tabs.some((each) => each.id === tab)) return;
  state.tabs = state.tabs.filter((each) => each.id !== tab);
  if (state.active === tab) state.active = null;
  for (const book of state.books) if (book.panel?.tab === tab) gone(book);
}

export function openTab(state: LifeState, kind: 'map' | 'start' = 'map'): number {
  const id = state.nextTab++;
  state.tabs.push({ id, kind });
  state.active = id;
  return id;
}

export function atlasGone(state: LifeState): void {
  if (!state.atlas) return;
  state.atlas = false;
  state.gen += 1;
  for (const book of state.books) gone(book);
  state.tabs = [];
  state.active = null;
}

export function atlasBack(state: LifeState): LifeState {
  if (state.atlas || state.unloaded) return state;
  state.atlas = true;
  openTab(state);
  openTab(state);
  return state;
}

export function unload(state: LifeState): void {
  if (state.unloaded) return;
  state.unloaded = true;
  for (const book of state.books) {
    book.panel = null;
    book.waiting = null;
    book.asked = [null];
    book.deferred = { waiting: 0, ready: 0 };
  }
}

/**
 * One await of call `n` answered. Atlas opens a start page at the first await of a call that found no tab; past its
 * last await, or past any once Atlas went, the call is answered: Atlas makes its tab the active one, and the book's
 * latest show mounts its page there (or shows the panel it has there), a show that never mounted leaving nothing behind.
 */
export function hostTurn(state: LifeState, n: number, turn: number): boolean {
  const call = state.calls.find((each) => each.n === n);
  if (!call) return false;
  const last = turn >= call.turns;
  if (call.gen === state.gen && state.atlas && call.tab === null && turn === 1) call.tab = openTab(state, 'start');
  if (call.gen !== state.gen || !state.atlas) return settle(state, call, null) || true;
  if (!last) return true;
  const open = state.tabs.some((each) => each.id === call.tab);
  if (open && call.tab !== null) state.active = call.tab;
  settle(state, call, open && !state.unloaded ? call.tab : null);
  return true;
}

function settle(state: LifeState, call: HostCall, tab: number | null): false {
  state.calls = state.calls.filter((each) => each !== call);
  const book = state.books[call.book];
  if (!book || book.waiting !== call.n) return false;
  book.waiting = null;
  if (tab === null) {
    book.asked = [null];
    return false;
  }
  const asked = book.asked;
  book.asked = [null];
  if (book.panel?.tab === tab) {
    const before = book.panel.pages;
    book.panel = { tab, stashed: false, pages: unique(asked.flatMap((place) => (place === null ? before : [place]))) };
    return false;
  }
  const carried = untaken(book);
  book.panel = { tab, stashed: false, pages: unique(asked.flatMap((place) => (place === null ? carried : [place]))) };
  return false;
}

/** The books opened anew that may show now, once for each opening. */
export function ready(state: LifeState): number[] {
  return state.books.flatMap((book, at) => Array.from({ length: book.deferred.ready }, () => at));
}

/** Every order in which some of `books` (each once for each time it is there) may come, none included. */
export function orders(books: readonly number[]): number[][] {
  const found = new Map<string, number[]>([['', []]]);
  const grow = (taken: number[], left: readonly number[]): void => {
    for (const [index, book] of left.entries()) {
      const next = [...taken, book];
      if (found.has(next.join())) continue;
      found.set(next.join(), next);
      grow(next, [...left.slice(0, index), ...left.slice(index + 1)]);
    }
  };
  grow([], books);
  return [...found.values()];
}

/** The labels a book's panel may carry once Atlas's names were last listed: Atlas's name for it, else its title. */
export function labels(state: LifeState, at: number, title: string): string[] {
  const book = state.books[at];
  if (!book || !state.atlas) return [title];
  return unique(book.custom.map((name) => name ?? title));
}
