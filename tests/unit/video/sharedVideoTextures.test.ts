// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SharedVideoTextures, type VideoTexture } from '../../../src/app/pixi/video/SharedVideoTextures';
import type { OpenedVideo } from '../../../src/app/pixi/video/videoElement';

/** A loaded 64 × 32 video that counts its releases and what was asked of its element. */
function fakeVideo(): OpenedVideo & { released: number; plays: number; pauses: number } {
  const element = document.createElement('video');
  Object.defineProperty(element, 'videoWidth', { value: 64 });
  Object.defineProperty(element, 'videoHeight', { value: 32 });
  const video = {
    element,
    released: 0,
    plays: 0,
    pauses: 0,
    release: (): void => {
      video.released++;
    },
  };
  element.play = (): Promise<void> => {
    video.plays++;
    return Promise.resolve();
  };
  element.pause = (): void => {
    video.pauses++;
  };
  return video;
}

/** Opens that wait until a test hands them their video, or a failure. */
function opener(): { open: () => Promise<OpenedVideo>; count: () => number; deliver(video: OpenedVideo): Promise<void>; fail(error: Error): Promise<void> } {
  const waiting: Array<{ resolve(video: OpenedVideo): void; reject(error: Error): void }> = [];
  let count = 0;
  const settled = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  };
  return {
    open: () => {
      count++;
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    count: () => count,
    deliver: async (video) => {
      waiting.shift()?.resolve(video);
      await settled();
    },
    fail: async (error) => {
      waiting.shift()?.reject(error);
      await settled();
    },
  };
}

describe('a video shared as a texture', () => {
  let frames: Array<() => void>;

  beforeEach(() => {
    frames = [];
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    Object.assign(HTMLVideoElement.prototype, {
      requestVideoFrameCallback: (callback: () => void): number => frames.push(callback),
      cancelVideoFrameCallback: (id: number): void => {
        frames[id - 1] = (): void => undefined;
      },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is opened once for two holders of one path, who get one texture', async () => {
    const videos = new SharedVideoTextures(() => undefined);
    const run = opener();
    const first = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    const second = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    await run.deliver(fakeVideo());
    const [a, b] = await Promise.all([first.ready, second.ready]);
    expect(run.count()).toBe(1);
    expect(a.texture).toBe(b.texture);
    expect({ width: a.width, height: a.height }).toEqual({ width: 64, height: 32 });
    // A holder that comes once it is open shares it too.
    expect((await videos.hold('tokens/wisp.webm', run.open, 'decoded').ready).texture).toBe(a.texture);
    expect(run.count()).toBe(1);
  });

  it('closes on the last release and not before', async () => {
    const videos = new SharedVideoTextures(() => undefined);
    const run = opener();
    const video = fakeVideo();
    const first = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    const second = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    await run.deliver(video);
    const { texture } = await first.ready;

    first.release();
    first.release();
    expect(video.released).toBe(0);
    expect(texture.destroyed).toBe(false);

    second.release();
    expect(video.released).toBe(1);
    expect(texture.destroyed).toBe(true);

    // Held again afterwards, it is opened anew.
    videos.hold('tokens/wisp.webm', run.open, 'decoded');
    expect(run.count()).toBe(2);
  });

  it('gives the video back when its only holder lets go while it opens, and never settles that hold', async () => {
    const videos = new SharedVideoTextures(() => undefined);
    const run = opener();
    const hold = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    let settled = false;
    hold.ready.then(() => { settled = true; }, () => { settled = true; });
    hold.release();
    const late = fakeVideo();
    await run.deliver(late);
    expect(late.released).toBe(1);
    expect(settled).toBe(false);
    videos.hold('tokens/wisp.webm', run.open, 'decoded');
    expect(run.count()).toBe(2);
  });

  it('keeps the video for a holder that comes while it opens, after the first let go', async () => {
    const videos = new SharedVideoTextures(() => undefined);
    const run = opener();
    videos.hold('tokens/wisp.webm', run.open, 'decoded').release();
    const second = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    const video = fakeVideo();
    await run.deliver(video);
    expect(run.count()).toBe(1);
    expect(video.released).toBe(0);
    expect((await second.ready).texture.destroyed).toBe(false);
  });

  it('plays while any holder wants frames, asks for a render per decoded frame, and pauses when none does', async () => {
    let renders = 0;
    const videos = new SharedVideoTextures(() => { renders++; });
    const run = opener();
    const video = fakeVideo();
    const first = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    const second = videos.hold('tokens/wisp.webm', run.open, 'decoded');
    first.setPlaying(true);
    await run.deliver(video);
    expect(video.plays).toBe(1);

    second.setPlaying(true);
    expect(video.plays).toBe(1);
    const before = renders;
    frames.at(-1)!();
    frames.at(-1)!();
    expect(renders - before).toBe(2);

    first.setPlaying(false);
    expect(video.pauses).toBe(0);
    second.release();
    expect(video.pauses).toBe(1);
    const watched = frames.length;
    frames.at(-1)!();
    expect(frames.length).toBe(watched);
  });

  it('tells every holder when the video cannot be played, and tries again for the next', async () => {
    const videos = new SharedVideoTextures(() => undefined);
    const run = opener();
    const holds = [videos.hold('tokens/wisp.webm', run.open, 'decoded'), videos.hold('tokens/wisp.webm', run.open, 'decoded')];
    const outcomes: Array<Promise<VideoTexture | Error>> = holds.map((hold) => hold.ready.catch((error: Error) => error));
    await run.fail(new Error('decode'));
    expect((await Promise.all(outcomes)).map((outcome) => (outcome instanceof Error ? outcome.message : 'played'))).toEqual(['decode', 'decode']);
    videos.hold('tokens/wisp.webm', run.open, 'decoded');
    expect(run.count()).toBe(2);
  });
});
