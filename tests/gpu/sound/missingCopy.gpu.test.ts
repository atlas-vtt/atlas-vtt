import { expect, it } from 'vitest';
import { SoundCopies } from '@/app/soundDirector/soundCopies';
import { FakeCopyFolder, factsOf, record } from '../../helpers/soundDirectorRig';
import { layerOf, loadFixtures, render, rmsAt, secondsToFrames, tableOf } from './soundHarness';

it('waits through a missing copy and resumes when the same sound is available again', async () => {
  const fixtures = await loadFixtures();
  const folder = new FakeCopyFolder();
  const rain = record('rain');
  const key = fixtures.tone220.key;
  const file = { facts: { ...factsOf(key), frames: fixtures.tone220.frames }, blob: new Blob([Uint8Array.from(fixtures.files.get(key)!)]) };
  let mtime = 1;
  const copies = new SoundCopies(
    { statOf: () => ({ size: file.blob.size, mtime }), read: async () => file.blob, pathNow: (sound) => sound.filePath },
    folder, { run: async () => { throw new Error('Already converted'); } },
    async () => { throw new Error('Already converted'); }, () => undefined,
  );
  folder.copies.set(rain.filePath, file);
  await new Promise<void>((resolve) => {
    const stop = copies.onChanged(() => { stop(); resolve(); });
    copies.stateOf(rain);
  });
  const sound = copies.infoFor(rain)!;
  folder.copies.delete(rain.filePath);
  const errors: string[] = [];
  const samples = await render(tableOf({ layers: [layerOf(sound)] }), fixtures, {
    seconds: 18,
    options: { resolve: (id) => copies.bytes(id), onSoundError: (id) => errors.push(id) },
    at: [[11, () => {
      folder.copies.set(rain.filePath, file);
      mtime++;
      copies.stateOf(rain);
    }]],
  });
  copies.dispose();
  expect(rmsAt(samples, secondsToFrames(16), 24_000)).toBeGreaterThan(0.1);
  expect(errors).toEqual([key]);
});
