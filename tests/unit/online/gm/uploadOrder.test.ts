import { describe, expect, it } from 'vitest';
import { ASSET_RANKS, ASSET_USES, pyramidRank, type AssetUse } from '@/app/online/gm/assets/assetUses.ts';
import { UploadQueue } from '@/app/online/gm/assets/uploadQueue.ts';
import { heardFrom, PlayRefs } from '@/app/online/gm/sound/playRefs.ts';
import type { SoundRefs } from '@/app/online/gm/sound/soundRefs.ts';
import type { MusicPlay, TableSound } from '@/app/sound/soundTypes';

const NOW = 1_000_000;
/** Ten seconds into the first of the tracks. */
const music = (mood: string, tracks: number, fade = { at: 0, ms: 0 }): MusicPlay =>
  ({ tracks: Array.from({ length: tracks }, (_, index) => ({ key: `${mood} ${index + 1}`, frames: 200 * 48_000, gainDb: 0 })), seed: 1, shuffle: false, startAt: NOW - 10_000, gainDb: 0, fade });
const sound = (over: Partial<TableSound>): TableSound => ({ revision: 1, silenced: false, silenceFade: { at: 0, ms: 0 }, music: null, outgoing: [], layers: [], outgoingLayers: [], ...over });

/** What goes up, piece by piece, of the assets asked for in this order, a sound in two pieces. */
function order(uses: Readonly<Record<string, Pick<AssetUse, 'rank'>>>, table: TableSound): string[] {
  const queue = new UploadQueue();
  const heard = heardFrom(table, NOW);
  const sounds = new Set([...heard.now, ...heard.next, ...heard.later]);
  queue.playOrder(heard);
  for (const [id, { rank }] of [...Object.entries(uses), ...[...sounds].map((id): [string, Pick<AssetUse, 'rank'>] => [id, ASSET_USES.stagedAudio])]) {
    queue.note({ id, hash: id, size: 1, mime: '', kind: 'image', rank, handed: true, source: null }).state = 'queued';
  }
  const went: string[] = [];
  for (let entry = queue.next(NOW); entry !== undefined; entry = queue.next(NOW)) {
    const starts = sounds.has(entry.id) && entry.next === 0;
    went.push(starts ? `${entry.id}, start` : entry.id);
    if (starts) entry.next = 1;
    else entry.state = 'stored';
  }
  // The start of a sound that is not heard yet is followed by its rest: said once
  return went.filter((piece) => heard.now.some((id) => piece.startsWith(id)) || !piece.endsWith(', start'));
}

describe('the order players are sent things in', () => {
  it('is what is heard now, the map and the tokens they see, what is heard next, then everything else', () => {
    const table = sound({ music: music('Battle', 6), outgoing: [music('Tavern', 3, { at: NOW - 100, ms: 3000 })] });
    expect(order({
      'a scene open beside it': { rank: ASSET_RANKS.staged },
      'a mood the scene links': ASSET_USES.audio,
      'a handout': ASSET_USES.image,
      'the map\'s video': ASSET_USES.video,
      'the map, close up': { rank: pyramidRank('presented', true) },
      'another floor\'s map': { rank: pyramidRank('watched', false) },
      'a token': ASSET_USES.art,
      'the map': { rank: pyramidRank('presented', false) },
    }, table)).toEqual([
      'Battle 1, start',
      'the map', 'a token',
      'Battle 1', 'Battle 2', 'Battle 3', 'Battle 4',
      'another floor\'s map', 'the map, close up', 'the map\'s video', 'a handout', 'a mood the scene links',
      'Battle 5', 'Battle 6', 'Tavern 1', 'Tavern 2', 'Tavern 3',
      'a scene open beside it',
    ]);
  });

  it('leaves a sound the GM stopped until nothing else waits', () => {
    expect(order({ 'a handout': ASSET_USES.image, 'the map': ASSET_USES.map }, sound({ silenced: true, music: music('Battle', 2) })))
      .toEqual(['the map', 'a handout', 'Battle 1', 'Battle 2']);
  });
});

describe('looking again at which tracks are near', () => {
  it.each([
    ['a list that plays', sound({ music: music('Battle', 6) }), 1],
    ['a sound the GM stopped', sound({ silenced: true, music: music('Battle', 6) }), 0],
    ['a mood that is leaving, with nothing after it', sound({ outgoing: [music('Tavern', 6, { at: NOW - 100, ms: 3000 })] }), 0],
  ])('waits only where the list moves on: %s', (_name, table, waits) => {
    const waiting = new Set<number>();
    const timers = { now: () => NOW, setTimer: () => (waiting.add(waiting.size + 1), waiting.size), clearTimer: (id: number) => void waiting.delete(id) };
    const refs = { settled: () => true, named: () => true, known: () => ({}), wireKey: (key: string) => key } as unknown as SoundRefs;
    const play = new PlayRefs({ refs, timers, table: () => table, now: () => NOW, attached: () => true, again: () => undefined, playOrder: () => undefined });
    play.told();
    expect(waiting.size).toBe(waits);
    play.stop();
  });
});
