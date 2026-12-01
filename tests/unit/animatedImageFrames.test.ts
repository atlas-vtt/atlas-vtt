// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ticker } from 'pixi.js';
import { AnimatedImage } from '../../src/app/pixi/token-renderer/art/animatedImage';
import { ArtFrameClock } from '../../src/app/pixi/utils/artFrameClock';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

const DISPLAY_FPS = 120;

/** What the decoder did: the frames it handed out, and the one closed last (a frame is closed once drawn, or dropped). */
interface DecoderLog {
  frameMs: number;
  decodes: number;
  /** The newest frame decoded. */
  decoded: number;
  closed: number;
}

/** A decoder of an endless animation whose every frame lasts `log.frameMs`, decoding at once. */
function decoderClass(log: DecoderLog): unknown {
  return class {
    readonly tracks = { ready: Promise.resolve(), selectedTrack: { animated: true, frameCount: 100_000 } };
    decode({ frameIndex }: { frameIndex: number }): Promise<{ image: unknown }> {
      log.decodes++;
      const image = { displayWidth: 32, displayHeight: 32, duration: log.frameMs * 1000, close: (): void => { log.closed = frameIndex; } };
      return Promise.resolve().then(() => {
        log.decoded = frameIndex;
        return { image };
      });
    }
    close(): void {}
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

interface Played {
  /** The texture's updates in the second measured: the frame drawn, and the newest decoded then. */
  shown: Array<{ frame: number; newest: number }>;
  renders: number;
  offClock: number;
  decodes: number;
}

/** Opens an animated image of `frameMs` frames on a clock at `clockFps`, plays it for a second of warm-up and one measured. */
async function playImage(frameMs: number, clockFps: number, playing = true): Promise<Played> {
  const log: DecoderLog = { frameMs, decodes: 0, decoded: 0, closed: -1 };
  vi.stubGlobal('ImageDecoder', decoderClass(log));
  const ticker = new Ticker();
  ticker.autoStart = false;
  let now = 0;
  const renders: number[] = [];
  const frames = new ArtFrameClock(ticker, () => clockFps, () => renders.push(now));
  const animated = await AnimatedImage.open(new ArrayBuffer(8), 'image/gif', 64, { ticker, frames }, 'wisp');
  const hold = animated!.hold();
  const { texture } = await hold.ready;
  hold.setPlaying(playing);
  const shown: Played['shown'] = [];
  let measuring = false;
  texture.source.on('update', () => {
    if (measuring) shown.push({ frame: log.closed, newest: log.decoded });
  });
  let decodesBefore = 0;
  // Starting two display frames into a frame of the clock, the file's frames fall out of step with it.
  for (let step = 2; step < 2 * DISPLAY_FPS; step++) {
    if (step === DISPLAY_FPS) {
      measuring = true;
      decodesBefore = log.decodes;
    }
    now = (step * 1000) / DISPLAY_FPS + 1;
    ticker.update(now);
    await settle();
  }
  hold.release();
  const measured = renders.filter((at) => at >= 1000);
  const span = 1000 / clockFps;
  const offClock = measured.filter((at) => Math.floor(at / span) === Math.floor((at - 1000 / DISPLAY_FPS) / span)).length;
  return { shown, renders: measured.length, offClock, decodes: log.decodes - decodesBefore };
}

describe('an animated image on the map\'s animation clock', () => {
  let restoreGraphics: () => void;
  beforeEach(() => {
    restoreGraphics = stubJsdomGraphics();
  });
  afterEach(() => {
    restoreGraphics();
    vi.unstubAllGlobals();
  });

  for (const clockFps of [30, 15, 10]) {
    for (const frameMs of [33, 20]) {
      it(`shows frames of ${frameMs} ms at most ${clockFps} times a second, on the clock's frames, the newest decoded each time`, async () => {
        const { shown, renders, offClock } = await playImage(frameMs, clockFps);

        expect(shown.length).toBeGreaterThanOrEqual(clockFps - 2);
        expect(shown.length).toBeLessThanOrEqual(clockFps);
        expect(renders).toBe(shown.length);
        expect(offClock).toBe(0);
        for (const { frame, newest } of shown) expect(frame).toBe(newest);
      });
    }
  }

  it('decodes at the file\'s own rate whatever the clock shows of it', async () => {
    const quick = await playImage(20, 30);
    const slow = await playImage(20, 10);
    expect(slow.decodes).toBe(quick.decodes);
    expect(quick.decodes).toBeGreaterThan(30);
  });

  it('decodes nothing and asks for no render while no holder wants frames', async () => {
    const { shown, renders, decodes } = await playImage(20, 30, false);
    expect({ shown: shown.length, renders, decodes }).toEqual({ shown: 0, renders: 0, decodes: 0 });
  });
});
