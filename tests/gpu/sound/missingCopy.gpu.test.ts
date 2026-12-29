import { expect, it } from 'vitest';
import { SoundCopies } from '@/app/soundDirector/soundCopies';
import { FakeCopyFolder, factsOf, record } from '../../helpers/soundDirectorRig';
import { layerOf, loadFixtures, render, rmsAt, secondsToFrames, tableOf } from './soundHarness';

async function storedTone(long: boolean) {
  const fixtures = await loadFixtures();
  const folder = new FakeCopyFolder();
  const rain = record('rain');
  const { key, frames } = long ? fixtures.long : fixtures.tone220;
  const file = { facts: { ...factsOf(key), frames }, blob: new Blob([Uint8Array.from(fixtures.files.get(key)!)]) };
  folder.choice = null;
  const copies = new SoundCopies(
    { statOf: () => folder.copies.has(rain.filePath) ? { size: file.blob.size, mtime: 1 } : null, read: async () => file.blob, pathNow: (sound) => sound.filePath },
    folder, { run: async () => { throw new Error('Already converted'); } },
    async () => { throw new Error('Already converted'); }, () => undefined,
  );
  folder.copies.set(rain.filePath, file);
  await new Promise<void>((resolve) => {
    const stop = copies.onChanged(() => { stop(); resolve(); });
    copies.stateOf(rain);
  });
  return { fixtures, folder, rain, file, key, copies };
}

it('waits through a missing copy and resumes when the same sound is available again', async () => {
  const { fixtures, folder, rain, file, key, copies } = await storedTone(false);
  const sound = copies.infoFor(rain)!;
  folder.copies.delete(rain.filePath);
  const errors: string[] = [];
  const samples = await render(tableOf({ layers: [layerOf(sound)] }), fixtures, {
    seconds: 18,
    options: { resolve: (id) => copies.bytes(id), onSoundError: (id) => errors.push(id) },
    at: [[11, () => {
      folder.copies.set(rain.filePath, file);
      copies.stateOf(rain);
    }]],
  });
  copies.dispose();
  expect(rmsAt(samples, secondsToFrames(16), 24_000)).toBeGreaterThan(0.1);
  expect(errors).toEqual([key]);
});

it.each([10, 30])('recovers a long sound whose file comes back at %i seconds, even after scheduling windows', async (backAt) => {
  const { fixtures, folder, rain, file, key, copies } = await storedTone(true);
  const errors: string[] = [];
  const waiting: string[][] = [];
  const samples = await render(tableOf({ layers: [layerOf(copies.infoFor(rain)!)] }), fixtures, {
    seconds: 36,
    options: { resolve: (id) => copies.bytes(id), onSoundError: (id) => errors.push(id) },
    at: [
      [2, (player) => {
        folder.copies.delete(rain.filePath);
        player.forgetSource(key);
      }],
      [8, (player) => waiting.push(player.waitingKeys())],
      [backAt, (player) => {
        waiting.push(player.waitingKeys());
        folder.copies.set(rain.filePath, file);
        if (player.waitingKeys('copy').includes(key)) copies.request([rain], true);
      }],
      [34, (player) => waiting.push(player.waitingKeys())],
    ],
  });
  copies.dispose();
  expect(errors).toEqual([key]);
  expect(rmsAt(samples, secondsToFrames(8), 24_000)).toBeGreaterThan(0.1);
  expect(rmsAt(samples, secondsToFrames(34), 24_000)).toBeGreaterThan(0.1);
  expect(waiting).toEqual([[], backAt === 10 ? [] : [key], []]);
  if (backAt === 10) expect(rmsAt(samples, secondsToFrames(24), 24_000)).toBeGreaterThan(0.1);
});
