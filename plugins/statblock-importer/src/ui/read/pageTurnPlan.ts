export interface TurnSoundOptions {
  /** 1 forward (right to left), -1 back (left to right). Defaults to 1. */
  readonly direction?: 1 | -1;
  /** The turning leaf's duration in ms, or 0 when no leaf animates. Defaults to 540. */
  readonly durationMs?: number;
}

export type TurnSoundPool = 'turn' | 'fast';

export interface PlannedVoice {
  readonly pool: TurnSoundPool;
  readonly index: number;
  readonly rate: number;
  readonly gain: number;
  readonly panFrom: number;
  readonly panTo: number;
}

export interface TurnHistory {
  readonly turn: number | null;
  readonly fast: number | null;
}

export interface PoolCounts {
  readonly turn: number;
  readonly fast: number;
}

export interface TurnSoundPlan {
  readonly voice: PlannedVoice;
  readonly history: TurnHistory;
}

export const DEFAULT_TURN_MS = 540;
/** Consecutive turns closer than this come from rapid paging and use a light brush. */
export const FAST_PAGING_MS = 260;
export const VOICE_FADE_SEC = 0.03;

// Every bundled asset is loudness-matched around -16.5 LUFS; these gains place turns near -44 LUFS.
const TURN_GAIN = 0.043;
const INSTANT_GAIN = 0.037;
const INSTANT_RATE = 1.18;
const FAST_GAIN = 0.026;
const MIN_DURATION_RATE = 0.85;
const MAX_DURATION_RATE = 1.25;

const spread = (sample: number, amount: number): number => 1 + (sample * 2 - 1) * amount;
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

export function nextVariation(last: number | null, count: number, random: number): number {
  if (last === null || count < 2) return Math.min(count - 1, Math.floor(random * count));
  const other = Math.min(count - 2, Math.floor(random * (count - 1)));
  return other >= last ? other + 1 : other;
}

export function planTurnSound(
  options: TurnSoundOptions,
  sinceLastMs: number,
  history: TurnHistory,
  counts: PoolCounts,
  random: () => number,
): TurnSoundPlan {
  const direction: 1 | -1 = options.direction === -1 ? -1 : 1;
  const durationMs = options.durationMs ?? DEFAULT_TURN_MS;

  if (sinceLastMs < FAST_PAGING_MS) {
    const fast = nextVariation(history.fast, counts.fast, random());
    return {
      voice: {
        pool: 'fast',
        index: fast,
        rate: spread(random(), 0.05),
        gain: FAST_GAIN * spread(random(), 0.07),
        panFrom: 0.12 * direction,
        panTo: -0.12 * direction,
      },
      history: { ...history, fast },
    };
  }

  const turn = nextVariation(history.turn, counts.turn, random());

  if (durationMs <= 0) {
    return {
      voice: {
        pool: 'turn',
        index: turn,
        rate: INSTANT_RATE * spread(random(), 0.035),
        gain: INSTANT_GAIN * spread(random(), 0.05),
        panFrom: 0.14 * direction,
        panTo: -0.14 * direction,
      },
      history: { ...history, turn },
    };
  }

  const baseRate = clamp(DEFAULT_TURN_MS / durationMs, MIN_DURATION_RATE, MAX_DURATION_RATE);
  return {
    voice: {
      pool: 'turn',
      index: turn,
      rate: baseRate * spread(random(), 0.035),
      gain: TURN_GAIN * spread(random(), 0.05),
      panFrom: 0.18 * direction,
      panTo: -0.18 * direction,
    },
    history: { ...history, turn },
  };
}
