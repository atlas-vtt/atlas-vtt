import { describe, expect, it } from 'vitest';
import type { PlayOrder } from '@/app/online/gm/assets/assetUses.ts';
import { ORDER_AGAIN_MS, PlayRefs } from '@/app/online/gm/sound/playRefs.ts';
import type { SoundRefs } from '@/app/online/gm/sound/soundRefs.ts';
import type { SoundInfo, TableSound } from '@/app/sound/soundTypes';

const MINUTE = 60_000;
const track = (key: string): SoundInfo => ({ key, frames: 48_000 * 60, gainDb: 0 });

describe('the order a list goes up in', () => {
  it('follows a list of two tracks as it moves on, though no later track waits', () => {
    let now = 0;
    const timers: { at: number; run: () => void }[] = [];
    const orders: PlayOrder[] = [];
    const table: TableSound = {
      revision: 1, silenced: false, silenceFade: { at: 0, ms: 0 }, outgoing: [], layers: [], outgoingLayers: [],
      music: { tracks: [track('first'), track('second')], seed: 1, shuffle: false, startAt: 0, gainDb: 0, fade: { at: 0, ms: 0 } },
    };
    const refs = new PlayRefs({
      refs: { settled: () => true, named: () => true, known: (key: string) => key, wireKey: (key: string) => key } as unknown as SoundRefs,
      timers: { now: () => now, setTimer: (run, ms) => timers.push({ at: now + ms, run }), clearTimer: () => undefined },
      table: () => table, now: () => now, attached: () => true, again: () => undefined, playOrder: (order) => orders.push(order),
    });
    refs.told();
    expect(orders.at(-1)).toEqual({ now: ['first'], next: ['second'], later: [] });
    while (now < MINUTE + ORDER_AGAIN_MS) {
      now += ORDER_AGAIN_MS;
      for (const timer of timers.splice(0)) if (timer.at <= now) timer.run(); else timers.push(timer);
    }
    expect(orders.at(-1)).toEqual({ now: ['second'], next: ['first'], later: [] });
  });
});
