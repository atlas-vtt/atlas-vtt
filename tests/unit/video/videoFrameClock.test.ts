// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ticker } from 'pixi.js';
import { SharedVideoTextures, type VideoPace, type VideoTextureHold } from '../../../src/app/pixi/video/SharedVideoTextures';
import type { OpenedVideo } from '../../../src/app/pixi/video/videoElement';
import { ArtFrameClock } from '../../../src/app/pixi/utils/artFrameClock';

/** A display of 120 frames a second, so a 60 fps video's frames fall between the clock's. */
const DISPLAY_FPS = 120;

/** A loaded video whose decoded frames a test hands out, each through the frame callbacks it was asked for. */
function decodingVideo(): OpenedVideo & { decoded: number; decode(frame: number): void } {
  const element = document.createElement('video');
  Object.defineProperty(element, 'videoWidth', { value: 64 });
  Object.defineProperty(element, 'videoHeight', { value: 32 });
  let callbacks = new Map<number, () => void>();
  let id = 0;
  Object.assign(element, {
    play: (): Promise<void> => Promise.resolve(),
    pause: (): void => undefined,
    requestVideoFrameCallback: (callback: () => void): number => {
      callbacks.set(++id, callback);
      return id;
    },
    cancelVideoFrameCallback: (request: number): void => {
      callbacks.delete(request);
    },
  });
  const video = {
    element,
    decoded: -1,
    release: (): void => undefined,
    decode: (frame: number): void => {
      video.decoded = frame;
      const due = callbacks;
      callbacks = new Map();
      for (const callback of due.values()) callback();
    },
  };
  return video;
}

interface Played {
  /** The texture's updates in the second measured, each as the newest frame decoded when it came. */
  shown: number[];
  renders: number;
  /** Renders asked for in a display frame other than the first of a frame of the clock, where the map's other animations render. */
  offClock: number;
}

interface View {
  ticker: Ticker;
  clock: ArtFrameClock;
  videos: SharedVideoTextures;
  /** The time of the display frame running, ms. */
  now: number;
  /** When each render was asked for. */
  readonly renders: number[];
}

/** A view's videos and clock at `clockFps`, the display's frames run by hand. */
function view(clockFps: number): View {
  const ticker = new Ticker();
  ticker.autoStart = false;
  const renders: number[] = [];
  const requestRender = (): void => {
    renders.push(setup.now);
  };
  const setup: View = { ticker, clock: new ArtFrameClock(ticker, () => clockFps, requestRender), videos: new SharedVideoTextures(requestRender), now: 0, renders };
  return setup;
}

async function holdOpen(videos: SharedVideoTextures, key: string, video: OpenedVideo, pace: VideoPace): Promise<VideoTextureHold> {
  const hold = videos.hold(key, () => Promise.resolve(video), pace);
  await hold.ready;
  return hold;
}

/**
 * Runs the display from second `from` for a second of warm-up and one measured, the videos
 * decoding at `videoFps` half a frame out of step with the clock, and counts the measured second's
 * texture updates of the first video and the renders asked for. A display frame starts 1 ms after
 * its step, so none falls on the edge of a frame of the clock.
 */
async function play(setup: View, videos: Array<ReturnType<typeof decodingVideo>>, holds: VideoTextureHold[], videoFps: number, clockFps: number, from = 0): Promise<Played> {
  const shown: number[] = [];
  const { texture } = await holds[0]!.ready;
  let measuring = false;
  const onUpdate = (): void => {
    if (measuring) shown.push(videos[0]!.decoded);
  };
  texture.source.on('update', onUpdate);
  const rendersBefore = setup.renders.length;
  const halfFrame = DISPLAY_FPS / videoFps / 2;
  for (let step = from * DISPLAY_FPS; step < (from + 2) * DISPLAY_FPS; step++) {
    if (step === (from + 1) * DISPLAY_FPS) measuring = true;
    setup.now = (step * 1000) / DISPLAY_FPS + 1;
    const newest = Math.floor(((step - halfFrame) * videoFps) / DISPLAY_FPS);
    for (const video of videos) if (newest > video.decoded) video.decode(newest);
    setup.ticker.update(setup.now);
  }
  texture.source.off('update', onUpdate);
  const measured = setup.renders.slice(rendersBefore).filter((at) => at >= (from + 1) * 1000);
  const span = 1000 / clockFps;
  const firstOfClockFrame = (at: number): boolean => Math.floor(at / span) !== Math.floor((at - 1000 / DISPLAY_FPS) / span);
  return { shown, renders: measured.length, offClock: measured.filter((at) => !firstOfClockFrame(at)).length };
}

describe('a token video on the map\'s animation clock', () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const clockFps of [30, 15, 10]) {
    for (const videoFps of [30, 60]) {
      it(`shows a ${videoFps} fps video at most ${clockFps} times a second, always its newest frame, the rest dropped`, async () => {
        const setup = view(clockFps);
        const video = decodingVideo();
        const hold = await holdOpen(setup.videos, 'tokens/wisp.webm', video, setup.clock);
        hold.setPlaying(true);

        const { shown, renders, offClock } = await play(setup, [video], [hold], videoFps, clockFps);

        expect(shown.length).toBeGreaterThanOrEqual(clockFps - 1);
        expect(shown.length).toBeLessThanOrEqual(clockFps);
        expect(renders).toBe(shown.length);
        expect(offClock).toBe(0);
        // Dropped, not queued: the video goes on at its own rate and the clock skips what it does not show.
        expect(shown.at(-1)).toBeGreaterThanOrEqual(2 * videoFps - Math.ceil(videoFps / clockFps) - 1);
        const steps = shown.slice(1).map((frame, index) => frame - shown[index]!);
        expect(Math.min(...steps)).toBeGreaterThanOrEqual(Math.floor(videoFps / clockFps));
      });
    }
  }

  it('shows the frame that was decoded last when the clock\'s frame comes, not one before it', async () => {
    const setup = view(10);
    const video = decodingVideo();
    const hold = await holdOpen(setup.videos, 'tokens/wisp.webm', video, setup.clock);
    hold.setPlaying(true);
    const { texture } = await hold.ready;
    const shown: number[] = [];
    texture.source.on('update', () => shown.push(video.decoded));

    // Three frames come within one slot of the clock; only the last one is shown, on the next slot.
    setup.ticker.update(1010);
    shown.length = 0;
    video.decode(1);
    video.decode(2);
    video.decode(3);
    setup.ticker.update(1050);
    expect(shown).toEqual([]);
    setup.ticker.update(1110);
    expect(shown).toEqual([3]);
  });

  it('asks for one render on a frame of the clock however many videos show a new frame on it', async () => {
    const setup = view(30);
    const videos = [decodingVideo(), decodingVideo(), decodingVideo()];
    const holds = await Promise.all(videos.map((video, index) => holdOpen(setup.videos, `tokens/${index}.webm`, video, setup.clock)));
    for (const hold of holds) hold.setPlaying(true);

    const { renders, offClock } = await play(setup, videos, holds, 60, 30);
    expect(offClock).toBe(0);

    expect(renders).toBeGreaterThanOrEqual(29);
    expect(renders).toBeLessThanOrEqual(30);
  });

  it('asks for no render and updates nothing while no holder wants frames, and leaves the ticker', async () => {
    const setup = view(30);
    const video = decodingVideo();
    const hold = await holdOpen(setup.videos, 'tokens/wisp.webm', video, setup.clock);
    hold.setPlaying(true);
    hold.setPlaying(false);
    const listeners = setup.ticker.count;

    const { shown, renders } = await play(setup, [video], [hold], 60, 30);

    expect(shown).toEqual([]);
    expect(renders).toBe(0);
    expect(listeners).toBe(0);
  });

  it('shows every decoded frame while an animated map holds the same video, which its tokens share', async () => {
    const setup = view(10);
    const video = decodingVideo();
    const token = await holdOpen(setup.videos, 'maps/river.webm', video, setup.clock);
    const map = await holdOpen(setup.videos, 'maps/river.webm', video, 'decoded');
    token.setPlaying(true);
    map.setPlaying(true);

    const { shown, renders } = await play(setup, [video], [token, map], 30, 10);

    expect(shown.length).toBe(30);
    expect(renders).toBe(30);

    // Once the map lets go, the token's clock takes over again.
    map.release();
    const onClock = await play(setup, [video], [token], 30, 10, 2);
    expect(onClock.shown.length).toBeLessThanOrEqual(10);
    expect(onClock.offClock).toBe(0);
  });
});
