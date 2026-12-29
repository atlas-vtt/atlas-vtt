// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import * as sounds from '../../../src/app/dice3d/audio/diceSounds';
import { throwStyle } from '../../../src/app/dice3d/diceDisplay';
import type { StageDie } from '../../../src/app/dice3d/DiceRenderer';
import { DiceStage } from '../../../src/app/react/components/dice3d/DiceStage';

/** What the next stage draws with; none, unless a test sets it. */
const drawing = vi.hoisted(() => ({ renderer: null as unknown }));
vi.mock('../../../src/app/dice3d/stagePool', () => ({
  borrowStage: () => ({ canvas: document.createElement('canvas'), renderer: drawing.renderer }),
  returnStage: () => undefined,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  drawing.renderer = null;
});

it.each(['full', 'fast'] as const)('shows the total on the same frame as the last landing in %s mode', (mode) => {
  vi.useFakeTimers();
  const soundsAt: number[] = [];
  const totalsAt: number[] = [];
  vi.spyOn(sounds, 'reveal').mockImplementation(() => { soundsAt.push(performance.now()); });
  const scene = {
    plan: [{ sides: 6, role: 'plain' }, { sides: 6, role: 'plain', follows: 0 }] as const,
    faces: [6, 3],
  };
  render(<DiceStage
    scene={{ plan: [...scene.plan], faces: scene.faces }}
    style={throwStyle(mode)}
    crit={null}
    muted={false}
    seed="chain"
    label="2d6"
    frame={null}
    onSettled={() => { totalsAt.push(performance.now()); }}
  />);
  act(() => { vi.advanceTimersByTime(6000); });
  expect(totalsAt).toHaveLength(1);
  expect(totalsAt[0]).toBeGreaterThan(mode === 'fast' ? 1400 : 2800);
  expect(totalsAt).toEqual(soundsAt);
});

/** Throws one d20 where a frame comes every `everyMs`, or never; tells when each sound of the throw came. */
function throwWithFrames(everyMs: number | null): { spin: number; reveal: number[]; total: number[] } {
  vi.useFakeTimers();
  const heard = { spin: 0, reveal: [] as number[], total: [] as number[] };
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => (everyMs === null ? 1 : window.setTimeout(() => frame(performance.now()), everyMs)));
  vi.spyOn(sounds, 'rollStart').mockImplementation((seconds = 0) => { heard.spin = performance.now() + seconds * 1000; return 1; });
  vi.spyOn(sounds, 'reveal').mockImplementation(() => { heard.reveal.push(performance.now()); });
  render(<DiceStage
    scene={{ plan: [{ sides: 20, role: 'plain' }], faces: [20] }}
    style={throwStyle('full')}
    crit="high"
    muted={false}
    seed="starved"
    label="1d20"
    frame={null}
    onSettled={() => { heard.total.push(performance.now()); }}
  />);
  act(() => { vi.advanceTimersByTime(6000); });
  return heard;
}

it.each([
  ['60 frames a second', 16],
  ['10 frames a second', 100],
  ['3 frames a second', 300],
  ['no frames, in a window out of sight', null],
])('lets the result sound as the spin ends with %s', (_, everyMs) => {
  const { spin, reveal, total } = throwWithFrames(everyMs);
  expect(reveal).toHaveLength(1);
  expect(Math.abs(reveal[0]! - spin)).toBeLessThanOrEqual(60);
  expect(total).toEqual(reveal);
});

it.each([16, 100, 300])('draws the sparks of the landing once with a frame every %i ms', (everyMs) => {
  const landings = new Set<unknown>();
  const render = vi.fn((dice: readonly StageDie[]) => {
    for (const { anim } of dice) if (anim.impact?.kind === 'settle') landings.add(anim.impact);
  });
  drawing.renderer = { stage: () => undefined, setPlan: () => undefined, setView: () => undefined, isStill: () => false, render };
  throwWithFrames(everyMs);
  expect(render).toHaveBeenCalled();
  expect(landings.size).toBe(1);
});
