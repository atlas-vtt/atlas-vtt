import { describe, expect, it } from 'vitest';
import type { SoundParam } from '@/app/sound/engine/audioNodes';
import { GainTrack } from '@/app/sound/engine/gainTrack';

interface RecordedEvent {
  readonly kind: 'set' | 'linear' | 'target' | 'curve' | 'cancel' | 'hold';
  readonly time: number;
  readonly value?: number;
  readonly duration?: number;
}

/**
 * Mirrors Firefox's AudioParam rules: no `cancelAndHoldAtTime`, and any event added during an active
 * `setValueCurveAtTime` throws `NotSupportedError` even after `cancelScheduledValues`.
 */
function firefoxLikeParam(): { param: SoundParam; events: RecordedEvent[] } {
  const events: RecordedEvent[] = [];
  const curves: Array<{ start: number; end: number }> = [];
  const checkCurveOverlap = (time: number): void => {
    if (curves.some((curve) => time >= curve.start && time < curve.end)) {
      throw new DOMException('Can\'t add events during a curve event', 'NotSupportedError');
    }
  };
  const param: SoundParam = {
    value: 0,
    setValueAtTime(value, time) {
      checkCurveOverlap(time);
      events.push({ kind: 'set', time, value });
    },
    linearRampToValueAtTime(value, time) {
      checkCurveOverlap(time);
      events.push({ kind: 'linear', time, value });
    },
    setTargetAtTime(target, time) {
      checkCurveOverlap(time);
      events.push({ kind: 'target', time, value: target });
    },
    setValueCurveAtTime(values, time, duration) {
      checkCurveOverlap(time);
      curves.push({ start: time, end: time + duration });
      events.push({ kind: 'curve', time, value: values[values.length - 1] ?? 0, duration });
    },
    cancelScheduledValues(time) {
      events.push({ kind: 'cancel', time });
    },
  };
  return { param, events };
}

/** Sample the scheduled ramps after cancellations, which Firefox applies to whole samples, including the frame before a reversal. */
function gainAt(events: RecordedEvent[], time: number): number {
  let timeline: RecordedEvent[] = [];
  for (const event of events) {
    if (event.kind === 'cancel') timeline = timeline.filter((earlier) => earlier.time < event.time - 0.5 / 48000);
    else timeline.push(event);
  }
  let value = 0;
  let at = 0;
  for (const event of timeline) {
    if (event.time > time) {
      if (event.kind === 'linear') return value + ((event.value ?? 0) - value) * (time - at) / (event.time - at);
      break;
    }
    value = event.value ?? 0;
    at = event.time;
  }
  return value;
}

function standardParam(): { param: SoundParam; events: RecordedEvent[] } {
  const events: RecordedEvent[] = [];
  const param: SoundParam = {
    value: 0,
    setValueAtTime: (value, time) => events.push({ kind: 'set', time, value }),
    linearRampToValueAtTime: (value, time) => events.push({ kind: 'linear', time, value }),
    setTargetAtTime: (value, time) => events.push({ kind: 'target', time, value }),
    setValueCurveAtTime: (values, time, duration) => events.push({ kind: 'curve', time, value: values[values.length - 1] ?? 0, duration }),
    cancelScheduledValues: (time) => events.push({ kind: 'cancel', time }),
    cancelAndHoldAtTime: (time) => events.push({ kind: 'hold', time }),
  };
  return { param, events };
}

describe('GainTrack', () => {
  it('uses setValueCurveAtTime and cancelAndHoldAtTime when supported', () => {
    const { param, events } = standardParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.fade(1, 0, 1);
    track.fade(0, 0.5, 1);
    expect(events.filter((event) => event.kind === 'curve')).toHaveLength(2);
    expect(events.filter((event) => event.kind === 'hold')).toHaveLength(2);
    expect(events.filter((event) => event.kind === 'linear')).toHaveLength(0);
  });

  it('uses cancellable linear ramps when cancelAndHoldAtTime is missing, and interrupts mid-fade without throwing', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.fade(1, 0, 2);
    const midValue = track.valueAt(0.7);
    expect(midValue).toBeGreaterThan(0.1);
    expect(midValue).toBeLessThan(0.9);

    // Interrupting mid-fade with another fade and then a fader move never throws NotSupportedError.
    expect(() => track.fade(0, 0.7, 1)).not.toThrow();
    expect(() => track.move(0.5, 1.1, 0.2)).not.toThrow();
    expect(events.filter((event) => event.kind === 'curve')).toHaveLength(0);

    const cancelAtInterrupt = events.findIndex((event) => event.kind === 'cancel' && event.time === 0.7);
    expect(cancelAtInterrupt).toBeGreaterThan(0);
    const rampAtInterrupt = events[cancelAtInterrupt + 1];
    expect(rampAtInterrupt?.kind).toBe('linear');
    expect(rampAtInterrupt?.time).toBe(0.7);
    expect(rampAtInterrupt?.value).toBeCloseTo(midValue, 6);
  });

  it('keeps start and end values exact on a piecewise linear fade', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.fade(1, 1, 0.5);
    const ramps = events.filter((event) => event.kind === 'linear');
    expect(ramps.length).toBeGreaterThanOrEqual(15);
    expect(ramps[ramps.length - 1]?.value).toBeCloseTo(1, 6);
    expect(ramps[ramps.length - 1]?.time).toBeCloseTo(1.5, 6);
    expect(track.valueAt(1)).toBeCloseTo(0, 6);
    expect(track.valueAt(1.5)).toBeCloseTo(1, 6);
  });

  it('returns to a layer during its fade in before its scheduled fade out', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.join(0, 1, 0, 0.25, 0);
    const before = gainAt(events, 0.15);
    track.fade(0, 1.05, 0.25);
    track.move(1, 0.15, 0.25);
    expect(before).toBeCloseTo(0.648, 3);
    expect(gainAt(events, 0.15)).toBeCloseTo(before, 6);
    expect(gainAt(events, 0.15 - 1 / 48000)).toBeCloseTo(before, 3);
  });

  it('finishes the last ramp when reversing exactly at the end of a fade', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 1, { currentTime: 0 });
    track.fade(0, 0, 0.25);
    track.fade(1, 0.25, 0.5);
    expect(gainAt(events, 0.25 - 1 / 48000)).toBeLessThan(0.001);
    expect(gainAt(events, 0.25)).toBe(0);
  });

  it('keeps the incoming ramp when two changes land on the same frame', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.fade(1, 0, 1);
    const before = gainAt(events, 0.52 - 1 / 48000);
    track.fade(0, 0.52, 0.5);
    track.move(0, 0.52, 0.1);
    expect(gainAt(events, 0.52 - 1 / 48000)).toBeCloseTo(before, 6);
    expect(gainAt(events, 0.52)).toBeCloseTo(0.52938, 5);
  });

  it('finishes the last ramp where rounding puts its end just before the reversal', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 1, { currentTime: 0 });
    track.fade(0, 0.3, 0.1);
    track.fade(1, 0.4, 0.5);
    expect(gainAt(events, 0.4 - 1 / 48000)).toBeLessThan(0.001);
  });

  it('knows the gain before a sound that is to come in later', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.join(1, 0, 1, 0.5, 0);
    expect(track.valueAt(0.2)).toBe(0);
    track.fade(0.5, 0.2, 0.5);
    expect(gainAt(events, 0.2)).toBe(0);
  });

  it('goes on from where a sound comes in when it is changed at that very moment', () => {
    const { param, events } = firefoxLikeParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.join(1, 0, 1, 0.5, 0);
    expect(track.valueAt(1)).toBe(1);
    track.fade(0.5, 1, 0.5);
    expect(gainAt(events, 1)).toBe(1);
  });

  it('knows the gain before a scheduled fade where the browser can hold a curve too', () => {
    const { param } = standardParam();
    const track = new GainTrack(param, 0, { currentTime: 0 });
    track.join(0, 1, 0, 0.25, 0);
    const during = track.valueAt(0.15);
    track.fade(0, 1.05, 0.25);
    expect(during).toBeCloseTo(0.648, 3);
    expect(track.valueAt(0.15)).toBe(during);
  });
});
