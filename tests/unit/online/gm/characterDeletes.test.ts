import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import type { HttpRequest } from '../../../../src/app/account/http';
import { keepBookDeletes, readBookDeletes, DELETE_AGAIN_MS, type BookDelete } from '../../../../src/app/online/gm/savedBooks/bookDeletes';
import { FAKE_LINK, fakeCampaigns } from './fakeSeats';

const ANA = 'a'.repeat(20);
const BEN = 'b'.repeat(20);
const tag = (id: string): string => createHash('sha256').update(FAKE_LINK + ':' + id).digest('hex');
const seatsOf = (): ReturnType<typeof fakeCampaigns> => fakeCampaigns([{ id: ANA, name: 'Ana', characters: ['one', 'two'] }, { id: BEN, name: 'Ben' }]);
let stop: () => void;

function start(token: () => string | null): { kept(): readonly BookDelete[]; asked: HttpRequest[] } {
  vi.useFakeTimers();
  let list: readonly BookDelete[] = [];
  const asked: HttpRequest[] = [];
  const timers = { now: Date.now, setTimer: (run: () => void, ms: number) => Number(setTimeout(run, ms)), clearTimer: (timer: number) => clearTimeout(timer) };
  stop = keepBookDeletes({ token, signedOutByServer: () => undefined }, { read: () => list, write: (next) => void (list = next) }, (request) => {
    asked.push(request);
    return Promise.resolve({ status: 404, json: null });
  }, timers);
  return { kept: () => list, asked };
}

afterEach(() => {
  stop?.();
  vi.useRealTimers();
});

it('queues each character separately and cancels only the one given back, even during a retry', async () => {
  let token: string | null = null;
  const { kept, asked } = start(() => token);
  const { seats } = seatsOf();
  seats.setOwner('one', null);
  seats.setOwner('two', BEN);
  await vi.advanceTimersByTimeAsync(0);
  expect(readBookDeletes(kept())).toEqual(['one', 'two'].map((id) => ({ code: FAKE_LINK, player: ANA, characterTag: tag(id) })));
  token = 'token';
  vi.advanceTimersByTime(DELETE_AGAIN_MS);
  expect(asked).toHaveLength(1);
  seats.setOwner('two', ANA);
  await vi.advanceTimersByTimeAsync(DELETE_AGAIN_MS);
  expect(asked.map(({ method, json }) => [method, json])).toEqual([
    ['POST', { characterTag: tag('one') }], ['POST', { characterTag: tag('two') }],
  ]);
  expect(asked[0]?.url.endsWith('/' + ANA + '/character')).toBe(true);
  expect(asked[1]?.url.endsWith('/' + BEN + '/character')).toBe(true);
  expect(kept()).toEqual([]);
});

it('ignores a malformed tag instead of deleting a whole player or campaign', () => {
  expect(readBookDeletes([{ code: FAKE_LINK, player: ANA, characterTag: 'bad' }, { code: FAKE_LINK, characterTag: tag('one') }, { code: FAKE_LINK, player: BEN }])).toEqual([{ code: FAKE_LINK, player: BEN }]);
});

it('does nothing for an unknown player, an unchanged owner or a file arriving from elsewhere', async () => {
  const { seats, files } = seatsOf();
  const { asked } = start(() => 'token');
  seats.setOwner('one', ANA);
  seats.setOwner('two', 'z'.repeat(20));
  files.change('c1', (stored) => ({ ...stored, players: {} }));
  await vi.advanceTimersByTimeAsync(0);
  expect(asked).toEqual([]);
});
