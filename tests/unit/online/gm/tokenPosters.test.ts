import { expect, it, vi } from 'vitest';
import { readTokenVideo } from '../../../../src/app/online/gm/tokenArt';
import { GM_AUTHOR } from '../../../../src/app/online/protocol';
import { LogSpeakers } from '../../../../src/app/online/gm/logSpeakers';
import { sha256Hex } from '../../../../src/app/online/gm/assetServe';
import { DESKTOP_BUDGETS } from '../../../../src/app/platform/deviceBudgets';
import { bytesOf, publisherHarness } from './fakeAssetStore';
import { sceneState, sequenced, shareHarness, token } from './shareHarness';

const path = 'art/wisp.webm';
const wisp = token('wisp', { imagePath: path, showRing: true });
const poster = bytesOf(100);

it('uploads the first frame of a ringed token even when its video is too large to share', async () => {
  const store = publisherHarness();
  store.files.set(path, bytesOf(800));
  store.stats.set(path, { mtime: 1, size: DESKTOP_BUDGETS.tokenVideoBytes + 1 });
  const put = vi.spyOn(store.client, 'putWhole');
  const scene = sceneState({ objects: { ...sceneState().objects, tokens: { wisp } } });
  const table = shareHarness(scene, new Map([[path, poster], ['maps/cave.webp', bytesOf(300)]]), undefined, undefined, store.publisher.storing);
  table.share.start();
  await table.settle();
  await store.idle();
  await table.advance(1000);
  await store.advance(200);
  const shared = sequenced(table.sent, 'tokens').at(-1)?.tokens[0];
  expect(shared?.video).toBeUndefined();
  expect(shared?.art?.hash).toBe(await sha256Hex(poster));
  const uploaded = put.mock.calls.find(([id]) => id === shared?.art?.id)?.[1];
  expect(uploaded?.byteLength).toBe(poster.byteLength);
  expect(uploaded && new Uint8Array(uploaded)).toEqual(poster);
});

it('keeps a speaker portrait separate from the video the same token shares later', async () => {
  const store = publisherHarness();
  const clip = bytesOf(800);
  store.files.set(path, clip);
  const speakers = new LogSpeakers(async () => ({ bytes: poster, mime: 'image/png' }), store.publisher.storing);
  const said = await speakers.speaker(GM_AUTHOR, wisp.id, {
    tokens: { wisp }, listedAlias: () => undefined, listedToken: () => undefined, ownerOf: () => undefined,
  });
  expect(said?.speaker.art?.hash).toBe(await sha256Hex(poster));
  expect((await readTokenVideo(store.publisher.storing, path))?.hash).toBe(await sha256Hex(clip));
});
