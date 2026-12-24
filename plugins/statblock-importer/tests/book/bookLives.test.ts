import { expect, it } from 'vitest';
import { BookLives } from '../../src/book/BookLives';

const A = 'a'.repeat(64);

it('answers each of two forgets of one book asked for at once only once the book is forgotten', async () => {
  const lives = new BookLives();
  let open = (): void => undefined;
  // The book is being opened: what is asked for it waits for its turn.
  const opening = lives.run(A, lives.ticket(), () => new Promise<void>((resolve) => { open = resolve; }), () => undefined);
  const log: string[] = [];
  // Forgetting removes the book's files, which takes a while.
  const forget = (who: string): Promise<void> => lives.forget(A, async () => {
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    log.push(`${who} forgot it`);
  }).then(() => { log.push(`${who} answered`); });
  const both = Promise.all([forget('Atlas'), forget('the importer')]);
  open();
  await Promise.all([opening, both]);
  expect([log[0], log.slice(1).sort()]).toEqual(['the importer forgot it', ['Atlas answered', 'the importer answered']]);
  expect(lives.isForgetting(A)).toBe(false);
});

it('answers a forget at once once the lives ended, the book forgotten by none', async () => {
  const lives = new BookLives();
  let open = (): void => undefined;
  const opening = lives.run(A, lives.ticket(), () => new Promise<void>((resolve) => { open = resolve; }), () => undefined);
  let forgot = 0;
  const first = lives.forget(A, async () => { forgot += 1; });
  const second = lives.forget(A, async () => { forgot += 1; });
  lives.end();
  open();
  await Promise.all([opening, first, second]);
  expect([forgot, lives.isForgetting(A)]).toEqual([0, false]);
});
