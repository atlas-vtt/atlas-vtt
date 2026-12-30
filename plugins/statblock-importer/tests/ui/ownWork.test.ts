// @vitest-environment jsdom
import { MotionGlobalConfig } from 'framer-motion';
import { describe, expect, it, vi } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { Menu } from '../mocks/obsidian';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { parseDoubt } from '../../src/scanJob/doubtKind';
import { NO_TEACHING, type BookTeaching } from '../../src/teach/bookTeaching';
import type { TeachReply } from '../../src/worker/protocol';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { PRINTED, read, taught, unsureOf } from './taughtBook';
import { pointedAtHitPoints, taughtScreen, type TaughtScreen } from './taughtScreen';

/**
 * A game master's own work on the statblock screen: nothing they boxed, typed or ticked is lost, moved to another
 * creature or changed behind their back, and every step goes back.
 */

const around = ([x0, y0, x1, y1]: Rect): Rect => [x0 - 4, y0 - 4, x1 + 4, y1 + 4];

/** Boxes `creature` with Add statblock, as printed. */
async function boxed(screen: TaughtScreen, creature: keyof typeof PRINTED, rect: Rect = around(PRINTED[creature].rect)): Promise<void> {
  await screen.press(screen.button('Add statblock'));
  await screen.drag(PRINTED[creature].page, rect);
}

const ticked = (screen: TaughtScreen): unknown[] => screen.draft().statblocks.filter((statblock) => statblock.included).map((statblock) => statblock.fields.name);
/** What of the book the steps change: its statblocks and what was taught. One nobody worked on is read anew, whatever it is called then. */
const standing = (screen: TaughtScreen): unknown => ({ statblocks: screen.draft().statblocks.map((statblock) => (statblock.included ? statblock : { ...statblock, id: null })), taught: screen.extraction.teacher?.taught });

describe('the statblock the sheet shows', () => {
  it('is the one pressed, and stays while the pointer passes over others on its way to the sheet, which then takes the value typed', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const owl = screen.frame(screen.named('Gloom Owl').id);
    screen.over(owl);
    expect([screen.sheet(), owl?.dataset.hovered]).toEqual(['Mire Dragon', 'true']);
    await screen.edit({ hp: 140 });
    // Typed, it is the dragon's alone and teaches the book nothing.
    expect([screen.named('Mire Dragon').fields.hp, screen.named('Gloom Owl').fields.hp, screen.extraction.teacher?.taught?.fixes ?? []]).toEqual([140, 22, []]);
    await screen.press(owl?.querySelector('.asi-book-box__pick'));
    expect(screen.sheet()).toBe('Gloom Owl');
  });

  it('stays the one opened, though a reading finds others before it', async () => {
    const screen = await taughtScreen({ found: [read('statblock-0', { parts: [PRINTED.owl] }, { name: 'Gloom Owl', hp: 22 })] });
    expect(screen.sheet()).toBeNull();
    await screen.open('Gloom Owl');
    await screen.change(() => screen.extraction.frames.box({ page: 6, rect: around(PRINTED.moth.rect) }));
    expect([screen.draft().statblocks[0]?.fields.name, screen.sheet()]).toEqual(['Mire Wyrmling', 'Gloom Owl']);
  });

  it('ticks a statblock by the mark on its frame alone, the sheet staying where it is', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    await screen.press(screen.button('Keep Gloom Owl'));
    expect([ticked(screen), screen.sheet()]).toEqual([['Mire Dragon', 'Gloom Owl'], 'Mire Dragon']);
  });

  it('is the one just boxed, on the page it was drawn on, though the reading asks about another far on', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    expect(screen.extraction.store.getState().teach.state.phase.kind).toBe('asking');
    expect([screen.viewer().page, screen.sheet(), screen.viewer().tool.kind]).toEqual([1, 'Mire Dragon', 'browse']);
  });
});

describe('a question about another statblock', () => {
  it('waits in the count until the user goes to it with Next to check, and is then asked in the strip, not over the page', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const asked = (): Element | null => screen.host.querySelector('.asi-question');
    expect([asked(), screen.host.querySelector('.asi-book-bar__teach')?.textContent]).toEqual([null, '1 to check']);
    await screen.press(screen.button('Next to check'));
    expect([screen.viewer().page, screen.sheet(), asked()?.querySelector('p')?.textContent]).toEqual([6, 'Lamp Moth', 'Is this a statblock?']);
    expect([asked()?.closest('.asi-book-strip') !== null, asked()?.closest('.asi-book-page')]).toEqual([true, null]);
    await screen.press(screen.button('No'));
    expect(screen.draft().statblocks.map((statblock) => statblock.fields.name)).not.toContain('Lamp Moth');
  });
});

describe('a box on ground a statblock covers', () => {
  it('takes that statblock over with the values, the tick, the art and the import record of the user\'s, and leaves one there', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    await screen.edit({ hp: 140 });
    const { id } = screen.named('Mire Dragon');
    const { book } = screen.extraction;
    await screen.change(() => book.edit({ type: 'setArt', id, art: { kind: 'vault', path: 'Art/dragon.png' } }));
    const note = { of: { kind: 'note', id }, path: 'Bestiary/Mire Dragon.md', written: 'w', made: 'm' } as const;
    await screen.change(() => book.edit({ type: 'recordSaved', saved: [note], library: [] }));
    // Too small, then too large, then another creature: the reading brings a second, poorer record of the dragon each time.
    for (const rect of [[40, 420, 280, 530], [40, 380, 290, 790], around(PRINTED.dragon.rect)] as const) await boxed(screen, 'dragon', rect);
    await boxed(screen, 'owl');
    const dragon = screen.named('Mire Dragon');
    expect(dragon).toMatchObject({ id, included: true, art: { kind: 'vault', path: 'Art/dragon.png' }, rect: around(PRINTED.dragon.rect) });
    expect([dragon.fields.hp, dragon.fields.traits, screen.draft().saved]).toEqual([140, 'whole', [note]]);
    expect(screen.extraction.teacher?.taught?.boxes).toHaveLength(2);
  });

  it('is that statblock\'s from however far above it is drawn, where its name is the first line in the box', async () => {
    const screen = await taughtScreen({ page: 2 });
    await boxed(screen, 'worm');
    await screen.edit({ hp: 300 });
    const { id } = screen.named('Tunnel Worm');
    await boxed(screen, 'worm', [310, 470, 570, 770]);
    const worm = screen.named('Tunnel Worm');
    expect([worm.id, worm.rect.map(Math.round), worm.fields.hp]).toEqual([id, [310, 470, 570, 770], 300]);
  });

  it('drawn too large, over the creature above as well, leaves the values and the tick with the creature they were given', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    await screen.edit({ hp: 140 });
    const { id } = screen.named('Mire Dragon');
    await boxed(screen, 'wyrmling', [40, 40, 280, 760]);
    expect([screen.named('Mire Dragon').id, screen.named('Mire Dragon').fields.hp, screen.named('Mire Dragon').included]).toEqual([id, 140, true]);
    expect([screen.sheet(), screen.named('Mire Wyrmling').fields.hp]).toEqual(['Mire Wyrmling', 51]);
    // Drawn as printed then, the wyrmling is one statblock, the dragon still the user's.
    await boxed(screen, 'wyrmling');
    expect([screen.named('Mire Wyrmling').rect, screen.named('Mire Dragon').fields.hp]).toEqual([around(PRINTED.wyrmling.rect), 140]);
  });

  it('drawn from above over a creature found by itself, edited but never boxed, leaves the edit where it was made', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'owl');
    await screen.press(screen.frame(screen.named('Mire Dragon').id)?.querySelector('.asi-book-box__pick'));
    await screen.edit({ hp: 140 });
    const { id } = screen.named('Mire Dragon');
    await boxed(screen, 'wyrmling', [40, 40, 280, 760]);
    expect([screen.named('Mire Dragon').id, screen.named('Mire Dragon').fields.hp, screen.named('Mire Dragon').included]).toEqual([id, 140, true]);
    expect([screen.sheet(), screen.named('Mire Wyrmling').fields.hp]).toEqual(['Mire Wyrmling', 51]);
  });

  it('takes the pieces the reading found there with it, however many lie in the box', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon', [40, 40, 280, 760]);
    const onPage = screen.draft().statblocks.filter((statblock) => statblock.page === 1 && statblock.rect[0] < 300);
    expect(onPage.map((statblock) => statblock.rect)).toEqual([[40, 40, 280, 760]]);
  });
});

describe('a part of a statblock', () => {
  it('goes on the one whose Add part was pressed, on another page too, never on the one boxed last', async () => {
    const screen = await taughtScreen({ page: 2 });
    await boxed(screen, 'worm');
    const { id } = screen.named('Tunnel Worm');
    await screen.press(screen.button('Add part'));
    await screen.press(screen.host.querySelector('.asi-book-bar__add'));
    await screen.key('Escape');
    // Shift held as a box is drawn means nothing: this is another statblock.
    await screen.press(screen.button('Add statblock'));
    await screen.drag(1, around(PRINTED.owl.rect), true);
    expect(screen.named('Tunnel Worm').furtherParts).toBeUndefined();
    expect(screen.named('Gloom Owl').furtherParts).toBeUndefined();
    await screen.press(screen.frame(id)?.querySelector('.asi-book-box__pick'));
    await screen.press(screen.button('Add part'));
    await screen.press(screen.button('Next pages'));
    expect([screen.sheet(), screen.host.querySelector('.asi-book-status')?.textContent]).toEqual(['Tunnel Worm', 'Drag a box around the rest of Tunnel Worm, on this page or another. Escape cancels.']);
    await screen.drag(3, [40, 40, 280, 300]);
    expect([screen.named('Tunnel Worm').furtherParts, screen.named('Tunnel Worm').fields.more]).toEqual([[{ page: 3, rect: [40, 40, 280, 300] }], 2]);
    expect([screen.viewer().page, screen.sheet()]).toEqual([3, 'Tunnel Worm']);
  });
});

describe('going back', () => {
  it('takes back every box, part, move of an edge, removal, tick and value in the order they were made, and forward again', async () => {
    const screen = await taughtScreen();
    const steps: unknown[] = [standing(screen)];
    const done = async (step: Promise<unknown> | void): Promise<void> => {
      await step;
      steps.push(standing(screen));
    };
    await done(boxed(screen, 'dragon'));
    const { id } = screen.named('Mire Dragon');
    await done(screen.edit({ hp: 140 }));
    await screen.press(screen.button('Add part'));
    await done(screen.drag(1, [320, 420, 560, 700]));
    await done(screen.pull(id, 's', [160, 764], [160, 600]));
    expect(screen.draft().statblocks.find((statblock) => statblock.id === id)?.rect[3]).toBe(600);
    await done(screen.press(screen.button('Keep Gloom Owl')));
    await done(screen.press(screen.button('Remove statblock')));
    expect(screen.draft().statblocks.some((statblock) => statblock.id === id)).toBe(false);
    // Removed, it teaches the book nothing more.
    expect(screen.extraction.teacher?.taught?.boxes).toEqual([]);
    for (let back = steps.length - 2; back >= 0; back--) {
      expect(await screen.key('z', { ctrl: true })).toBe(true);
      expect(standing(screen), `back to step ${back}`).toEqual(steps[back]);
    }
    // Nothing is left: the key is the book's all the same, never the map's under it.
    expect([await screen.key('z', { ctrl: true }), standing(screen)]).toEqual([true, steps[0]]);
    for (let on = 1; on < steps.length; on++) {
      await screen.key('z', { ctrl: true, shift: true });
      expect(standing(screen), `on to step ${on}`).toEqual(steps[on]);
    }
  });

  it('shows where each step was made, on the page it was made on, with the statblock it was done to, and lets go of the book after', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    await screen.press(screen.button('Keep Gloom Owl'));
    await screen.change(() => screen.extraction.book.edit({ type: 'addToken', name: 'Imp', crop: { page: 5, rect: [40, 40, 100, 100] } }));
    await screen.press(screen.button('Next pages'));
    await screen.press(screen.button('Next pages'));
    await screen.press(screen.button('Next pages'));
    const seen = (): unknown => [screen.viewer().page, screen.sheet()];
    const undone = async (): Promise<unknown> => {
      expect(await screen.key('z', { ctrl: true })).toBe(true);
      return seen();
    };
    // The token's page has the moth beside it, which is no statblock the step was about: the one open stays.
    expect(await undone()).toEqual([5, 'Mire Dragon']);
    expect(screen.viewer().picked).toBe(false);
    expect(await undone()).toEqual([1, 'Gloom Owl']);
    expect([await screen.key('Escape'), await screen.key('Escape'), await screen.key('Escape')]).toEqual([true, true, false]);
  });

  it('changes nothing and is no step where an edge is pressed and let go where it was', async () => {
    const screen = await taughtScreen();
    await boxed(screen, 'dragon');
    const before = standing(screen);
    await screen.pull(screen.named('Mire Dragon').id, 's', [160, 764], [160, 764]);
    expect(standing(screen)).toEqual(before);
    await screen.key('z', { ctrl: true });
    expect(screen.draft().statblocks.map((statblock) => statblock.fields.name)).not.toContain('Mire Dragon');
  });

  it('goes back a hundred steps and no more', async () => {
    const screen = await taughtScreen();
    const { book, history } = screen.extraction;
    const { id } = screen.named('Reactions');
    await screen.change(() => { for (let hp = 1; hp <= 105; hp++) book.edit({ type: 'setField', id, key: 'hp', value: hp }); });
    await screen.change(() => { for (let back = 0; back < 105; back++) history.undo(); });
    expect(screen.named('Reactions').fields.hp).toBe(5);
  });

  it('takes a value pointed at back by the Undo of its line as by the keys, in every statblock it changed', async () => {
    const screen = await taughtScreen({ reading: unsureOf('Gloom Owl') });
    await boxed(screen, 'dragon');
    await screen.press(screen.button('Keep Gloom Owl'));
    const before = standing(screen);
    await pointedAtHitPoints(screen, 'owl');
    expect(screen.named('Mire Dragon').fields.hp).toBe(1136);
    expect([ticked(screen), screen.host.querySelector('.asi-book-status span')?.textContent]).toEqual([['Mire Dragon', 'Gloom Owl'], 'Hit Points: changed in 4 statblocks.']);
    await screen.press(screen.button('Undo'));
    expect(standing(screen)).toEqual(before);
  });

  it('takes a tick back made while the book was read again, and leaves what that reading found', async () => {
    const screen = await taughtScreen();
    const { extraction } = screen;
    await screen.change(() => {
      extraction.frames.box({ page: 1, rect: around(PRINTED.dragon.rect) });
      extraction.book.edit({ type: 'toggle', id: screen.draft().statblocks[0]?.id ?? '' });
    });
    const read = screen.draft().statblocks.map((statblock) => statblock.fields.name);
    await screen.key('z', { ctrl: true });
    // The tick alone kept the piece the book is no longer read as.
    expect(read).toEqual(expect.arrayContaining(['Actions', 'Mire Dragon']));
    expect(screen.draft().statblocks.map((statblock) => statblock.fields.name)).toEqual(read.filter((name) => name !== 'Actions'));
  });
});

describe('ticks', () => {
  it('are on nothing the reading found and on what the user boxed or edited, and stay off what they unticked, whatever is taught, fixed or found later', async () => {
    const screen = await taughtScreen({ reading: unsureOf('Mire Dragon') });
    expect(ticked(screen)).toEqual([]);
    await boxed(screen, 'dragon');
    expect(ticked(screen)).toEqual(['Mire Dragon']);
    // Pointed at on the dragon, carried to every other: none of those is ticked for it.
    await pointedAtHitPoints(screen, 'dragon');
    expect([screen.named('Gloom Owl').fields.hp, ticked(screen)]).toEqual([1022, ['Mire Dragon']]);
    await screen.press(screen.button('Keep Mire Dragon'));
    await boxed(screen, 'owl');
    await screen.press(screen.frame(screen.named('Mire Dragon').id)?.querySelector('.asi-book-box__pick'));
    await screen.edit({ hp: 150 });
    expect(ticked(screen)).toEqual(['Gloom Owl']);
    await screen.press(screen.button('Deselect all'));
    await boxed(screen, 'wyrmling');
    expect(ticked(screen)).toEqual(['Mire Wyrmling']);
  });

  it('are set and taken from all at any time, each way greyed out where it does nothing', async () => {
    const screen = await taughtScreen();
    const off = (name: string): string | null => screen.button(name).getAttribute('aria-disabled');
    expect([off('Select all'), off('Deselect all')]).toEqual([null, 'true']);
    await boxed(screen, 'dragon');
    expect([off('Select all'), off('Deselect all')]).toEqual([null, null]);
    await screen.press(screen.button('Select all'));
    expect([ticked(screen).length, off('Select all'), off('Deselect all')]).toEqual([screen.draft().statblocks.length, 'true', null]);
  });
});

describe('Escape', () => {
  it('ends the box tool, and right after a box leaves nothing, however often it is pressed', async () => {
    const screen = await taughtScreen();
    await screen.press(screen.button('Add statblock'));
    expect([await screen.key('Escape'), screen.viewer().tool.kind]).toEqual([true, 'browse']);
    await boxed(screen, 'dragon');
    expect([await screen.key('Escape'), await screen.key('Escape'), await screen.key('Escape')]).toEqual([true, true, true]);
    expect(screen.sheet()).toBeNull();
    // Something else done since: the pick goes first, then what is open, then the key is no longer the screen's.
    await screen.press(screen.frame(screen.named('Gloom Owl').id)?.querySelector('.asi-book-box__pick'));
    expect([await screen.key('Escape'), await screen.key('Escape'), await screen.key('Escape')]).toEqual([true, true, false]);
  });
});

describe('Escape as Obsidian hears it, before anything on the page does', () => {
  it('closes the dialog over the book and leaves the statblocks open behind it', async () => {
    MotionGlobalConfig.skipAnimations = true;
    unloadAfterTest(() => { MotionGlobalConfig.skipAnimations = false; });
    const left = vi.fn(() => true);
    const screen = await taughtScreen();
    screen.keys.useEscape(left, 'tool');
    const escape = (): Promise<void> => screen.change(() => screen.keys.escape(new KeyboardEvent('keydown', { key: 'Escape' })));
    await screen.press(screen.button('Import choices'));
    await screen.change(() => Menu.shown?.items.find((item) => item.title === 'Import options')?.handler?.(new MouseEvent('click')));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    await escape();
    expect([document.querySelector('.asi-book-save-dialog[role="dialog"]'), left.mock.calls.length]).toEqual([null, 0]);
    await escape();
    expect(left).toHaveBeenCalledOnce();
  });
});

describe('the values the user set that a new rule of the book reads otherwise', () => {
  it('are all changed by one press, and all theirs again one step back', async () => {
    const names = ['Alpha', 'Beta', 'Gamma'];
    const rects = [[40, 40, 280, 200], [40, 220, 280, 380], [40, 400, 280, 560]] as const;
    const found = (hp: number): ReadStatblock[] => names.map((name, at) => read(`s${at}`, { parts: [{ page: 1, rect: rects[at] ?? rects[0] }] }, { name, hp }));
    const reading = (teaching: BookTeaching): TeachReply => {
      const pointed = teaching.fixes?.some((fix) => fix.value.kind === 'region') === true;
      const statblocks = found(pointed ? 40 : 30).map((statblock) => (statblock.fields.name === 'Alpha' && !pointed ? { ...statblock, doubts: [parseDoubt('field-check:hp')] } : statblock));
      return { ...taught(teaching), read: { template: null, statblocks } };
    };
    const screen = await taughtScreen({ found: reading(NO_TEACHING).read.statblocks, reading });
    const { book } = screen.extraction;
    await screen.change(() => {
      book.edit({ type: 'setField', id: 's1', key: 'hp', value: 25 });
      book.edit({ type: 'setField', id: 's2', key: 'hp', value: 20 });
    });
    await screen.press(screen.button('Keep Alpha'));
    // The wyrmling's hit points stand where Alpha's would.
    await screen.press(screen.frame(screen.named('Alpha').id)?.querySelector('.asi-book-box__pick'));
    await screen.press(screen.button('Point on page'));
    await screen.drag(1, [99, 59, 109, 67]);
    const hitPoints = (): unknown => names.map((name) => screen.named(name).fields.hp);
    expect(hitPoints()).toEqual([40, 25, 20]);
    await screen.press(screen.button('Change those too'));
    expect(hitPoints()).toEqual([40, 40, 40]);
    await screen.key('z', { ctrl: true });
    expect(hitPoints()).toEqual([40, 25, 20]);
  });
});
