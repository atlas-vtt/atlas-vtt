// @vitest-environment jsdom
import '../support/obsidianDom';
import React, { act, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { Strip } from '../../src/ui/scan/book/Strip';
import { useBookViewValue } from '../../src/ui/scan/book/useBookViewValue';
import { initialViewer, viewerReducer } from '../../src/ui/scan/book/viewerState';
import type { TeachReply } from '../../src/worker/protocol';
import { bookPdf, fiveE, tokenLibrary } from '../scanJob/scanFixtures';
import { makeJob, type MadeJob } from '../scanJob/scanJobFixtures';
import { panelOf } from '../support/panelStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { PRINTED, taught } from './taughtBook';
import { taughtScreen, type TaughtScreen } from './taughtScreen';

/**
 * Orders of doing things in which a review found a game master's work lost, moved to another creature or written twice:
 * boxes, steps back, imports and readings that cross each other.
 */

const around = ([x0, y0, x1, y1]: Rect): Rect => [x0 - 4, y0 - 4, x1 + 4, y1 + 4];
const DRAGON_ART = { kind: 'crop', crop: { page: 1, rect: [300, 420, 400, 520] } } as const;

async function boxed(screen: TaughtScreen, creature: keyof typeof PRINTED, rect: Rect = around(PRINTED[creature].rect)): Promise<void> {
  await screen.press(screen.button('Add statblock'));
  await screen.drag(PRINTED[creature].page, rect);
}

async function imported(screen: TaughtScreen): Promise<void> {
  await screen.change(() => screen.extraction.book.save());
  if (screen.extraction.store.getState().step !== 'saved') throw new Error(`Not imported: ${JSON.stringify(screen.extraction.store.getState().saving)}`);
  await screen.press(screen.button('Done'));
}

const setArt = (screen: TaughtScreen, name: string): Promise<void> => screen.change(() => screen.extraction.book.edit({ type: 'setArt', id: screen.named(name).id, art: DRAGON_ART }));
const back = (screen: TaughtScreen): Promise<boolean> => screen.key('z', { ctrl: true });
const pick = (screen: TaughtScreen, name: string): Promise<void> => screen.press(screen.frame(screen.named(name).id)?.querySelector('.asi-book-box__pick'));
const notes = (screen: TaughtScreen): string[] => [...screen.vault.files.keys()].filter((path) => path.startsWith('Bestiary/')).sort();

describe('a creature imported, taken back with the keys and boxed again', () => {
  it('leaves the values and the art to the piece that stood there again meanwhile, which the user worked on', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'owl');
    await imported(screen);
    await back(screen);
    await pick(screen, 'Reactions');
    await screen.edit({ hp: 99 });
    await setArt(screen, 'Reactions');
    const { id } = screen.named('Reactions');
    await boxed(screen, 'owl');
    expect(screen.named('Reactions')).toMatchObject({ id, fields: { hp: 99 }, art: DRAGON_ART });
    expect([screen.named('Gloom Owl').fields.hp, screen.named('Gloom Owl').art]).toEqual([22, null]);
  });

  it('asks before a second note or token is written, however far from the first its new box starts', async () => {
    const tokens = tokenLibrary();
    const screen = await taughtScreen({ library: { tokens, collectionId: 'c1' } });
    await boxed(screen, 'dragon');
    await setArt(screen, 'Mire Dragon');
    await imported(screen);
    await screen.press(screen.frame(screen.named('Mire Dragon').id)?.querySelector('.asi-book-box__pick'));
    await screen.press(screen.button('Remove statblock'));
    await boxed(screen, 'dragon', [36, 485, 284, 764]);
    await setArt(screen, 'Mire Dragon');
    await screen.change(() => screen.extraction.book.save());
    expect([screen.extraction.store.getState().saving.kind, notes(screen), tokens.made.length]).toEqual(['asking', ['Bestiary/Mire Dragon.md'], 1]);
  });

  it('keeps its note and its token while others are imported, and undoing that import remembers them', async () => {
    const tokens = tokenLibrary();
    const screen = await taughtScreen({ library: { tokens, collectionId: 'c1' } });
    await boxed(screen, 'owl');
    await setArt(screen, 'Gloom Owl');
    await imported(screen);
    await back(screen);
    await back(screen);
    await screen.press(screen.button('Keep Reactions'));
    await imported(screen);
    expect([notes(screen), tokens.removed]).toEqual([['Bestiary/Gloom Owl.md', 'Bestiary/Reactions.md'], []]);
    await screen.change(() => screen.extraction.book.undo());
    expect([notes(screen), screen.draft().saved.some(({ path }) => path === 'Bestiary/Gloom Owl.md'), screen.draft().library.some(({ tokenId }) => tokenId === 't1')]).toEqual([['Bestiary/Gloom Owl.md'], true, true]);
  });
});

describe('values typed on two pages of a spread while the words of neither are read', () => {
  it('are each on their own statblock and on no other, in whatever order the words come', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const release = screen.hold('words');
    await screen.edit({ hp: 140 });
    await pick(screen, 'Tunnel Worm');
    await screen.edit({ hp: 300 });
    await release();
    expect(['Mire Dragon', 'Tunnel Worm', 'Gloom Owl'].map((name) => screen.named(name).fields.hp)).toEqual([140, 300, 22]);
    expect(screen.extraction.teacher?.taught?.fixes ?? []).toEqual([]);
  });
});

describe('a book set to another game system', () => {
  const atlas = { systems: () => [{ id: 'other', name: 'Other', roles: [{ name: 'Creature', templateId: 'builtin:generic-creature' }] }] } as const;

  it('takes nothing over from a value typed just before, but that value', async () => {
    let switched = false;
    const reading = (teaching: BookTeaching): TeachReply => {
      const reply = taught(teaching);
      return { ...reply, read: { ...reply.read, template: switched ? 'builtin:generic-creature' : null } };
    };
    const screen = await taughtScreen({ atlas, reading });
    await boxed(screen, 'dragon');
    const release = screen.hold('words');
    await screen.edit({ hp: 999 });
    switched = true;
    await screen.change(() => screen.extraction.chooseSystem({ kind: 'system', systemId: 'other' }));
    await release();
    expect([screen.draft().templateId, screen.named('Mire Dragon').fields.hp, screen.named('Gloom Owl').fields.hp, screen.extraction.teacher?.taught?.fixes ?? []]).toEqual(['builtin:generic-creature', 999, 22, []]);
  });

  it('is read for it though a step is taken back meanwhile and the reading that step made useless fails', async () => {
    let failing = false;
    const reading = (teaching: BookTeaching): TeachReply => {
      if (failing) {
        failing = false;
        throw new Error('The worker is gone.');
      }
      const reply = taught(teaching);
      return { ...reply, read: { ...reply.read, template: 'builtin:generic-creature' } };
    };
    const screen = await taughtScreen({ atlas, reading });
    await boxed(screen, 'dragon');
    const release = screen.hold('teach');
    failing = true;
    await screen.change(() => screen.extraction.chooseSystem({ kind: 'system', systemId: 'other' }));
    await back(screen);
    await release();
    expect([screen.draft().templateId, screen.books.entry(screen.draft().pdf.sha256)?.system]).toEqual(['builtin:generic-creature', { kind: 'system', systemId: 'other' }]);
  });
});

describe('two books open side by side', () => {
  it('confirms with Enter the value asked about in the book the key is pressed in, and nothing in the other', async () => {
    const jobs = ['e', 'f'].map((sha, at): MadeJob => {
      const draft = draftOf(bookPdf(sha.repeat(64), `Book ${at}.pdf`, 5), [fiveE(1, 'Aboleth', {}, ['hp-unchecked'])], { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: sha });
      return makeJob([], 5, { draft, sha256: sha.repeat(64) });
    });
    const books = jobs.map(({ job }) => job.extract());
    for (const { book } of books) book.edit({ type: 'toggle', id: 'statblock-1' });
    function Book(): React.JSX.Element {
      const [viewer, dispatch] = useReducer(viewerReducer, initialViewer(1, 'spread'));
      const value = useBookViewValue(viewer, dispatch);
      const shell = React.createElement('div', { className: 'asi-book-shell' }, React.createElement('div', { className: 'asi-book-spread', tabIndex: -1 }), React.createElement(Strip));
      return React.createElement(PagesProvider, { value: { viewer, dispatch }, children: React.createElement(BookViewProvider, { value, children: shell }) });
    }
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    unloadAfterTest(() => { root.unmount(); host.remove(); });
    await act(async () => {
      root.render(React.createElement('div', null, ...jobs.map(({ job }, at) => React.createElement(PanelProvider, { key: at, value: panelOf(job), children: React.createElement(Book) }))));
      await vi.waitFor(() => { if (books.some(({ store }) => !store.getState().template)) throw new Error('The templates are not read.'); });
    });
    act(() => { host.querySelectorAll<HTMLElement>('.asi-import-row__open').forEach((open) => open.click()); });
    act(() => { host.querySelectorAll('.asi-book-spread')[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    expect(books.map(({ store }) => store.getState().draft?.statblocks[0]?.accepted)).toEqual([undefined, ['hp-unchecked']]);
  });
});
