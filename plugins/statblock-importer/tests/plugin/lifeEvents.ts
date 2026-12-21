import { act } from 'react';
import { t } from '../../src/i18n';
import { vaultFile } from '../support/importerRig';
import { seeded } from '../support/seeded';
import * as model from './lifeModel';
import { done, LIFE_BOOKS, letterOf, pathOf, settle, type LifeWorld, type ParkKind } from './lifeWorld';

// The events of a book's life, as the world applies them and as the model hears them.

export type Event =
  | { readonly kind: 'show'; readonly book: number; readonly page: number | null }
  | { readonly kind: 'atlasOpen' | 'readAgain' | 'openPdf' | 'add' | 'stash' | 'close' | 'button' | 'forget' | 'forgetAtlas' | 'deleteCollection' | 'rename'; readonly book: number }
  | { readonly kind: 'answer'; readonly what: ParkKind; readonly at: number }
  | { readonly kind: 'view' | 'closeView'; readonly at: number }
  | { readonly kind: 'openView' | 'atlasGone' | 'atlasBack' | 'unload' };

const BOOK_EVENTS = [
  ['show', 14], ['atlasOpen', 3], ['readAgain', 2], ['openPdf', 5], ['add', 2], ['stash', 4], ['close', 3], ['button', 3], ['forget', 4], ['forgetAtlas', 2], ['deleteCollection', 1], ['rename', 3],
] as const;
const ANSWERS = [['host', 13], ['pdf', 8], ['disk', 13], ['vault', 5]] as const;
const WORLD_EVENTS = [['view', 4], ['closeView', 2], ['openView', 2], ['atlasGone', 2], ['atlasBack', 3], ['unload', 1]] as const;

export function eventsOf(seed: number, count = 50): Event[] {
  const pick = seeded(seed);
  const table: (readonly [string, number])[] = [...BOOK_EVENTS, ...ANSWERS, ...WORLD_EVENTS];
  const total = table.reduce((sum, [, weight]) => sum + weight, 0);
  return Array.from({ length: count }, (): Event => {
    let roll = pick(total);
    const [kind] = table.find(([, weight]) => (roll -= weight) < 0) ?? ['unload'];
    const book = pick(LIFE_BOOKS.length);
    const at = pick(4);
    if (kind === 'show') return { kind, book, page: pick(2) === 0 ? null : 1 + pick(6) };
    if (ANSWERS.some(([what]) => what === kind)) return { kind: 'answer', what: kind as ParkKind, at };
    if (kind === 'view' || kind === 'closeView') return { kind, at };
    if (kind === 'openView' || kind === 'atlasGone' || kind === 'atlasBack' || kind === 'unload') return { kind };
    return { kind: kind as Extract<Event, { book: number }>['kind'] & Exclude<Extract<Event, { book: number }>['kind'], 'show'>, book };
  });
}

/** The branches of the model a step leaves; each state the model allows, kept apart. */
export type States = model.LifeState[];

const each = (states: States, change: (state: model.LifeState) => void): States => states.map((state) => {
  const next = model.clone(state);
  change(next);
  return next;
});

/** Applies the event to the world, and to every state of the model as the world says it happened. */
export async function apply(world: LifeWorld, event: Event, states: States): Promise<States> {
  const sha256 = 'book' in event ? LIFE_BOOKS[event.book] ?? '' : '';
  const at = 'book' in event ? event.book : -1;
  const exists = states[0]?.books[at]?.exists ?? false;
  const atlas = world.atlas;
  let next = states;
  await act(async () => {
    switch (event.kind) {
      case 'show':
        if (world.unloaded || !exists) break;
        if (event.page === null) void world.rig.importer.showBook(sha256);
        else void world.rig.importer.openAt(sha256, `page=${event.page + 1}`);
        next = each(states, (state) => model.show(state, at, event.page));
        break;
      case 'atlasOpen':
      case 'readAgain': {
        const provider = atlas?.books.provider();
        if (!provider || !exists || !atlas?.books.shows(sha256)) break;
        if (event.kind === 'atlasOpen') provider.open(sha256);
        else {
          const row = provider.menu?.(sha256).find((item) => item.title === t('library.menu.readAgain'));
          if (!row) break;
          row.run();
        }
        next = each(states, (state) => model.show(state, at, null));
        break;
      }
      case 'openPdf':
        if (world.unloaded || !atlas) break;
        void world.rig.importer.openVaultPdf(vaultFile(pathOf(sha256)));
        next = each(states, (state) => model.openAnew(state, at));
        break;
      case 'add': {
        const provider = atlas?.books.provider();
        if (!provider || !atlas?.library.collections().some((collection) => collection.id === 'c3')) break;
        provider.drop(vaultFile(pathOf(sha256)), 'c3');
        next = each(states, (state) => model.added(state, at));
        break;
      }
      case 'stash':
      case 'button': {
        const pressed = world.press(sha256, event.kind === 'stash' ? 'stash' : 'close');
        if (pressed === 'unknown') break;
        next = states.filter((state) => { const panel = state.books[at]?.panel; return (panel !== null && panel !== undefined && !panel.stashed) === pressed; });
        if (next.length === 0) world.faults.push(`${letterOf(sha256)}'s panel was ${pressed ? '' : 'not '}there to press ${event.kind}, which the events do not allow`);
        if (pressed) next = each(next, (state) => (event.kind === 'stash' ? model.stash(state, at) : model.close(state, at)));
        break;
      }
      case 'close':
        world.rig.importer.bookOverlay.close(sha256);
        next = each(states, (state) => model.close(state, at));
        break;
      case 'forget':
        if (world.unloaded || !exists) break;
        void world.rig.importer.forgetBook(sha256);
        next = each(states, (state) => model.forget(state, at, false));
        break;
      case 'forgetAtlas':
        if (!atlas || !(await done(atlas.books.forget(sha256)))) break;
        next = each(states, (state) => model.forget(state, at, true));
        break;
      case 'deleteCollection': {
        const collection = atlas?.books.held.get(sha256)?.collectionId;
        if (!atlas || !collection || collection === 'c1' || !atlas.books.shows(sha256)) break;
        const before = LIFE_BOOKS.filter((each) => atlas.books.held.get(each)?.collectionId === collection);
        await done(atlas.books.deleteCollection(collection));
        const went = before.map((each) => LIFE_BOOKS.indexOf(each)).filter((index) => !atlas.books.held.has(LIFE_BOOKS[index] ?? ''));
        next = each(states, (state) => { for (const index of went) model.forget(state, index, true); });
        break;
      }
      case 'rename': {
        const name = `${letterOf(sha256)} ${world.hostCalls + world.parks.length}`;
        if (!atlas || !(await done(atlas.books.rename(sha256, name)))) break;
        next = each(states, (state) => model.renamed(state, at, name));
        break;
      }
      case 'answer': {
        const answered = world.answer(event.what, event.at);
        if (answered?.kind === 'host') next = each(states, (state) => { if (!model.hostTurn(state, answered.call, answered.turn)) state.count = -1; });
        else if (answered?.kind === 'pdf') next = each(states, (state) => model.pdfOpened(state, LIFE_BOOKS.indexOf(answered.sha256)));
        break;
      }
      case 'view': {
        const tab = world.tab(event.at);
        if (!atlas || !tab) break;
        atlas.views.activate(tab);
        next = each(states, (state) => model.activate(state, world.tabId(tab) ?? -1));
        break;
      }
      case 'closeView': {
        const tab = world.tab(event.at);
        if (!atlas || !tab) break;
        const id = world.tabId(tab) ?? -1;
        atlas.views.close(tab);
        next = each(states, (state) => model.closeTab(state, id));
        break;
      }
      case 'openView':
        if (!atlas) break;
        atlas.views.open();
        world.nameTabs();
        next = each(states, (state) => { model.openTab(state); });
        break;
      case 'atlasGone':
        world.unloadAtlas();
        next = each(states, model.atlasGone);
        break;
      case 'atlasBack':
        if (world.unloaded) break;
        world.loadAtlas();
        next = each(states, (state) => { model.atlasBack(state); });
        break;
      case 'unload':
        world.unload();
        next = each(states, model.unload);
        break;
    }
    await settle();
  });
  if (world.unloaded) world.closeWrites();
  world.nameTabs();
  return explained(world, fired(next));
}

/** Every state where the books opened anew that may show now did, or did not yet, show (in either order). */
export function fired(states: States): States {
  return states.flatMap((state) => model.orders(model.ready(state)).map((order) => {
    const next = model.clone(state);
    for (const book of order) model.fire(next, book);
    return next;
  }));
}

/** The states the world's own count of Atlas's host calls bears out, each once. */
export function explained(world: LifeWorld, states: States): States {
  const kept = new Map<string, model.LifeState>();
  for (const state of states) if (state.count === world.hostCalls) kept.set(JSON.stringify(state), state);
  return [...kept.values()];
}

/** The model's end: what was opened anew shows, then Atlas answers its views oldest first, as `LifeWorld.answerAll` does. */
export function finished(states: States, order: readonly { readonly call: number; readonly turn: number }[]): States {
  return states.flatMap((state) => {
    const opened = state.books.flatMap((book, index) => (book.exists ? Array.from({ length: book.deferred.waiting + book.deferred.ready }, () => index) : []));
    const branches = model.orders(opened).filter((order) => order.length === opened.length).map((books) => {
      const next = model.clone(state);
      for (const index of books) {
        model.pdfOpened(next, index);
        model.fire(next, index);
      }
      return next;
    });
    return branches.map((branch) => {
      for (const { call, turn } of order) model.hostTurn(branch, call, turn);
      return branch;
    });
  });
}

export { seeded };
