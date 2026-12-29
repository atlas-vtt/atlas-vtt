// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { SoundPlayer } from '@/app/sound/engine/soundPlayer';
import { atlasCopyOf } from '../../helpers/atlasCopies';
import { directorRig, mood, record, settle } from '../../helpers/soundDirectorRig';

it('a file change restores the next window while the table still has decoded audio', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const states = vi.spyOn(SoundPlayer.prototype, 'setState');
  const rain = record('rain');
  const rig = directorRig([rain]);
  try {
    rig.folder.choice = null;
    const file = rig.copies.get(rain.filePath)!;
    const { copy, frames } = atlasCopyOf(new Uint8Array(readFileSync('tests/fixtures/sound/tone220-61s.ogg')));
    file.blob = copy;
    file.facts.frames = frames;
    await settle();
    rig.director.press(mood('storm', [rain.id]));
    const player = states.mock.contexts[0]!;
    const context = rig.contexts[0]!;
    const advance = async (ms: number): Promise<void> => {
      for (let elapsed = 0; elapsed < ms; elapsed += 250) {
        await vi.advanceTimersByTimeAsync(250);
        await player.settled();
      }
    };
    context.decodedFrames = 2 * 48_000;
    await player.settled();
    context.decodedFrames = 5 * 48_000;
    await advance(2_000);
    expect(context.sources.length).toBeGreaterThan(2);

    rig.copies.delete(rain.filePath);
    rig.files.delete(rain.filePath);
    player.forgetSource(file.facts.key);
    await advance(7_000);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(rig.director.snapshot().waitingKeys).toEqual([]);

    const scheduled = context.sources.length;
    rig.files.add(rain.filePath);
    rig.copies.set(rain.filePath, file);
    rig.fireFileChange();
    await settle();
    await advance(1_000);
    expect(context.sources.length).toBeGreaterThan(scheduled);
    expect(errors).toHaveBeenCalledTimes(1);
  } finally {
    rig.director.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
