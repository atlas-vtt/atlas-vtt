import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HttpRequest, HttpResponse } from '../../../../src/app/account/http.ts';
import { SAVED_BOOK_DAYS, type SavedBook } from '../../../../src/app/online/protocol/index.ts';
import { BookDeletes, DELETE_AGAIN_MS, forgetSavedBooks, keepBookDeletes, type BookDelete } from '../../../../src/app/online/gm/savedBooks/bookDeletes.ts';
import { BookRoutes } from '../../../../src/app/online/gm/savedBooks/bookRoutes.ts';

const CODE = 'abcdefghijklmnopqrstuvwxyz';
const OTHER = 'zyxwvutsrqponmlkjihgfedcba';
const ANA = 'anaanaanaanaanaanaan';
const BOOK = { v: 1, gmLevel: 30, messages: [], found: [] } as unknown as SavedBook;
const DAY = 24 * 60 * 60 * 1000;

/** The server, answering each request with the next status of `statuses` (the last one again), or throwing for 0. */
function server(...statuses: number[]): { http: (request: HttpRequest) => Promise<HttpResponse>; asked: HttpRequest[] } {
  const asked: HttpRequest[] = [];
  return {
    asked,
    http: (request) => {
      asked.push(request);
      const status = statuses.length > 1 ? statuses.shift()! : statuses[0]!;
      return status === 0 ? Promise.reject(new Error('offline')) : Promise.resolve({ status, json: null });
    },
  };
}

const account = (token: string | null = 'tok'): { token: () => string | null; signedOutByServer: () => void; signedOut: number } => {
  const kept = { signedOut: 0, token: () => token, signedOutByServer: () => void (kept.signedOut += 1) };
  return kept;
};

describe('the routes of the players\' saved books', () => {
  it('put a book and delete books with the account\'s token, at the fixed table server', async () => {
    const { http, asked } = server(204);
    const routes = new BookRoutes(http, 'https://play.atlas-vtt.dev', account());
    expect(await routes.save(CODE, ANA, { book: BOOK })).toBe('taken');
    expect(await routes.remove(CODE, ANA)).toBe('taken');
    expect(await routes.remove(CODE)).toBe('taken');
    expect(asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `PUT https://play.atlas-vtt.dev/api/tables/${CODE}/books/${ANA}`,
      `DELETE https://play.atlas-vtt.dev/api/tables/${CODE}/books/${ANA}`,
      `DELETE https://play.atlas-vtt.dev/api/tables/${CODE}/books`,
    ]);
    expect(asked.every(({ authorization }) => authorization === 'Bearer tok')).toBe(true);
    expect(asked[0]?.json).toEqual({ book: BOOK });
  });

  it('hear an older server in a 404 or 405, try again later on anything else, and sign out where the token was refused', async () => {
    const answers = [];
    for (const status of [404, 405, 413, 429, 500, 0, 401]) {
      const who = account();
      answers.push([status, await new BookRoutes(server(status).http, 'https://x', who).save(CODE, ANA, { book: BOOK }), who.signedOut]);
    }
    expect(answers).toEqual([[404, 'never', 0], [405, 'never', 0], [413, 'later', 0], [429, 'later', 0], [500, 'later', 0], [0, 'later', 0], [401, 'later', 1]]);
  });

  it('ask nothing while signed out', async () => {
    const { http, asked } = server(204);
    expect(await new BookRoutes(http, 'https://x', account(null)).remove(CODE)).toBe('later');
    expect(asked).toEqual([]);
  });
});

describe('saved books the GM gave up', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Deletions kept as this device's data keeps them. */
  function kept(start: readonly BookDelete[] = []): { store: { read: () => readonly BookDelete[]; write: (next: readonly BookDelete[]) => void }; now: () => readonly BookDelete[] } {
    let list = start;
    return { store: { read: () => list, write: (next) => void (list = next) }, now: () => list };
  }

  it('are deleted on the server at once, and forgotten here once it took them', async () => {
    const { http, asked } = server(204);
    const { store, now } = kept();
    const deletes = new BookDeletes(new BookRoutes(http, 'https://x', account()), store, () => 1_000);
    deletes.add(CODE, ANA);
    await vi.waitFor(() => expect(now()).toEqual([]));
    expect(asked.map(({ url }) => url)).toEqual([`https://x/api/tables/${CODE}/books/${ANA}`]);
  });

  it('are kept while the server cannot be reached or the GM is signed out, and asked for again later', async () => {
    vi.useFakeTimers();
    const offline = server(0, 204);
    const { store, now } = kept();
    let token: string | null = null;
    const timers = { now: () => Date.now(), setTimer: (run: () => void, ms: number) => globalThis.setTimeout(run, ms) as unknown as number, clearTimer: (timer: number) => globalThis.clearTimeout(timer) };
    const stop = keepBookDeletes({ token: () => token, signedOutByServer: () => undefined }, store, offline.http, timers);
    forgetSavedBooks(CODE);
    forgetSavedBooks(OTHER, ANA);
    await vi.advanceTimersByTimeAsync(0);
    expect(now().map(({ code, player }) => [code, player])).toEqual([[CODE, undefined], [OTHER, ANA]]);
    expect(offline.asked).toEqual([]);
    token = 'tok';
    await vi.advanceTimersByTimeAsync(DELETE_AGAIN_MS);
    expect(offline.asked).toHaveLength(2);
    expect(now()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(DELETE_AGAIN_MS);
    expect(now()).toEqual([]);
    stop();
    forgetSavedBooks(CODE);
    expect(now()).toEqual([]);
  });

  it('are dropped where the server never takes them, and after the days it keeps a book anyway', async () => {
    const { http, asked } = server(404);
    const { store, now } = kept([{ code: CODE, at: 0 }, { code: OTHER, at: 10 * DAY }]);
    await new BookDeletes(new BookRoutes(http, 'https://x', account()), store, () => (SAVED_BOOK_DAYS * DAY) + 1).retry();
    expect(now()).toEqual([]);
    expect(asked.map(({ url }) => url)).toEqual([`https://x/api/tables/${OTHER}/books`]);
  });

  it('of a whole table take the place of those of its players', () => {
    const { http } = server(0);
    const { store, now } = kept();
    const deletes = new BookDeletes(new BookRoutes(http, 'https://x', account()), store, () => 5);
    deletes.add(CODE, ANA);
    deletes.add(OTHER, ANA);
    deletes.add(CODE);
    expect(now().map(({ code, player }) => [code, player])).toEqual([[OTHER, ANA], [CODE, undefined]]);
  });
});
