import { describe, expect, it } from 'vitest';
import { nextVariation, PageTurnSounds, type TurnAudio } from '../../src/ui/read/pageTurnSound';

interface ParamEvent {
  readonly kind: 'set' | 'ramp' | 'cancel';
  readonly value?: number;
  readonly time: number;
}

interface StartedVoice {
  readonly bufferId: number;
  readonly bufferLength: number;
  readonly startTime: number;
  stopTime: number | null;
  readonly rate: number;
  readonly gain: number;
  readonly gainEvents: ParamEvent[];
  readonly panEvents: ParamEvent[];
  readonly connectedToDestination: boolean;
  readonly triggerEnd: () => void;
  disconnected: number;
}

function makeParam(initial: number, events: ParamEvent[]): AudioParam {
  return {
    value: initial,
    setValueAtTime: (value: number, time: number) => {
      events.push({ kind: 'set', value, time });
    },
    linearRampToValueAtTime: (value: number, time: number) => {
      events.push({ kind: 'ramp', value, time });
    },
    cancelScheduledValues: (time: number) => {
      events.push({ kind: 'cancel', time });
    },
  } as unknown as AudioParam;
}

/** A window's audio graph seam: records every decoded buffer and scheduled voice, pan, gain and fade-out. */
class FakeAudio {
  state: AudioContextState = 'running';
  currentTime = 1;
  closed = 0;
  decoded = 0;
  resumeTo: AudioContextState | null = null;
  readonly started: StartedVoice[] = [];
  readonly destination = { isDestination: true } as unknown as AudioDestinationNode;

  constructor(private readonly decodes = true) {}

  decodeAudioData(bytes: ArrayBuffer): Promise<AudioBuffer> {
    const id = this.decoded++;
    if (!this.decodes) return Promise.reject(new DOMException('Unable to decode audio data', 'EncodingError'));
    return Promise.resolve({ id, length: bytes.byteLength, duration: 0.54 } as unknown as AudioBuffer);
  }

  createGain(): GainNode {
    const events: ParamEvent[] = [];
    const node = {
      gain: makeParam(1, events),
      events,
      next: null as unknown,
      disconnected: false,
      connect: (next: unknown) => {
        node.next = next;
        return next;
      },
      disconnect: () => {
        node.disconnected = true;
      },
    };
    return node as unknown as GainNode;
  }

  createStereoPanner(): StereoPannerNode {
    const events: ParamEvent[] = [];
    const node = {
      pan: makeParam(0, events),
      events,
      next: null as unknown,
      disconnected: false,
      connect: (next: unknown) => {
        node.next = next;
        return next;
      },
      disconnect: () => {
        node.disconnected = true;
      },
    };
    return node as unknown as StereoPannerNode;
  }

  createBufferSource(): AudioBufferSourceNode {
    let record: StartedVoice | null = null;
    const source = {
      buffer: null as (AudioBuffer & { id?: number }) | null,
      playbackRate: { value: 1 },
      onended: null as (() => void) | null,
      next: null as { gain: { value: number }; events: ParamEvent[]; next: { events: ParamEvent[]; next: unknown; disconnected: boolean } | null; disconnected: boolean } | null,
      disconnected: false,
      connect: (next: unknown) => {
        source.next = next as typeof source.next;
        return next;
      },
      disconnect: () => {
        source.disconnected = true;
        if (record) record.disconnected++;
      },
      start: (when = 0) => {
        const gainNode = source.next;
        const panNode = gainNode?.next ?? null;
        const voice: StartedVoice = {
          bufferId: source.buffer?.id ?? -1,
          bufferLength: source.buffer?.length ?? 0,
          startTime: when,
          stopTime: null,
          rate: source.playbackRate.value,
          gain: gainNode?.gain.value ?? 1,
          gainEvents: gainNode?.events ?? [],
          panEvents: panNode?.events ?? [],
          connectedToDestination: panNode?.next === this.destination,
          triggerEnd: () => {
            source.onended?.();
            if (gainNode?.disconnected) voice.disconnected++;
            if (panNode?.disconnected) voice.disconnected++;
          },
          disconnected: 0,
        };
        record = voice;
        this.started.push(voice);
      },
      stop: (when = 0) => {
        if (record) record.stopTime = when;
      },
    };
    return source as unknown as AudioBufferSourceNode;
  }

  resume(): Promise<void> {
    if (this.resumeTo) this.state = this.resumeTo;
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.closed++;
    this.state = 'closed';
    return Promise.resolve();
  }
}

const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const win = {} as Window;

function panOf(voice: StartedVoice): { readonly from: number; readonly to: number; readonly endTime: number } {
  const start = voice.panEvents.find((event) => event.kind === 'set');
  const ramp = voice.panEvents.find((event) => event.kind === 'ramp');
  return { from: start?.value ?? 0, to: ramp?.value ?? 0, endTime: ramp?.time ?? 0 };
}

describe('which variation plays', () => {
  it('never picks the one that played last, and reaches every other variation', () => {
    for (const last of [0, 1, 2, 3, 4, 5]) {
      const next = new Set([0, 0.2, 0.4, 0.6, 0.85, 0.99].map((sample) => nextVariation(last, 6, sample)));
      expect([...next].sort()).toEqual([0, 1, 2, 3, 4, 5].filter((index) => index !== last));
    }
    expect(new Set([0, 0.25, 0.5, 0.9].map((sample) => nextVariation(null, 4, sample)))).toEqual(new Set([0, 1, 2, 3]));
  });
});

describe('scheduled page turn sounds', () => {
  it('decodes all ten clips once and schedules one turn take panning right to left for an animated turn', async () => {
    const audio = new FakeAudio();
    let clock = 1000;
    const player = new PageTurnSounds(() => audio as unknown as TurnAudio, () => 0.5, () => clock);

    expect(audio.decoded).toBe(0);
    player.play(win, { direction: 1, durationMs: 540 });
    await settle();

    expect(audio.decoded).toBe(10);
    expect(audio.started).toHaveLength(1);
    const [turn] = audio.started as [StartedVoice];
    expect(turn.connectedToDestination).toBe(true);
    expect(turn.bufferId).toBeGreaterThanOrEqual(0);
    expect(turn.bufferId).toBeLessThan(6);
    expect(turn.bufferLength).toBeGreaterThan(1000);
    expect(turn.startTime).toBe(1);
    expect(turn.gain).toBeCloseTo(0.043, 3);
    expect(turn.rate).toBeCloseTo(1, 3);
    expect(panOf(turn)).toEqual({ from: 0.18, to: -0.18, endTime: 1.54 });

    turn.triggerEnd();
    expect(turn.disconnected).toBe(3);

    clock = 2000;
    audio.currentTime = 2;
    player.play(win, { direction: 1, durationMs: 540 });
    await settle();
    expect(audio.decoded).toBe(10);
    expect(audio.started).toHaveLength(2);
    expect(audio.started[1]?.bufferId).not.toBe(turn.bufferId);
  });

  it('scales rate within bounds to track non-default leaf durations', async () => {
    const audio = new FakeAudio();
    let clock = 1000;
    const player = new PageTurnSounds(() => audio as unknown as TurnAudio, () => 0.5, () => clock);

    player.play(win, { direction: 1, durationMs: 450 });
    await settle();
    clock = 2000;
    audio.currentTime = 2;
    player.play(win, { direction: 1, durationMs: 200 });
    await settle();
    clock = 3000;
    audio.currentTime = 3;
    player.play(win, { direction: 1, durationMs: 900 });
    await settle();

    expect(audio.started.map((voice) => voice.rate)).toEqual([1.2, 1.25, 0.85]);
  });

  it('mirrors stereo pan left to right on a backward turn', async () => {
    const audio = new FakeAudio();
    const player = new PageTurnSounds(() => audio as unknown as TurnAudio, () => 0.5, () => 1000);

    player.play(win, { direction: -1, durationMs: 540 });
    await settle();

    const [turn] = audio.started as [StartedVoice];
    expect(panOf(turn)).toEqual({ from: -0.18, to: 0.18, endTime: 1.54 });
  });

  it('plays the same turn pool shorter and slightly quieter when animation is skipped', async () => {
    const audio = new FakeAudio();
    const player = new PageTurnSounds(() => audio as unknown as TurnAudio, () => 0.5, () => 1000);

    player.play(win, { direction: 1, durationMs: 0 });
    await settle();

    expect(audio.started).toHaveLength(1);
    const [turn] = audio.started as [StartedVoice];
    expect(turn.bufferId).toBeGreaterThanOrEqual(0);
    expect(turn.bufferId).toBeLessThan(6);
    expect(turn.startTime).toBe(1);
    expect(turn.rate).toBeCloseTo(1.18, 3);
    expect(turn.gain).toBeCloseTo(0.037, 3);
    expect(panOf(turn).from).toBeCloseTo(0.14, 3);
    expect(panOf(turn).to).toBeCloseTo(-0.14, 3);
    expect(panOf(turn).endTime).toBeCloseTo(1 + 0.54 / 1.18, 3);
  });

  it('switches to light fast brushes, fades out the prior voice, and never repeats a fast variation twice in a row', async () => {
    const audio = new FakeAudio();
    let clock = 1000;
    let step = 0;
    const samples = [0.1, 0.7, 0.2, 0.85, 0.4, 0.9, 0.05, 0.6];
    const player = new PageTurnSounds(
      () => audio as unknown as TurnAudio,
      () => samples[step++ % samples.length] ?? 0.5,
      () => clock,
    );

    player.play(win, { direction: 1, durationMs: 540 });
    await settle();
    const [firstTurn] = audio.started as [StartedVoice];

    const fastIds: number[] = [];
    for (let turn = 1; turn <= 8; turn++) {
      clock += 145;
      audio.currentTime += 0.145;
      const before = audio.started.length;
      player.play(win, { direction: 1, durationMs: 0 });
      await settle();
      const added = audio.started.slice(before);
      expect(added).toHaveLength(1);
      const voice = added[0] as StartedVoice;
      expect(voice.bufferId).toBeGreaterThanOrEqual(6);
      expect(voice.bufferId).toBeLessThan(10);
      expect(voice.gain).toBeGreaterThanOrEqual(0.024);
      expect(voice.gain).toBeLessThanOrEqual(0.028);
      expect(voice.rate).toBeGreaterThanOrEqual(0.95);
      expect(voice.rate).toBeLessThanOrEqual(1.05);
      expect(panOf(voice).from).toBeCloseTo(0.12, 3);
      expect(panOf(voice).to).toBeCloseTo(-0.12, 3);
      fastIds.push(voice.bufferId);
    }

    expect(firstTurn.stopTime).toBeCloseTo(1.145 + 0.035, 3);
    expect(firstTurn.gainEvents.some((event) => event.kind === 'cancel' && Math.abs(event.time - 1.145) < 0.001)).toBe(true);
    expect(firstTurn.gainEvents.some((event) => event.kind === 'ramp' && (event.value ?? 1) < 0.001)).toBe(true);

    for (let i = 1; i < fastIds.length; i++) {
      expect(fastIds[i]).not.toBe(fastIds[i - 1]);
    }
  });

  it('never repeats the same turn variation across many animated turns', async () => {
    const audio = new FakeAudio();
    let clock = 1000;
    let seed = 1;
    const rng = (): number => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const player = new PageTurnSounds(() => audio as unknown as TurnAudio, rng, () => clock);

    let lastTurn: number | null = null;
    for (let turn = 0; turn < 14; turn++) {
      const before = audio.started.length;
      player.play(win, { direction: turn % 2 === 0 ? 1 : -1, durationMs: 540 });
      await settle();
      const [voice] = audio.started.slice(before) as [StartedVoice];
      expect(voice.bufferId).not.toBe(lastTurn);
      lastTurn = voice.bufferId;
      clock += 900;
      audio.currentTime += 0.9;
    }
  });

  it('stays silent on decode failure, suspended context, late decode, or missing Web Audio, and plays when resume succeeds', async () => {
    const broken = new FakeAudio(false);
    new PageTurnSounds(() => broken as unknown as TurnAudio, Math.random, () => 0).play(win);

    const suspended = new FakeAudio();
    suspended.state = 'suspended';
    new PageTurnSounds(() => suspended as unknown as TurnAudio, Math.random, () => 0).play(win);

    let lateClock = 0;
    const lateAudio = new FakeAudio();
    const latePlayer = new PageTurnSounds(() => lateAudio as unknown as TurnAudio, Math.random, () => lateClock);
    latePlayer.play(win);
    lateClock = 400;

    expect(() => new PageTurnSounds(() => null, Math.random, () => 0).play(win)).not.toThrow();

    const resuming = new FakeAudio();
    resuming.state = 'suspended';
    resuming.resumeTo = 'running';
    new PageTurnSounds(() => resuming as unknown as TurnAudio, Math.random, () => 0).play(win);

    await settle();
    expect([broken.started.length, suspended.started.length, lateAudio.started.length, resuming.started.length]).toEqual([0, 0, 0, 1]);
  });
});

describe('a window\'s audio', () => {
  it('closes once the last book in the window lets go, and stays while a tab lets go and holds again at once', async () => {
    const audio = new FakeAudio();
    const player = new PageTurnSounds(() => audio as unknown as TurnAudio, Math.random, () => 0);
    const first = player.hold(win);
    const second = player.hold(win);
    player.play(win);
    first();
    await settle();
    expect(audio.closed).toBe(0);
    second();
    const again = player.hold(win);
    await settle();
    expect(audio.closed).toBe(0);
    again();
    again();
    await settle();
    expect(audio.closed).toBe(1);
  });

  it('closes in every window as the plugin unloads', async () => {
    const audios = [new FakeAudio(), new FakeAudio()];
    let made = 0;
    const player = new PageTurnSounds(() => (audios[made++] ?? null) as unknown as TurnAudio | null, Math.random, () => 0);
    player.play({} as Window);
    player.play({} as Window);
    player.closeAll();
    await settle();
    expect(audios.map((audio) => audio.closed)).toEqual([1, 1]);
  });
});
