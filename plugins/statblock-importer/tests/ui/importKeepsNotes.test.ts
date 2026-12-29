// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { tokenLibrary } from '../scanJob/scanFixtures';
import { PRINTED } from './taughtBook';
import { taughtScreen, type TaughtScreen, type TaughtScreenOptions } from './taughtScreen';

/** What an import wrote stays: nothing done in the book after takes a note or a token away or gives it to another creature. */

const DRAGON = 'Bestiary/Mire Dragon.md';
const OWL = 'Bestiary/Gloom Owl.md';
const around = ([x0, y0, x1, y1]: Rect): Rect => [x0 - 4, y0 - 4, x1 + 4, y1 + 4];

async function boxed(screen: TaughtScreen, creature: keyof typeof PRINTED): Promise<void> {
  await screen.press(screen.button('Add statblock'));
  await screen.drag(PRINTED[creature].page, around(PRINTED[creature].rect));
}

/** Imports what is ticked, and goes back to the book. */
async function imported(screen: TaughtScreen): Promise<void> {
  await screen.change(() => screen.extraction.book.save());
  if (screen.extraction.store.getState().step !== 'saved') throw new Error(`Not imported: ${JSON.stringify(screen.extraction.store.getState().saving)}`);
  await screen.press(screen.button('Back to book'));
}

const notes = (screen: TaughtScreen): string[] => [...screen.vault.files.keys()].filter((path) => path.startsWith('Bestiary/')).sort();

/** The dragon boxed, given a picture and imported with a token of it. */
async function dragonImported(options: TaughtScreenOptions = {}): Promise<{ readonly screen: TaughtScreen; readonly tokens: ReturnType<typeof tokenLibrary> }> {
  const tokens = tokenLibrary();
  const screen = await taughtScreen({ library: { tokens, collectionId: 'c1' }, ...options });
  await boxed(screen, 'dragon');
  await screen.change(() => screen.extraction.book.edit({ type: 'setArt', id: screen.named('Mire Dragon').id, art: { kind: 'crop', crop: { page: 1, rect: [300, 420, 400, 520] } } }));
  await imported(screen);
  expect([notes(screen), tokens.made.map((token) => token.name)]).toEqual([[DRAGON], ['Mire Dragon']]);
  return { screen, tokens };
}

describe('a statblock imported and then taken out of the book', () => {
  it('leaves its note and its token when another is imported, and finds both again boxed again', async () => {
    const { screen, tokens } = await dragonImported();
    const text = screen.vault.files.get(DRAGON);
    await screen.press(screen.button('Remove statblock'));
    await boxed(screen, 'owl');
    await imported(screen);
    expect([notes(screen), screen.vault.files.get(DRAGON), screen.vault.trashed, tokens.removed]).toEqual([[OWL, DRAGON], text, [], []]);
    await boxed(screen, 'dragon');
    await screen.edit({ hp: 140 });
    await imported(screen);
    expect([notes(screen), screen.vault.trashed]).toEqual([[OWL, DRAGON], []]);
    expect(screen.vault.files.get(DRAGON)).toContain('hp: 140');
  });

  it('leaves them when its box is taken back with the keys, and finds them again when a box is drawn there anew', async () => {
    const { screen, tokens } = await dragonImported();
    while (screen.draft().statblocks.some((statblock) => statblock.fields.name === 'Mire Dragon')) await screen.key('z', { ctrl: true });
    await screen.press(screen.button('Keep Reactions'));
    await imported(screen);
    expect([notes(screen), screen.vault.trashed, tokens.removed]).toEqual([['Bestiary/Mire Dragon.md', 'Bestiary/Reactions.md'], [], []]);
    await boxed(screen, 'dragon');
    await imported(screen);
    expect([notes(screen), screen.vault.trashed, tokens.removed]).toEqual([['Bestiary/Mire Dragon.md', 'Bestiary/Reactions.md'], [], []]);
  });

  it('leaves the note of a creature boxed over a piece as it is when that piece, back after the box is taken back, is imported itself', async () => {
    const screen = await taughtScreen();
    const { id } = screen.named('Reactions');
    await boxed(screen, 'owl');
    expect(screen.named('Gloom Owl').id).toBe(id);
    await imported(screen);
    const text = screen.vault.files.get(OWL);
    await screen.key('z', { ctrl: true });
    await screen.press(screen.button('Keep Reactions'));
    await imported(screen);
    expect([notes(screen), screen.vault.files.get(OWL)]).toEqual([[OWL, 'Bestiary/Reactions.md'], text]);
  });

  it('is under its note again when a later reading finds it there', async () => {
    const { screen } = await dragonImported();
    while (screen.draft().statblocks.some((statblock) => statblock.fields.name === 'Mire Dragon')) await screen.key('z', { ctrl: true });
    await boxed(screen, 'owl');
    expect(screen.named('Mire Dragon').included).toBe(false);
    await screen.press(screen.button('Keep Mire Dragon'));
    await imported(screen);
    expect([notes(screen), screen.vault.trashed]).toEqual([[OWL, DRAGON], []]);
  });
});

describe('a statblock whose picture is taken away after an import', () => {
  it('keeps its token in Atlas, which a new picture changes in place', async () => {
    const { screen, tokens } = await dragonImported();
    const setArt = (rect: Rect | null): Promise<void> => screen.change(() => screen.extraction.book.edit({ type: 'setArt', id: screen.named('Mire Dragon').id, art: rect && { kind: 'crop', crop: { page: 1, rect } } }));
    await setArt(null);
    await imported(screen);
    expect(tokens.removed).toEqual([]);
    await setArt([300, 420, 420, 540]);
    await imported(screen);
    expect([tokens.made.length, tokens.updated.length, tokens.removed]).toEqual([1, 1, []]);
  });
});
