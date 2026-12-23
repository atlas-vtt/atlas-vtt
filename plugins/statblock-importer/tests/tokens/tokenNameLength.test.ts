import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { draw, importInto, shelf } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a token with a very long name', () => {
  it('reaches Atlas under as much of its name as a file name holds, and is not renamed by the next import', async () => {
    const books = shelf();
    const { work, sessions } = await books.open('a');
    const long = `Ancient ${'very '.repeat(44)}red dragon`;
    draw(work, long);
    await importInto(work, 'c1');
    await work.book.save();
    const made = [...books.atlas.held.values()].map((token) => token.name);
    expect([long.length > 200, made, books.atlas.calls.filter((call) => call.startsWith('update'))]).toEqual([true, [long.slice(0, 120).trim()], []]);
    await sessions.dispose();
  });
});
