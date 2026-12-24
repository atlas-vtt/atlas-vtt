// @vitest-environment jsdom
import React from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MotionGlobalConfig } from 'framer-motion';
import type { PlaceInbox } from '../../src/read/placeInbox';
import { PLUGIN_DIR } from '../scanJob/scanJobFixtures';
import { described } from '../support/seeded';
import { apply, eventsOf, explained, finished, type Event, type States } from './lifeEvents';
import * as model from './lifeModel';
import { done, LIFE_BOOKS, letterOf, LifeWorld, settle } from './lifeWorld';
import { act } from 'react';
import '../support/panelDom';

// A book's life, driven through orders of events a seeded generator makes: two books shown at links' places, opened
// anew from the vault and onto Atlas's Books tab, read again, stashed, closed, forgotten in the importer and in Atlas,
// over Atlas's tabs that are brought forward, close, open, and go and come back with Atlas, while every await of the
// importer and of Atlas's views answers in any order; the importer may unload. Once everything has answered, each book
// must be as a model of the events says (`lifeModel.ts`): there or forgotten, its panel over the tab and at the page
// the events put it, named and pictured as the book is; after an unload, nothing of any book runs or writes.
// A failure prints its seed and its events; `replay(seed)` runs them again.

// A panel's motion ends a frame later, and jsdom's frames are 16 ms apart: a task apart here. Set before the motion
// library reads the window's frames.
vi.hoisted(() => {
  window.requestAnimationFrame = (draw: FrameRequestCallback): number => window.setTimeout(() => draw(performance.now()), 0);
  window.cancelAnimationFrame = (frame: number): void => window.clearTimeout(frame);
});

// The page a link turned the book's reader to, as `ReaderView` takes it from the panel's inbox.
vi.mock('../../src/ui/panel/BookShell', async () => ({
  BookShell: (await vi.importActual<typeof import('../support/bookShellStandIn')>('../support/bookShellStandIn')).withHeader(({ inbox }: { inbox: PlaceInbox }): React.JSX.Element => {
    const [page, setPage] = React.useState<number | null>(null);
    React.useEffect(() => {
      const take = (): void => {
        const place = inbox.take();
        if (place) setPage(place.page);
      };
      take();
      return inbox.subscribe(take);
    }, [inbox]);
    return React.createElement('p', { className: 'where', 'data-page': page ?? undefined });
  }),
}));

// jsdom draws no canvas: a cover drawn from a book's open PDF is the page's pixels as they come.
vi.mock('../../src/scanJob/book/pictures', async (actual) => ({
  ...(await actual<typeof import('../../src/scanJob/book/pictures')>()),
  renderPng: async (draw: (page: number, rect: null, scale: number) => Promise<unknown>, page: number): Promise<ArrayBuffer> => {
    await draw(page, null, 1);
    return new ArrayBuffer(8);
  },
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => {
  // Time runs only as the world lets it: each step lets 2 ms pass, so no timer of the importer fires at a moment the machine's load chose.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  MotionGlobalConfig.skipAnimations = true;
  // A refused call of Atlas is logged; it is not under test.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterAll(() => {
  vi.useRealTimers();
  MotionGlobalConfig.skipAnimations = false;
  vi.restoreAllMocks();
});

/** What the world shows against one state of the model; each difference, in words. */
function against(world: LifeWorld, state: model.LifeState): string[] {
  const wrong: string[] = [];
  const panels = world.panels();
  for (const panel of panels) if (!LIFE_BOOKS.some((sha256) => panel.label.startsWith(letterOf(sha256)))) wrong.push(`a panel is named ${panel.label}, which is no book's name`);
  for (const [index, sha256] of LIFE_BOOKS.entries()) {
    const letter = letterOf(sha256);
    const book = state.books[index];
    const shown = panels.filter((panel) => panel.label.startsWith(letter));
    const expected = book?.panel ?? null;
    if (!expected) {
      if (shown.length > 0) wrong.push(`${letter} has a panel, where the events leave it none`);
      continue;
    }
    const [panel] = shown;
    if (!panel || shown.length > 1) {
      wrong.push(`${letter} has ${shown.length} panels, where the events show it in one over tab ${expected.tab}`);
      continue;
    }
    if (panel.tab !== expected.tab) wrong.push(`${letter}'s panel is over tab ${panel.tab}, where the events put it over tab ${expected.tab}`);
    if (panel.stashed !== expected.stashed) wrong.push(`${letter}'s panel is ${panel.stashed ? '' : 'not '}stashed`);
    if (!expected.pages.some((page) => (page === null ? null : String(page)) === panel.page)) wrong.push(`${letter}'s reader shows page ${panel.page}, where the events ask for ${expected.pages.join(' or ')}`);
    const labels = model.labels(state, index, letter);
    if (!labels.includes(panel.label)) wrong.push(`${letter}'s panel is named ${panel.label}, where the book is named ${labels.join(' or ')}`);
  }
  return wrong;
}

/** What must hold of each book whatever state of the model the world is in. */
function books(world: LifeWorld, state: model.LifeState): string[] {
  const wrong: string[] = [];
  const { sessions } = world.rig;
  const open = [...world.rig.importer.bookOverlay.booksOpen].map(letterOf).sort();
  const shown = world.panels().map((panel) => panel.label.slice(0, 1)).sort();
  if (open.join() !== shown.join()) wrong.push(`the books open are ${open.join(',') || 'none'}, the panels ${shown.join(',') || 'none'}`);
  if (state.unloaded) {
    if (sessions.all().length > 0) wrong.push('a session runs after the importer unloaded');
    if (world.workers.opened.some((pdf) => !pdf.released)) wrong.push('a PDF worker is kept after the importer unloaded');
    return wrong;
  }
  for (const [index, sha256] of LIFE_BOOKS.entries()) {
    const letter = letterOf(sha256);
    // One job a book, which alone holds its PDF: a book opened twice at once has one.
    if (sessions.all().filter((job) => job.sha256 === sha256).length > 1) wrong.push(`${letter} has more than one session`);
    if (world.workers.opened.filter((pdf) => pdf.sha256 === sha256 && !pdf.released).length > 1) wrong.push(`${letter} holds its PDF in more than one worker`);
    const inAtlas = world.atlas?.books.held.has(sha256) ?? false;
    if (state.books[index]?.exists) {
      if (!world.store.entry(sha256)) wrong.push(`${letter} is there and has no entry`);
      if (world.atlas && !inAtlas) wrong.push(`${letter} is there and not in Atlas`);
      continue;
    }
    if (sessions.forBook(sha256)) wrong.push(`${letter} was forgotten and has a session`);
    if (world.store.entry(sha256)) wrong.push(`${letter} was forgotten and has an entry`);
    if (inAtlas) wrong.push(`${letter} was forgotten and is in Atlas`);
    if (world.workers.opened.some((pdf) => pdf.sha256 === sha256 && !pdf.released)) wrong.push(`${letter} was forgotten and its PDF's worker was kept`);
  }
  return wrong;
}

/** Every panel into the stash, where its card shows the book's cover: one drawn for a book that is there, none for another. */
async function covers(world: LifeWorld, state: model.LifeState): Promise<string[]> {
  await act(async () => {
    for (const sha256 of LIFE_BOOKS) world.press(sha256, 'stash');
    await settle();
  });
  const wrong: string[] = [];
  for (const card of document.querySelectorAll<HTMLElement>('.asi-stash__card')) {
    const name = card.querySelector('.asi-stash__face')?.getAttribute('aria-label') ?? '';
    const index = LIFE_BOOKS.findIndex((sha256) => name.startsWith(letterOf(sha256)));
    const sha256 = LIFE_BOOKS[index] ?? '';
    const src = card.querySelector('img')?.getAttribute('src') ?? null;
    const drawn = src !== null && src.startsWith(`app://local/${PLUGIN_DIR}/covers/${sha256}.png?`);
    if (state.books[index]?.exists ? !drawn : src !== null) wrong.push(`${name}'s stash card shows ${src ?? 'no cover'}`);
  }
  return wrong;
}

/** Runs the events, then lets everything answer and the sync list Atlas's books once more; what is wrong then. */
async function judged(world: LifeWorld, events: readonly Event[]): Promise<string[]> {
  let states: States = [model.initialState(LIFE_BOOKS.length)];
  for (const [index, event] of events.entries()) {
    states = await apply(world, event, states);
    const at = `after event ${index + 1} (${Object.values(event).join(':')})`;
    if (states.length === 0) return [`${at} no state the events allow explains how often Atlas was asked for a view`, ...world.faults];
    if (world.faults.length > 0) return [at, ...world.faults];
  }
  states = explained(world, finished(states, await world.answerAll()));
  // Opened once more, each book lists Atlas's books again, with the names the user gave them there.
  await act(async () => {
    for (const sha256 of LIFE_BOOKS) if (!world.unloaded) world.rig.library.worked(sha256);
    await settle();
  });
  await world.answerAll();
  for (let round = 0; round < 20; round++) await act(async () => { await done(world.rig.sync.idle()); await settle(); });
  if (states.length === 0) return ['no state the events allow explains how often Atlas was asked for a view once everything answered', ...world.faults];
  const verdicts = states.map((state) => [...against(world, state), ...books(world, state)]);
  const best = verdicts.reduce((least, verdict) => (verdict.length < least.length ? verdict : least));
  const cards = best.length === 0 && states[0] ? await covers(world, states[0]) : [];
  return [...best, ...cards, ...world.faults];
}

async function run(events: readonly Event[]): Promise<string[]> {
  const world = new LifeWorld();
  try {
    await act(async () => {
      await world.start();
      await settle();
    });
    return await judged(world, events);
  } finally {
    await act(async () => {
      world.unload();
      world.unloadAtlas();
      await world.answerAll();
      await settle();
    });
    document.body.replaceChildren();
    // What the importer left waiting on the clock (a book's time to write, a worker to let go) ends with its world.
    vi.clearAllTimers();
  }
}

export async function replay(seed: number): Promise<string> {
  const events = eventsOf(seed);
  return `seed ${seed}: ${(await run(events)).join('; ') || 'nothing wrong'}\n  ${described(events)}`;
}

const SEEDS = 600;

describe('two books over Atlas\'s tabs, after any order of events', () => {
  it(`are as the events say for ${SEEDS} seeds: there or forgotten, each in its panel over the tab and at the page the events put it, named and pictured as the book is; after an unload nothing of them runs or writes`, async () => {
    const failed: string[] = [];
    for (let seed = 1; seed <= SEEDS && failed.length < 3; seed++) {
      const events = eventsOf(seed);
      const wrong = await run(events);
      if (wrong.length > 0) failed.push(`seed ${seed}: ${wrong.join('; ')}\n  ${described(events)}`);
    }
    expect(failed).toEqual([]);
  }, 600_000);
});

/** The reviews' cases, each as the order of events it was found in. */
const CASES: Record<string, readonly Event[]> = {
  'a link not yet taken when its panel moves to the view in front is taken there (review 4, 9)': [
    { kind: 'show', book: 0, page: 2 }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 },
    { kind: 'view', at: 0 }, { kind: 'show', book: 0, page: null }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 },
  ],
  'a link followed while the panel moves to another view goes with it (review 4, 4a)': [
    { kind: 'show', book: 0, page: null }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 },
    { kind: 'view', at: 0 }, { kind: 'show', book: 0, page: null }, { kind: 'show', book: 0, page: 4 }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 },
  ],
  'a link whose view closes before Atlas brings it forward turns no later page of the book (review 5, 10)': [
    { kind: 'show', book: 0, page: null }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 },
    { kind: 'openView' }, { kind: 'show', book: 0, page: 3 }, { kind: 'closeView', at: 2 }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 },
    { kind: 'show', book: 0, page: null }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 }, { kind: 'answer', what: 'host', at: 0 },
  ],
};

describe('the reviews\' cases of a book\'s life', () => {
  for (const [name, events] of Object.entries(CASES)) {
    it(name, async () => {
      expect(await run(events)).toEqual([]);
    });
  }
});
