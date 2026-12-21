import { describe, expect, it } from 'vitest';
import { IDLE_TEACHING } from '../../src/teach/teachMachine';
import { teachLine } from '../../src/ui/scan/book/teachTexts';

const BROWSE = { kind: 'browse' } as const;

describe('the line over the spread while a book is taught', () => {
  it('says how to box while statblocks are drawn, and how to box the one asked about', () => {
    expect(teachLine(IDLE_TEACHING, { kind: 'box', for: 'teach', drag: null })?.text).toBe('Drag a box around a whole statblock, or Shift+drag its parts and press Escape when done.');
    expect(teachLine(IDLE_TEACHING, { kind: 'box', for: 'adjust', drag: null })?.text).toBe('Drag the statblock\'s box. Shift+drag adds a part. Escape cancels.');
    expect(teachLine(IDLE_TEACHING, { kind: 'box', for: 'add', drag: null })).toBeNull();
  });

  it('says it is confident with how many statblocks it found, and that a step failed as an alert', () => {
    expect(teachLine({ phase: { kind: 'settled' }, step: 3, found: 1, toCheck: null, unsure: [], fixes: [] }, BROWSE)).toEqual({ text: 'Confident now: 1 statblock found.', alert: false });
    expect(teachLine({ phase: { kind: 'settled' }, step: 3, found: 140, toCheck: null, unsure: [], fixes: [] }, BROWSE)).toEqual({ text: 'Confident now: 140 statblocks found.', alert: false });
    expect(teachLine({ phase: { kind: 'failed', message: 'The PDF reader was closed.' }, step: 3, found: 140, toCheck: null, unsure: [], fixes: [] }, BROWSE)).toEqual({ text: 'The book could not be read again: The PDF reader was closed.', alert: true });
    expect(teachLine({ phase: { kind: 'reading' }, step: 3, found: 140, toCheck: null, unsure: [], fixes: [] }, BROWSE)).toBeNull();
  });

  it('says every field is checked once no question the bar counts is left, whatever the reading still doubts where the screen asks nothing', () => {
    const settled = { phase: { kind: 'settled' }, step: 3, found: 12, toCheck: 2, unsure: [], fixes: [] } as const;
    expect(teachLine(settled, BROWSE, 0)).toEqual({ text: 'Every field checked. Ready to import.', alert: false });
    expect(teachLine(settled, BROWSE, 1)).toEqual({ text: 'Confident now: 12 statblocks found.', alert: false });
  });
});
