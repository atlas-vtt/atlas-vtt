// @vitest-environment jsdom
import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatblockRenderer } from '../../src/app/react/components/statblock/StatblockRenderer';
import type { StatblockLayout } from '../../src/app/react/components/statblock/statblockTypes';

const LAYOUT: StatblockLayout = {
  name: 'Test',
  id: 'test',
  blocks: [
    { type: 'saves', id: 'saves', properties: ['saves'], display: 'Saves' },
    { type: 'saves', id: 'skills', properties: ['skillsaves'], display: 'Skills' },
  ],
};

function drawnLines(monster: Record<string, unknown>): { text: string[]; rolls: string[] } {
  const { container } = render(<StatblockRenderer layout={LAYOUT} monster={monster} />);
  const lines = Array.from(container.querySelectorAll('.atlas-sb-property'));
  return {
    text: lines.map((line) => line.querySelector('.atlas-sb-property-name + *')?.textContent ?? ''),
    rolls: Array.from(container.querySelectorAll('.atlas-dice-link'), (link) => link.textContent ?? ''),
  };
}

describe('saves and skills of a Fantasy Statblocks layout', () => {
  it('sign and roll a number written as text as they do a bare number', () => {
    const drawn = drawnLines({
      saves: [{ intelligence: '9' }, { wisdom: 6 }, { charisma: '+8' }, { constitution: '-1' }],
      skillsaves: [{ arcana: 13 }, { history: '9' }],
    });

    expect(drawn.text).toEqual(['Intelligence +9, Wisdom +6, Charisma +8, Constitution -1', 'Arcana +13, History +9']);
    expect(drawn.rolls).toEqual(['+9', '+6', '+8', '-1', '+13', '+9']);
  });

  it('show a value that is not a number as it is written', () => {
    const drawn = drawnLines({ saves: [{ dexterity: 'advantage' }, { strength: '1/2' }] });

    expect(drawn.text).toEqual(['Dexterity advantage, Strength 1/2']);
    expect(drawn.rolls).toEqual([]);
  });
});
