// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { CampaignPlay } from '../../../../src/app/campaigns/campaignPlay';
import type { WorldMapAnswer } from '../../../../src/app/online/gm/book/worldMapGate.ts';
import { setPlayerTokenSource } from '../../../../src/app/characters/playerTokens';
import { campaignWorldMapGate } from '../../../../src/app/plugin/campaignWorldMapGate';
import { AssetService } from '../../../../src/app/services/AssetService';
import { STALLED_JOB_MS } from '../../../../src/app/services/latestRequestQueue';
import { SettingsService } from '../../../../src/app/services/SettingsService';
import { tableControlsStore } from '../../../../src/app/stores/tableControlsStore';
import { ART, editScene, path } from '../../../helpers/worldMapVault';
import type { InMemoryApp } from '../../../mocks/inMemoryVault';
import { memoryCampaigns } from '../../../mocks/memoryCampaigns';
import { CAL_PNG, decode, litWorld, worldMemories } from './litWorld.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  tableControlsStore.setState({ playMode: 'table' });
});

/** Two campaigns with the same world map (`two`'s another where it is named): in `one` Ana and Ben explored it, in `two` Cal. */
async function twoCampaigns(two = 'world'): Promise<{ memory: InMemoryApp; play: CampaignPlay; gate: ReturnType<typeof campaignWorldMapGate> }> {
  const memory = await litWorld();
  await memory.app.vault.createBinary(`${worldMemories('two')}/cal.png`, CAL_PNG.buffer);
  const play = CampaignPlay.forApp(memory.app);
  play.play('one');
  const campaigns = memoryCampaigns([{ id: 'one', name: 'one', createdAt: 1, worldMap: 'world' }, { id: 'two', name: 'two', createdAt: 1, worldMap: two }, { id: 'none', name: 'none', createdAt: 1 }]);
  return { memory, play, gate: campaignWorldMapGate(memory.app, () => play, () => campaigns, decode) };
}

/** How often the scene file at `scene` was read. */
const readsOf = (memory: InMemoryApp, scene: string): number => vi.mocked(memory.app.vault.cachedRead).mock.calls.filter(([file]) => file.path === scene).length;

/** How often the text of the scene file at `scene` was parsed by `parse`. */
const parsesOf = (memory: InMemoryApp, parse: { mock: { calls: unknown[][] } }, scene: string): number => parse.mock.calls.filter(([text]) => text === memory.files.get(scene)).length;

const keysOf = (answer: WorldMapAnswer): string[] => (answer === null || answer === 'no-image' ? [] : answer.levels.map((level) => level.key));

/**
 * Holds the next read of the scene file at `held` as a slow disk would, until `release`: `reached` once
 * a read waits there. It reads the file as it was when asked.
 */
function holdRead(memory: InMemoryApp, held: string): { reached: Promise<void>; release: () => void } {
  const read = vi.mocked(memory.app.vault.cachedRead).getMockImplementation()!;
  let release = (): void => undefined;
  let arrive = (): void => undefined;
  const released = new Promise<void>((resolve) => { release = resolve; });
  const reached = new Promise<void>((resolve) => { arrive = resolve; });
  let holding = true;
  vi.mocked(memory.app.vault.cachedRead).mockImplementation(async (file: TFile) => {
    const text = read(file);
    if (!holding || file.path !== held) return text;
    holding = false;
    arrive();
    await released;
    return text;
  });
  return { reached, release };
}

/** Lets every read that is not held run to its end. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The answer of a read asked for while one is held, which starts once the held one has run `STALLED_JOB_MS` (fake timers). */
async function advanced(asked: Promise<WorldMapAnswer>): Promise<WorldMapAnswer> {
  await vi.advanceTimersByTimeAsync(STALLED_JOB_MS);
  return asked;
}

/** Whose memories of the world map an answer carries. */
function remembering(answer: WorldMapAnswer): string[] {
  const memories = answer === null || answer === 'no-image' ? undefined : answer.levels[0]?.veil?.memory?.memories;
  return memories === undefined || 'party' in memories ? [] : [...memories.own.keys()].sort();
}

it('says the world map changed where whose a token is did', async () => {
  const { gate } = await twoCampaigns();
  const changed = vi.fn();
  const stop = gate.onChange(changed);
  setPlayerTokenSource({ isPlayers: () => true, subscribe: () => () => undefined });
  expect(changed).toHaveBeenCalledTimes(1);
  stop();
  setPlayerTokenSource(null);
  expect(changed).toHaveBeenCalledTimes(1);
});

describe('reads of the campaign\'s world map that overlap', () => {
  it('each read the memories of the campaign played when it was asked for', async () => {
    const { memory, play, gate } = await twoCampaigns();
    const { reached, release } = holdRead(memory, path('World'));
    const first = gate.worldMap();
    await reached;
    play.play('two');
    const second = gate.worldMap();
    await settle();
    release();
    expect(remembering(await first)).toEqual(['ana', 'ben']);
    expect(remembering(await second)).toEqual(['cal']);
  });

  it('leave the scenes of the read asked for last watched, even when an earlier one ends after it', async () => {
    const { memory, gate } = await twoCampaigns();
    const heard = vi.fn();
    gate.onChange(heard);
    const { reached, release } = holdRead(memory, path('World'));
    const first = gate.worldMap();
    await reached;
    // Meanwhile the GM shows players the way into the secret cave.
    editScene(memory, 'World', (scene) => { delete scene.state.objects.pins['pin-1']!.gmOnly; });
    const second = gate.worldMap();
    await settle();
    release();
    await Promise.all([first, second]);
    memory.emit('modify', new TFile(path('Secret')));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('come to one more read, however often asked for while one runs, which answers them all', async () => {
    const { memory, gate } = await twoCampaigns();
    const trees = vi.spyOn(AssetService.getInstance(memory.app), 'getAssetById');
    const { reached, release } = holdRead(memory, path('World'));
    const asked = [gate.worldMap()];
    await reached;
    for (let ask = 0; ask < 9; ask++) asked.push(gate.worldMap());
    release();
    const answers = await Promise.all(asked);
    expect(trees).toHaveBeenCalledTimes(2);
    expect(answers.map(keysOf).every((keys) => keys[0] === 'world')).toBe(true);
  });

  it('start the next once one that never ends has run a while, and the late one leaves the next one\'s files watched', async () => {
    const { memory, play, gate } = await twoCampaigns('house');
    const heard = vi.fn();
    gate.onChange(heard);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { reached, release } = holdRead(memory, path('World'));
    const stuck = gate.worldMap();
    await reached;
    play.play('two');
    const next = gate.worldMap();
    await vi.advanceTimersByTimeAsync(STALLED_JOB_MS);
    expect(keysOf(await next)).toEqual(['house']);
    release();
    await stuck;
    heard.mockClear();
    memory.emit('modify', new TFile(path('World')));
    expect(heard).not.toHaveBeenCalled();
    memory.emit('modify', new TFile(path('House')));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('leave the reads of the one that started after it to it alone when one that ran a while ends late: its scenes and the image it waits for', async () => {
    const { memory, play, gate } = await twoCampaigns('secret');
    const heard = vi.fn();
    gate.onChange(heard);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { reached, release } = holdRead(memory, path('World'));
    const stuck = gate.worldMap();
    await reached;
    play.play('two');
    const next = gate.worldMap();
    await vi.advanceTimersByTimeAsync(STALLED_JOB_MS);
    expect(keysOf(await next)).toEqual(['secret']);
    release();
    await stuck;
    const parse = vi.spyOn(JSON, 'parse');
    expect(keysOf(await gate.worldMap())).toEqual(['secret']);
    expect(parsesOf(memory, parse, path('Secret'))).toBe(0);
    // The secret cave's image goes, and the late read must not forget that its coming brings the map back.
    await memory.app.fileManager.trashFile(memory.app.vault.getAbstractFileByPath(`${ART}/secret.webp`)!);
    expect(await gate.worldMap()).toBe('no-image');
    const late = holdRead(memory, path('World'));
    play.play('one');
    const stuckAgain = gate.worldMap();
    await late.reached;
    play.play('two');
    expect(await advanced(gate.worldMap())).toBe('no-image');
    late.release();
    await stuckAgain;
    heard.mockClear();
    await memory.app.vault.create(`${ART}/secret.webp`, 'IMG');
    memory.emit('create', new TFile(`${ART}/secret.webp`));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('watch nothing of a late one\'s campaign once the campaign played has no world map', async () => {
    const { memory, play, gate } = await twoCampaigns();
    const heard = vi.fn();
    gate.onChange(heard);
    await memory.app.fileManager.trashFile(memory.app.vault.getAbstractFileByPath(`${ART}/town.webp`)!);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { reached, release } = holdRead(memory, path('World'));
    const stuck = gate.worldMap();
    await reached;
    play.play('none');
    expect(await advanced(gate.worldMap())).toBeNull();
    release();
    await stuck;
    heard.mockClear();
    await memory.app.vault.create(`${ART}/town.webp`, 'IMG');
    memory.emit('create', new TFile(`${ART}/town.webp`));
    memory.emit('modify', new TFile(path('Town')));
    expect(heard).not.toHaveBeenCalled();
  });

  it('let go of what they read once the campaign played has no world map', async () => {
    const { memory, play, gate } = await twoCampaigns();
    await gate.worldMap();
    play.play('none');
    expect(await gate.worldMap()).toBeNull();
    const parse = vi.spyOn(JSON, 'parse');
    play.play('one');
    await gate.worldMap();
    expect(parsesOf(memory, parse, path('World'))).toBeGreaterThan(0);
  });
});

describe('a scene of the world map without artwork', () => {
  it('is not looked into again at every read while nothing could have brought it an image', async () => {
    const { memory, gate } = await twoCampaigns();
    expect(keysOf(await gate.worldMap())).toEqual(['world', 'town', 'house']);
    const parse = vi.spyOn(JSON, 'parse');
    const before = readsOf(memory, path('Bare'));
    for (let read = 0; read < 3; read++) await gate.worldMap();
    expect(parsesOf(memory, parse, path('Bare'))).toBe(0);
    expect(readsOf(memory, path('Bare')) - before).toBe(3);
  });

  it('is the world map again on the next save of its scene once its image is back, or as soon as the image comes', async () => {
    const { memory, gate } = await twoCampaigns();
    const heard = vi.fn();
    gate.onChange(heard);
    const image = `${ART}/world.webp`;
    const lose = async (): Promise<void> => {
      await memory.app.fileManager.trashFile(memory.app.vault.getAbstractFileByPath(image)!);
      expect(await gate.worldMap()).toBe('no-image');
    };
    expect(keysOf(await gate.worldMap())[0]).toBe('world');
    // Deleted and read again, then restored with the same bytes unheard, and the GM saves the world map's scene.
    await lose();
    await memory.app.vault.create(image, 'IMG');
    memory.emit('modify', new TFile(path('World')));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(keysOf(await gate.worldMap())[0]).toBe('world');
    // Lost again, and brought back by a sync: the image's own coming is heard.
    await lose();
    await memory.app.vault.create(image, 'IMG');
    memory.emit('create', new TFile(image));
    expect(heard).toHaveBeenCalledTimes(2);
    expect(keysOf(await gate.worldMap())[0]).toBe('world');
  });
});

describe('a change the world map follows', () => {
  it('is a player\'s memory of one of its floors saved, and nothing saved beside it', async () => {
    const { memory, gate } = await twoCampaigns();
    const heard = vi.fn();
    gate.onChange(heard);
    await gate.worldMap();
    memory.emit('modify', new TFile(`${worldMemories('one')}/ana.png`));
    expect(heard).toHaveBeenCalledTimes(1);
    // Another campaign's memories are not the world map's while this one is played.
    memory.emit('create', new TFile(`${worldMemories('two')}/dan.png`));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('is Shared vision turned on or off, or remote play begun, mid-session: whose memory players see changes', async () => {
    const { memory, gate } = await twoCampaigns();
    const settings = new SettingsService(memory.app);
    const heard = vi.fn();
    gate.onChange(heard);
    settings.set('localPlayerView', { sharedVision: true });
    expect(heard).toHaveBeenCalledTimes(1);
    settings.set('localPlayerView', { sharedVision: false });
    expect(heard).toHaveBeenCalledTimes(2);
    tableControlsStore.setState({ playMode: 'remote' });
    expect(heard).toHaveBeenCalledTimes(3);
    // Remote play under Shared vision changes nothing players see.
    settings.set('localPlayerView', { sharedVision: true });
    tableControlsStore.setState({ playMode: 'table' });
    expect(heard).toHaveBeenCalledTimes(3);
  });
});
