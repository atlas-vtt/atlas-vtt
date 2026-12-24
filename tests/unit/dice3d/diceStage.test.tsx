// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import * as sounds from '../../../src/app/dice3d/audio/diceSounds';
import { throwStyle } from '../../../src/app/dice3d/diceDisplay';
import { DiceStage } from '../../../src/app/react/components/dice3d/DiceStage';

vi.mock('../../../src/app/dice3d/stagePool', () => ({
  borrowStage: () => ({ canvas: document.createElement('canvas'), renderer: null }),
  returnStage: () => undefined,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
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
