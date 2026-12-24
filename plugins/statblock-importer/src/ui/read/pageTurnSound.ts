import fast1 from './sounds/page-fast-1.ogg?inline';
import fast2 from './sounds/page-fast-2.ogg?inline';
import fast3 from './sounds/page-fast-3.ogg?inline';
import fast4 from './sounds/page-fast-4.ogg?inline';
import turn1 from './sounds/page-turn-1.ogg?inline';
import turn2 from './sounds/page-turn-2.ogg?inline';
import turn3 from './sounds/page-turn-3.ogg?inline';
import turn4 from './sounds/page-turn-4.ogg?inline';
import turn5 from './sounds/page-turn-5.ogg?inline';
import turn6 from './sounds/page-turn-6.ogg?inline';
import {
  nextVariation,
  planTurnSound,
  VOICE_FADE_SEC,
  type PlannedVoice,
  type PoolCounts,
  type TurnHistory,
  type TurnSoundOptions,
  type TurnSoundPool,
} from './pageTurnPlan';

export { nextVariation, type TurnSoundOptions };

const POOLS: Record<TurnSoundPool, readonly string[]> = {
  turn: [turn1, turn2, turn3, turn4, turn5, turn6],
  fast: [fast1, fast2, fast3, fast4],
};

const POOL_COUNTS: PoolCounts = {
  turn: POOLS.turn.length,
  fast: POOLS.fast.length,
};

/** A sound that could not start this soon after its turn, while the recordings decode, is left out. */
const LATE_MS = 250;
const FALLBACK_DURATION_SEC = 0.54;
const STOP_MARGIN_SEC = 0.005;

export interface TurnSounds {
  /** Keeps the window's audio while a book in it shows; the returned function lets go. */
  readonly hold: (win: Window) => () => void;
  readonly play: (win: Window, options?: TurnSoundOptions) => void;
}

export type TurnAudio = Pick<
  AudioContext,
  'state' | 'currentTime' | 'destination' | 'decodeAudioData' | 'createBufferSource' | 'createGain' | 'createStereoPanner' | 'resume' | 'close'
>;

type DecodedPools = Record<TurnSoundPool, readonly AudioBuffer[]>;
type EncodedPools = Record<TurnSoundPool, readonly ArrayBuffer[]>;

interface ActiveVoice {
  readonly stop: (at: number) => void;
}

interface WindowAudio {
  holds: number;
  audio: TurnAudio | null;
  buffers: Promise<DecodedPools | null> | null;
  history: TurnHistory;
  lastTurnAt: number;
  active: ActiveVoice[];
}

function bytesOf(dataUrl: string): ArrayBuffer {
  const text = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at++) bytes[at] = text.charCodeAt(at);
  return bytes.buffer;
}

function windowAudio(win: Window): TurnAudio | null {
  try {
    const Context = Reflect.get(win, 'AudioContext') as typeof AudioContext | undefined;
    return Context ? new Context({ latencyHint: 'interactive' }) : null;
  } catch {
    return null;
  }
}

export class PageTurnSounds implements TurnSounds {
  private readonly windows = new Map<Window, WindowAudio>();
  private encoded: EncodedPools | null = null;

  constructor(
    private readonly audioOf: (win: Window) => TurnAudio | null = windowAudio,
    private readonly random: () => number = Math.random,
    private readonly now: () => number = () => performance.now(),
  ) {}

  readonly hold = (win: Window): (() => void) => {
    const entry = this.entry(win);
    entry.holds++;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      entry.holds--;
      // A tab that changes lets go and holds again in one commit: the audio stays.
      queueMicrotask(() => {
        if (entry.holds === 0) this.close(win);
      });
    };
  };

  readonly play = (win: Window, options: TurnSoundOptions = {}): void => {
    const entry = this.entry(win);
    entry.audio ??= this.audioOf(win);
    const audio = entry.audio;
    if (!audio) return;
    entry.buffers ??= this.decode(audio);
    const asked = this.now();
    const sinceLast = asked - entry.lastTurnAt;
    entry.lastTurnAt = asked;
    entry.buffers.then(async (pools) => {
      if (!pools || entry.audio !== audio || this.now() - asked > LATE_MS) return;
      if (audio.state === 'suspended') await audio.resume();
      if (audio.state !== 'running' || entry.audio !== audio) return;
      const plan = planTurnSound(options, sinceLast, entry.history, POOL_COUNTS, this.random);
      entry.history = plan.history;
      const startTime = audio.currentTime;
      this.quietActive(entry, startTime);
      const buffer = pools[plan.voice.pool][plan.voice.index];
      if (buffer) this.schedule(entry, audio, buffer, plan.voice, startTime);
    }).catch(() => undefined);
  };

  closeAll(): void {
    for (const win of [...this.windows.keys()]) this.close(win);
  }

  private schedule(entry: WindowAudio, audio: TurnAudio, buffer: AudioBuffer, planned: PlannedVoice, startTime: number): void {
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = planned.rate;
    const gain = audio.createGain();
    gain.gain.value = planned.gain;
    gain.gain.setValueAtTime(planned.gain, startTime);
    const panner = audio.createStereoPanner();
    const duration = buffer.duration > 0 ? buffer.duration / planned.rate : FALLBACK_DURATION_SEC;
    panner.pan.setValueAtTime(planned.panFrom, startTime);
    panner.pan.linearRampToValueAtTime(planned.panTo, startTime + duration);
    source.connect(gain).connect(panner).connect(audio.destination);

    let done = false;
    const stopNode = (when: number): void => {
      try {
        source.stop(when);
      } catch {
        // Web Audio throws InvalidStateError if the source already ended.
      }
    };
    const handle: ActiveVoice = {
      stop: (at: number): void => {
        if (done) return;
        done = true;
        gain.gain.cancelScheduledValues(at);
        gain.gain.setValueAtTime(planned.gain, at);
        gain.gain.linearRampToValueAtTime(0.0001, at + VOICE_FADE_SEC);
        stopNode(at + VOICE_FADE_SEC + STOP_MARGIN_SEC);
      },
    };
    entry.active.push(handle);
    source.onended = () => {
      done = true;
      const at = entry.active.indexOf(handle);
      if (at >= 0) entry.active.splice(at, 1);
      source.disconnect();
      gain.disconnect();
      panner.disconnect();
    };
    source.start(startTime);
  }

  private quietActive(entry: WindowAudio, at: number): void {
    for (const voice of entry.active.splice(0)) voice.stop(at);
  }

  private entry(win: Window): WindowAudio {
    let entry = this.windows.get(win);
    if (!entry) {
      entry = {
        holds: 0,
        audio: null,
        buffers: null,
        history: { turn: null, fast: null },
        lastTurnAt: Number.NEGATIVE_INFINITY,
        active: [],
      };
      this.windows.set(win, entry);
    }
    return entry;
  }

  private decode(audio: TurnAudio): Promise<DecodedPools | null> {
    this.encoded ??= {
      turn: POOLS.turn.map(bytesOf),
      fast: POOLS.fast.map(bytesOf),
    };
    // Decoding detaches the ArrayBuffer it is given, so each window decodes its own copy.
    const decodeList = (list: readonly ArrayBuffer[]): Promise<AudioBuffer[]> => Promise.all(list.map((bytes) => audio.decodeAudioData(bytes.slice(0))));
    const { turn, fast } = this.encoded;
    return Promise.all([decodeList(turn), decodeList(fast)])
      .then(([decodedTurn, decodedFast]): DecodedPools => ({
        turn: decodedTurn,
        fast: decodedFast,
      }))
      .catch(() => null);
  }

  private close(win: Window): void {
    const entry = this.windows.get(win);
    this.windows.delete(win);
    if (entry) entry.active = [];
    entry?.audio?.close().catch(() => undefined);
  }
}

export const pageTurnSounds = new PageTurnSounds();
