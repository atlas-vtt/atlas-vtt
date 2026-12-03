// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DiceToast } from '../../../src/app/react/components/dice/DiceToast';
import { rollAnnouncement, rollName } from '../../../src/app/react/components/dice3d/diceRollText';
import type { DiceRollResult, RollCheck } from '../../../src/app/types/diceTypes';

afterEach(cleanup);

const noAvatar = (): null => null;

function checked(check: RollCheck, total = 14): DiceRollResult {
  return { id: 'c', timestamp: 0, formula: '1d100', modifiers: 0, total, rolls: [{ die: 'd100', value: total, max: 100 }], check };
}

function checkLine(result: DiceRollResult): string | null | undefined {
  const { container } = render(<DiceToast result={result} phase="visible" onDismiss={() => undefined} useAvatar={noAvatar} />);
  return container.querySelector('.atlas-roll-check')?.textContent;
}

describe('a roll-under check, on its card', () => {
  it('keeps the roll as the big number and says the outcome, the target and the levels under it', () => {
    const { container } = render(<DiceToast result={checked({ target: 49, passed: true, levels: 3 })} phase="visible" onDismiss={() => undefined} useAvatar={noAvatar} />);
    expect(container.querySelector('.atlas-dice-toast__total')?.textContent).toBe('14');
    expect(container.querySelector('.atlas-roll-check')?.textContent).toBe('Success vs 49 · SL +3');
  });

  it('says a failure with neither band nor levels', () => {
    expect(checkLine(checked({ target: 30, passed: false }, 62))).toBe('Failure vs 30');
  });

  it('writes no levels with the sign of the outcome, the minus a true one', () => {
    expect(checkLine(checked({ target: 45, passed: false, levels: 0 }, 51))).toBe('Failure vs 45 · SL −0');
    expect(checkLine(checked({ target: 45, passed: true, levels: 0 }, 41))).toBe('Success vs 45 · SL +0');
    expect(checkLine(checked({ target: 28, passed: false, levels: -7 }, 91))).toBe('Failure vs 28 · SL −7');
  });

  it('names the band as the set stores it, and says when an automatic range decided it', () => {
    expect(checkLine(checked({ target: 65, passed: true, band: 'Hard' }, 30))).toBe('Success vs 65 · Hard');
    expect(checkLine(checked({ target: 120, passed: false, automatic: true, levels: -1 }, 97))).toBe('Automatic failure vs 120 · SL −1');
  });

  it('shows no check line on a roll that is no check', () => {
    const { container } = render(<DiceToast result={{ id: 'p', timestamp: 0, formula: '1d20', modifiers: 0, total: 12, rolls: [{ die: 'd20', value: 12, max: 20 }] }} phase="visible" onDismiss={() => undefined} useAvatar={noAvatar} />);
    expect(container.querySelector('.atlas-roll-check')).toBeNull();
  });
});

describe('a roll-under check, in words', () => {
  it('tells a screen reader the outcome', () => {
    expect(rollAnnouncement(checked({ target: 49, passed: true, levels: 3 }), undefined)).toBe('1d100: rolled 14. Success vs 49 · SL +3.');
  });

  it('is named by the parts of its target', () => {
    const terms = [{ label: 'Melee', value: 30 }, { label: 'Easy', value: 40 }];
    expect(rollName(checked({ target: 70, terms, passed: true }))).toBe('Melee + Easy');
  });
});
