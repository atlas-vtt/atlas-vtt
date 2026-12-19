import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PROVIDER_ID } from '../../src/atlas/bookProvider';
import { described, seeded } from '../support/seeded';
import { BOOKS, COVERS, flush, SyncWorld, titleOf } from './syncWorld';

// The book sync, driven through orders of events a seeded generator makes: the user on either side, Atlas coming,
// going, losing its books, failing its calls, reading its collections late, renaming and deleting them, each event
// landing between any two awaits of Atlas, whose waiting calls answer in any order, a gone Atlas's last. Once the events
// stop and the failures clear, the sync runs until it has nothing left to do, and both sides must agree with what the
// events say (`SyncModel`). A failure prints its seed and its events; `replay(seed)` runs them again.

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  // Atlas failing a call is part of the world: the sync logs it.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A step of the world: an event of the user, of Atlas or of time, or the answer of one of Atlas's awaits. */
export type Step =
  | { readonly kind: 'start' | 'load' | 'atlas' | 'lost' | 'readsFail' | 'readsWork' | 'writesFail' | 'writesWork' }
  | { readonly kind: 'unload'; readonly silent: boolean }
  | { readonly kind: 'answer'; readonly at: number }
  | { readonly kind: 'wait'; readonly ms: number }
  | { readonly kind: 'open' | 'forgetHere' | 'forgetThere' | 'touch' | 'renameBook'; readonly book: number }
  | { readonly kind: 'drop' | 'choose' | 'move'; readonly book: number; readonly collection: number }
  | { readonly kind: 'delete' | 'rename'; readonly collection: number }
  /** Before anything: what each side held of a book from an earlier session, `null` for none. */
  | { readonly kind: 'had'; readonly book: number; readonly here: string | null | 'none'; readonly there: string | null; readonly foreign: boolean };

/** The events of `seed`: what each side held before, then the rest in any order. */
export function eventsOf(seed: number, count = 40): Step[] {
  const pick = seeded(seed);
  const of = <T>(values: readonly T[]): T => values[pick(values.length)] as T;
  // A book only Atlas holds may be one an earlier build of the importer handed in under another provider's id, which no sync takes out.
  const steps: Step[] = BOOKS.map((_, book) => {
    const here = of([null, 'none', 'c1', 'c2', 'c3']);
    const there = of([null, 'c1', 'c2', 'c3']);
    return { kind: 'had', book, here, there, foreign: here === 'none' && there !== null && pick(2) === 0 };
  });
  for (let index = 0; index < count; index++) {
    const roll = pick(100);
    const book = pick(BOOKS.length);
    const collection = pick(4);
    if (roll < 28) steps.push({ kind: 'answer', at: pick(6) });
    else if (roll < 36) steps.push({ kind: of(['start', 'start', 'load', 'load', 'load', 'atlas', 'lost'] as const) });
    else if (roll < 38) steps.push({ kind: 'unload', silent: pick(2) === 0 });
    else if (roll < 40) steps.push({ kind: of(['readsFail', 'readsWork', 'writesFail', 'writesWork'] as const) });
    else if (roll < 44) steps.push({ kind: 'wait', ms: 1_000 * (1 + pick(8)) });
    else if (roll < 50) steps.push({ kind: 'open', book });
    else if (roll < 55) steps.push({ kind: 'drop', book, collection });
    else if (roll < 65) steps.push({ kind: 'choose', book, collection });
    else if (roll < 76) steps.push({ kind: 'move', book, collection });
    else if (roll < 80) steps.push({ kind: 'forgetHere', book });
    else if (roll < 84) steps.push({ kind: 'forgetThere', book });
    else if (roll < 88) steps.push({ kind: 'touch', book });
    else if (roll < 91) steps.push({ kind: 'renameBook', book });
    else if (roll < 95) steps.push({ kind: 'rename', collection });
    else steps.push({ kind: 'delete', collection });
  }
  return steps;
}

async function apply(world: SyncWorld, step: Step): Promise<void> {
  const book = 'book' in step ? BOOKS[step.book] ?? '' : '';
  const collections = world.collections();
  const collection = 'collection' in step ? collections[step.collection % collections.length] ?? '' : '';
  switch (step.kind) {
    case 'had': await world.had(book, step.here, step.there, step.foreign); break;
    case 'start': world.started ??= world.rig.sync.start(); break;
    case 'load': world.loadFolder(); break;
    case 'atlas':
    case 'lost':
      // A books file is lost only while no Atlas still writes it: a write under way of one that went would bring it back.
      if (world.atlas || (step.kind === 'lost' && world.waiting.length + world.late.length > 0)) break;
      if (step.kind === 'lost') {
        for (const held of [world.disk.books.held, world.disk.books.custom, world.disk.books.modified, world.disk.books.uids]) held.clear();
        world.model.lost();
      }
      world.loadAtlas();
      break;
    case 'unload': world.unloadAtlas(step.silent); break;
    case 'answer': world.answer(step.at); break;
    case 'wait': await vi.advanceTimersByTimeAsync(step.ms); break;
    case 'readsFail': world.atlas?.books.failReads(true); break;
    case 'readsWork': world.atlas?.books.failReads(false); break;
    case 'writesFail': world.atlas?.books.failWrites(true); break;
    case 'writesWork': world.atlas?.books.failWrites(false); break;
    case 'open': world.openPdf(book); break;
    case 'drop': world.drop(book, collection); break;
    case 'choose': world.choose(book, collection); break;
    case 'move': world.move(book, collection); break;
    case 'forgetHere': world.forgetHere(book); break;
    case 'forgetThere': world.forgetThere(book); break;
    case 'touch': world.touch(book); break;
    case 'renameBook': world.renameBook(book, `${titleOf(book)} (mine)`); break;
    case 'rename': world.renameCollection(collection, `${collection}x`); break;
    case 'delete': world.deleteCollection(collection); break;
  }
  await flush();
  // Atlas shows the Books tab, and its Retry, only with a provider: one is registered as soon as the sync follows an Atlas.
  if (world.started && world.atlas && !world.atlas.books.provider()) world.faults.push(`no provider is registered after ${Object.values(step).join(':')}`);
}

/**
 * At most this many calls of Atlas once the events stopped: a few lists, and for each book a hand-in naming no
 * collection while Atlas's are unread, one naming its own, one of its time and one of its cover drawn meanwhile, or a
 * take-out, each with the list after it.
 */
const CALLS_AFTER = 4 + 8 * BOOKS.length;

/** How Atlas answers its waiting calls once the events stop: oldest first, newest first, or in any order; a gone Atlas's always last. */
type Order = 'oldest' | 'newest' | 'any';

/** Runs the sync until it waits for nothing; the calls it made, `null` where it never comes to rest. */
async function rest(world: SyncWorld, order: Order, pick: (below: number) => number): Promise<number | null> {
  const before = world.calls;
  for (let round = 0; round < 400; round++) {
    await flush();
    if (world.waiting.length > 0) world.answer(order === 'oldest' ? 0 : order === 'newest' ? world.waiting.length - 1 : pick(world.waiting.length));
    else if (vi.getTimerCount() > 0) await vi.advanceTimersToNextTimerAsync();
    // A gone Atlas answers last, once the one there now has nothing left to answer.
    else if (world.late.length > 0) world.late.shift()?.answer();
    else return world.calls - before;
  }
  return null;
}

/**
 * The events stop and the failures clear: the importer and an Atlas run, and the sync rests. Nothing else changes, so
 * what the sync left for later must still be done.
 */
async function settle(world: SyncWorld, seed: number): Promise<number | null> {
  await apply(world, { kind: 'start' });
  await apply(world, { kind: 'load' });
  world.atlas?.books.failReads(false);
  world.atlas?.books.failWrites(false);
  world.loadAtlas();
  const pick = seeded(seed * 7919);
  const order = (['oldest', 'newest', 'any'] as const)[pick(3)] ?? 'any';
  await flush();
  return rest(world, order, pick);
}

/** What must hold once the sync has rested; each broken rule, in words. */
function broken(world: SyncWorld, callsAfter: number | null): string[] {
  const atlas = world.atlas;
  if (callsAfter === null) return ['the sync never came to rest'];
  if (!atlas) return ['no Atlas'];
  const wrong: string[] = [];
  const exists = (collectionId: string): boolean => world.collections().includes(collectionId);
  const shown = new Map(world.rig.library.getSnapshot().books.map((each) => [each.sha256, each]));
  for (const sha256 of BOOKS) {
    const name = titleOf(sha256);
    const entry = world.store.entry(sha256);
    const there = atlas.books.held.get(sha256);
    if (!world.model.holds(sha256)) {
      if (entry) wrong.push(`${name} was forgotten and the importer holds it`);
      if (there?.provider === PROVIDER_ID) wrong.push(`${name} was forgotten and Atlas holds it`);
      continue;
    }
    const expected = world.model.expected(sha256, exists);
    if (!entry) wrong.push(`${name} is not in the importer`);
    else if (!expected.includes(entry.collectionId ?? '')) wrong.push(`${name} is in ${entry.collectionId} in the importer, where the events put it in ${expected.join(' or ')}`);
    if (there?.provider !== PROVIDER_ID) wrong.push(`${name} is not in Atlas as the importer's`);
    else if (there.collectionId !== entry?.collectionId || !expected.includes(there.collectionId)) wrong.push(`${name} is in ${there.collectionId} in Atlas, where the events put it in ${expected.join(' or ')}`);
    const book = shown.get(sha256);
    if (there && book && (there.name !== book.title || there.coverPath !== (book.cover ? `${COVERS}/${sha256}.png` : null))) wrong.push(`${name} shows in Atlas as it was before`);
    if (world.rig.importer.atlasNames.name(sha256) !== atlas.books.named(sha256)) wrong.push(`${name} is named ${world.rig.importer.atlasNames.name(sha256)} in the importer, ${atlas.books.named(sha256)} in Atlas`);
  }
  for (const held of atlas.books.held.values()) if (held.provider === PROVIDER_ID && !BOOKS.includes(held.id)) wrong.push(`Atlas holds ${held.id}, which is no book`);
  if (callsAfter > CALLS_AFTER) wrong.push(`${callsAfter} calls of Atlas once the events stopped`);
  return [...wrong, ...new Set(world.faults)];
}

export async function run(steps: readonly Step[], seed: number): Promise<string[]> {
  const world = new SyncWorld();
  for (const step of steps) await apply(world, step);
  const callsAfter = await settle(world, seed);
  const wrong = broken(world, callsAfter);
  world.started?.();
  world.unloadAtlas(false);
  vi.clearAllTimers();
  return wrong;
}

/** Runs the events of `seed` again, saying what went wrong. */
export async function replay(seed: number): Promise<string> {
  const steps = eventsOf(seed);
  return `seed ${seed}: ${(await run(steps, seed)).join('; ') || 'nothing wrong'}\n  ${described(steps)}`;
}

const SEEDS = 3_000;

describe('the importer\'s books and Atlas\'s, after any order of events', () => {
  it(`agree for ${SEEDS} seeds: every book in both, in one collection, the last place the user or Atlas gave it standing, a forgotten book in neither, in few calls`, async () => {
    const failed: string[] = [];
    for (let seed = 1; seed <= SEEDS && failed.length < 3; seed++) {
      const steps = eventsOf(seed);
      const wrong = await run(steps, seed);
      if (wrong.length > 0) failed.push(`seed ${seed}: ${wrong.join('; ')}\n  ${described(steps)}`);
    }
    expect(failed).toEqual([]);
  }, 120_000);
});

/** The reviews' cases, each as the order of events it was found in. */
const CASES: Record<string, readonly Step[]> = {
  'a choice Atlas could not write stays the user\'s (review 2, 2a)': [
    { kind: 'atlas' }, { kind: 'start' }, { kind: 'load' }, { kind: 'drop', book: 0, collection: 0 }, ...answers(12),
    { kind: 'writesFail' }, { kind: 'choose', book: 0, collection: 2 }, ...answers(6),
  ],
  'a book forgotten while Atlas lists its books is not handed in again (review 2, 2b)': [
    { kind: 'had', book: 1, here: null, there: null, foreign: false }, { kind: 'atlas' }, { kind: 'start' }, { kind: 'load' }, { kind: 'forgetHere', book: 1 }, ...answers(8),
  ],
  'an Atlas that never answers its list holds up none after it (review 2, 4b)': [
    { kind: 'had', book: 0, here: null, there: null, foreign: false }, { kind: 'atlas' }, { kind: 'start' }, { kind: 'load' }, { kind: 'unload', silent: true }, { kind: 'atlas' },
  ],
  'a list that failed once is asked again though nothing changes (review 3, 2)': [
    { kind: 'had', book: 0, here: null, there: null, foreign: false }, { kind: 'atlas' }, { kind: 'readsFail' }, { kind: 'start' }, { kind: 'load' }, ...answers(4), { kind: 'readsWork' },
  ],
  'a choice made while another book goes in is not undone (review 3, 3)': [
    { kind: 'had', book: 0, here: 'c1', there: null, foreign: false }, { kind: 'had', book: 1, here: null, there: 'c3', foreign: false },
    { kind: 'atlas' }, { kind: 'start' }, { kind: 'load' }, ...answers(4), { kind: 'choose', book: 1, collection: 0 }, ...answers(8),
  ],
  'a renamed collection is Atlas\'s placing, not the user\'s move (review 4, 5a)': [
    { kind: 'had', book: 0, here: 'c3', there: 'c3', foreign: false }, { kind: 'atlas' }, { kind: 'start' }, { kind: 'load' }, ...answers(10),
    { kind: 'choose', book: 0, collection: 1 }, { kind: 'rename', collection: 2 }, ...answers(12),
  ],
  'a move to the default collection right after a hand-in is the user\'s (review 4, 5b)': [
    { kind: 'atlas' }, { kind: 'start' }, { kind: 'load' }, { kind: 'drop', book: 0, collection: 2 }, ...answers(9), { kind: 'move', book: 0, collection: 0 }, ...answers(12),
  ],
};

function answers(count: number): Step[] {
  return Array.from({ length: count }, () => ({ kind: 'answer', at: 0 }) as const);
}

describe('the reviews\' cases of the book sync', () => {
  for (const [name, steps] of Object.entries(CASES)) {
    it(name, async () => {
      expect(await run(steps, 1)).toEqual([]);
    });
  }
});
