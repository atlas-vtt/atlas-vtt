// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { boxesOf } from '../../src/scanJob/book/ground';
import type { OfferedPart } from '../../src/textReader/teach/boxes/boxTypes';
import { beastBook } from './ownScreenBook';
import { taughtScreen, type ScreenBook, type TaughtScreen } from './taughtScreen';

/** Where the reader takes a statblock the user boxed to go on is shown on the page, and is none of it until they say so. */

const HERE: OfferedPart = { page: 0, rect: [320, 60, 500, 120] };
const NEXT: OfferedPart = { page: 2, rect: [40, 40, 200, 90] };

/** The book of beasts, whose first statblock is offered `offers` with every reading but of more than one part. */
function book(offers: readonly OfferedPart[]): ScreenBook {
  const own = beastBook();
  return { ...own, teach: async (...asked) => {
    const reply = await own.teach?.(...asked);
    if (!reply) throw new Error('The book is not taught.');
    const taken = asked[1].boxes.some(({ parts }) => parts.length > 1);
    return { ...reply, read: { ...reply.read, statblocks: reply.read.statblocks.map((statblock, at) => (at === 0 && !taken ? { ...statblock, offers } : statblock)) } };
  } };
}

async function opened(offers: readonly OfferedPart[]): Promise<TaughtScreen> {
  vi.stubGlobal('ResizeObserver', class { observe(): void { /* nothing is laid out */ } disconnect(): void { /* nothing is watched */ } });
  vi.stubGlobal('activeWindow', window);
  const screen = await taughtScreen({ page: 0, book: book(offers) });
  await screen.change(() => { void screen.extraction.teacher?.readAgain(); });
  await screen.open('Marsh Hound');
  return screen;
}

const places = (screen: TaughtScreen): HTMLElement[] => [...screen.host.querySelectorAll<HTMLElement>('.asi-book-drawn-box--offered')];
const status = (screen: TaughtScreen): string => screen.host.querySelector('.asi-book-status')?.textContent ?? '';

describe('a place a statblock may go on at', () => {
  it('is outlined on its page while that statblock is shown, and is a part of it after one press', async () => {
    const screen = await opened([HERE]);
    const { id } = screen.named('Marsh Hound');
    expect([places(screen).length, boxesOf(screen.named('Marsh Hound')).parts.length]).toEqual([1, 1]);
    await screen.press(screen.frame(screen.named('Hill Boar').id)?.querySelector('.asi-book-box__pick'));
    expect(places(screen)).toHaveLength(0);
    await screen.press(screen.frame(id)?.querySelector('.asi-book-box__pick'));
    await screen.press(places(screen)[0]?.querySelector('button'));
    expect(boxesOf(screen.named('Marsh Hound')).parts.at(-1)).toEqual({ page: HERE.page, rect: HERE.rect });
    expect(places(screen)).toHaveLength(0);
  });

  it('is told where it stands on a page out of view, with the way there', async () => {
    const screen = await opened([NEXT]);
    expect([places(screen).length, status(screen)]).toEqual([0, 'There may be more of it on page 3.Show']);
    await screen.press([...screen.host.querySelectorAll('.asi-book-status button')].find((button) => button.textContent === 'Show'));
    expect(places(screen)).toHaveLength(1);
    expect(screen.sheet()).toBe('Marsh Hound');
  });
});
