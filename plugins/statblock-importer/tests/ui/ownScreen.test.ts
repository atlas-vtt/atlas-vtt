// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { BEASTS } from '../bookSchema/printedPage';
import { beastBook, wordsAt } from './ownScreenBook';
import { taughtScreen, type ScreenBook, type TaughtScreen } from './taughtScreen';

/** Lines of a beast on the page: its name, armour, hit points, speed, a heading and its bite. */
const LINES = 6;

/** The words in `rect` of the statblock's page dragged over with the pointer, from inside its frame. */
async function mark(screen: TaughtScreen, id: string, [x0, y0, x1, y1]: Rect): Promise<void> {
  const pick = screen.frame(id)?.querySelector('.asi-book-box__pick');
  // Pages of 600 points are shown 300 wide.
  const at = (type: string, x: number, y: number): void => { pick?.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x / 2, clientY: y / 2 })); };
  await screen.change(() => at('pointerdown', x0, y0));
  await screen.change(() => at('pointermove', x1, y1));
  await screen.change(() => at('pointerup', x1, y1));
}

async function type(screen: TaughtScreen, input: HTMLInputElement, text: string): Promise<void> {
  await screen.change(() => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await screen.change(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
}

const status = (screen: TaughtScreen): string => screen.host.querySelector('.asi-book-status')?.textContent ?? '';
const numbers = (screen: TaughtScreen): string[] => [...screen.host.querySelectorAll<HTMLInputElement>('.asi-number-row__value')].map((input) => input.value);
const choices = (screen: TaughtScreen): (string | null)[] => [...screen.host.querySelectorAll('.asi-mark-choice button')].map((button) => button.textContent);

async function opened(book: ScreenBook = beastBook()): Promise<TaughtScreen> {
  // The sheets of the print measure themselves; jsdom has no layout.
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* nothing is laid out */ } disconnect(): void { /* nothing is watched */ } });
  vi.stubGlobal('activeWindow', window);
  const screen = await taughtScreen({ page: 0, book });
  await screen.open('Marsh Hound');
  return screen;
}

describe('the screen of a book read by its own print', () => {
  it('shows what a token takes over the sheet and the print under it, and asks no game system and no template', async () => {
    const screen = await opened();
    expect(numbers(screen)).toEqual(['9', '13', '']);
    expect(screen.sheet()).toBe('Marsh Hound');
    expect(screen.host.querySelector('.asi-print')).not.toBeNull();
    expect(screen.host.textContent).not.toMatch(/template|system/i);
  });

  it('asks what words are once they are dragged over, and a value is set with the label the page prints, everywhere at once', async () => {
    const book = beastBook(BEASTS.map((beast) => ({ ...beast, speed: `${beast.speed} Lair 3` })));
    const screen = await opened(book);
    const { id } = screen.named('Marsh Hound');
    await mark(screen, id, wordsAt(book, 3, 'Lair 3'));
    expect(choices(screen)).toEqual(['Name', 'Value', 'New entry', 'Part of the one above', 'As printed']);
    await screen.press(screen.button('Value'));
    const label = screen.host.querySelector<HTMLInputElement>('.asi-mark-choice input');
    expect(label?.value).toBe('Lair');
    if (label) await type(screen, label, 'Lair');
    const key = screen.draft().schema?.templates[0]?.fields.find((field) => field.label === 'Lair')?.key ?? '';
    expect(screen.draft().statblocks.map(({ fields }) => String(fields[key]))).toEqual(['3', '3', '3', '3', '3']);
    expect(status(screen)).toContain('Changed in 5 statblocks.');
    await screen.press(screen.button('Undo'));
    expect(screen.draft().schema?.templates[0]?.fields.map((field) => field.label)).not.toContain('Lair');
  });

  it('sets the lines dragged over as printed in that statblock alone, the token keeping its numbers', async () => {
    const book = beastBook();
    const screen = await opened(book);
    const before = screen.draft().statblocks.map(({ fields }) => fields);
    const [first, last] = [wordsAt(book, 1, 'Armour'), wordsAt(book, 3, '40 ft.')];
    await mark(screen, screen.named('Marsh Hound').id, [first[0], first[1], last[2] + 40, last[3]]);
    await screen.press(screen.button('As printed'));
    expect(Object.values(screen.draft().statblocks[0]?.fields ?? {})).toContain('Armour 13 (hide)\nHit Points 9 (2d8)\nSpeed 40 ft.');
    expect(numbers(screen)).toEqual(['9', '13', '']);
    expect(screen.draft().statblocks.slice(1).map(({ fields }) => fields)).toEqual(before.slice(1));
    expect(status(screen)).toContain('Changed in 1 statblock.');
    await screen.press(screen.button('Undo'));
    expect(screen.draft().statblocks.map(({ fields }) => fields)).toEqual(before);
  });

  it('has a number pointed at once for the book, and says so', async () => {
    const book = beastBook(BEASTS.map((beast) => ({ ...beast, bite: `${beast.bite} Haste ${beast.speed.slice(0, 1)}.` })));
    const screen = await opened(book);
    expect(numbers(screen)[2]).toBe('');
    // Three such buttons stand under each other: each goes by its number's name, not by the tooltip they share.
    const point = screen.button('Point at it on the page: Initiative');
    expect(point.getAttribute('aria-labelledby')).toBeNull();
    await screen.press(point);
    expect(status(screen)).toContain('Click the Initiative of Marsh Hound on the page.');
    const [x0, y0, x1, y1] = wordsAt(book, 3, '40');
    await screen.drag(0, [x0 + 2, y0, x1 - 2, y1]);
    expect(numbers(screen)[2]).not.toBe('');
    expect(screen.draft().statblocks.filter(({ fields }) => fields.initiative !== undefined)).toHaveLength(BEASTS.length);
  });

  it('keeps a number typed for a token on its own statblock', async () => {
    const screen = await opened();
    const [hits] = screen.host.querySelectorAll<HTMLInputElement>('.asi-number-row__value');
    if (hits) await type(screen, hits, '30');
    expect(screen.draft().statblocks.map(({ fields }) => fields.hp)).toEqual([30, 13, 4, 18, 22]);
    expect(screen.extraction.teacher?.taught?.corrections ?? []).toEqual([]);
  });

  it('offers the place of a number typed to the others, and takes it there at once where it is printed once', async () => {
    const book = beastBook();
    const screen = await opened(book);
    const [, , initiative] = screen.host.querySelectorAll<HTMLInputElement>('.asi-number-row__value');
    const offer = (): Element | undefined => [...screen.host.querySelectorAll('.asi-number-row button')].find((button) => button.textContent === 'In all others');
    expect(offer()).toBeUndefined();
    if (initiative) await type(screen, initiative, '7');
    expect(offer()).toBeUndefined();
    if (initiative) await type(screen, initiative, '40');
    expect(screen.draft().statblocks.filter(({ fields }) => fields.initiative !== undefined)).toHaveLength(1);
    await screen.press(offer());
    expect(screen.draft().statblocks.map(({ fields }) => fields.initiative)).toEqual([40, 20, 30, 50, 40]);
    expect([offer(), status(screen)]).toEqual([undefined, expect.stringContaining('Changed in 4 statblocks.')]);
  });

  it('asks which one is meant where a number typed is printed more than once', async () => {
    const beasts = BEASTS.map((beast, at) => (at === 0 ? { ...beast, speed: '13 ft.' } : beast));
    const screen = await opened(beastBook(beasts));
    const [, , initiative] = screen.host.querySelectorAll<HTMLInputElement>('.asi-number-row__value');
    if (initiative) await type(screen, initiative, '13');
    await screen.press(screen.button('In all others'));
    expect(status(screen)).toContain('Click the Initiative of Marsh Hound on the page.');
    expect(screen.extraction.teacher?.taught?.corrections ?? []).toEqual([]);
  });

  it('says of a box over two statblocks read as one that each wants its own, and no more once the user finds it right', async () => {
    const screen = await opened(beastBook(BEASTS, 2));
    const said = 'There may be two statblocks in this box. Draw a box around each.';
    expect([screen.draft().statblocks.length, status(screen)]).toEqual([BEASTS.length - 1, said]);
    await screen.press(screen.button('Approve'));
    expect(status(screen)).not.toContain(said);
    await screen.press(screen.frame(screen.named('Hill Boar').id)?.querySelector('.asi-book-box__pick'));
    expect(status(screen)).not.toContain(said);
  });

  it('keeps the rows of the token in their place whatever is left to check', async () => {
    const screen = await opened(beastBook(BEASTS, 2));
    const over = (): (string | null)[] => [...(screen.host.querySelector('.asi-numbers')?.parentElement?.children ?? [])].map((child) => child.className.split(' ')[0] ?? null);
    const before = over();
    await screen.press(screen.button('Approve'));
    expect([over(), [...screen.host.querySelectorAll('.asi-back-bar button')].map((button) => button.textContent)]).toEqual([before, ['Statblocks', 'Page 1']]);
  });

  it('says of a statblock that keeps its reading that the book reads it otherwise by now, and reads it anew once asked', async () => {
    const screen = await opened();
    const { id } = screen.named('Marsh Hound');
    // Its box ticked it; ticked by the user it keeps what was read.
    for (let press = 0; press < 2; press++) await screen.change(() => screen.extraction.book.edit({ type: 'toggle', id }));
    const { schema, statblocks } = screen.draft();
    await screen.change(() => screen.extraction.book.edit({ type: 'teach', template: null, ...(schema ? { schema } : {}), statblocks: statblocks.map((statblock) => ({ ...statblock, of: statblock.id, templateId: statblock.templateId ?? '', fields: { ...statblock.read, speed: '9 ft.' } })) }));
    expect([screen.named('Marsh Hound').fields.speed, screen.named('Cave Crab').fields.speed]).toEqual(['40 ft.', '9 ft.']);
    expect(status(screen)).toContain('kept as you left it');
    await screen.press(screen.button('Read it anew'));
    expect([screen.named('Marsh Hound').otherwise, status(screen)]).toEqual([undefined, expect.not.stringContaining('kept as you left it')]);
  });

  it('puts the question away with Escape, saying nothing of the words', async () => {
    const book = beastBook();
    const screen = await opened(book);
    await mark(screen, screen.named('Cave Crab').id, wordsAt(book, LINES + 3, '20 ft.'));
    expect(choices(screen)).toHaveLength(5);
    expect(await screen.key('Escape')).toBe(true);
    expect([choices(screen), screen.extraction.teacher?.taught?.corrections ?? []]).toEqual([[], []]);
  });
});
