import { describe, expect, it } from 'vitest';
import { teachLine } from '../../src/ui/scan/book/teachTexts';

describe('the line over the spread while a book is taught', () => {
  it('says it is confident with how many statblocks it found, and that a step failed as an alert', () => {
    expect(teachLine({ phase: { kind: 'settled' }, step: 3, found: 1, toCheck: null, unsure: [], fixes: [] }, 1, true)).toEqual({ text: 'Confident now: 1 statblock found.', alert: false });
    expect(teachLine({ phase: { kind: 'settled' }, step: 3, found: 140, toCheck: null, unsure: [], fixes: [] }, 1, true)).toEqual({ text: 'Confident now: 140 statblocks found.', alert: false });
    expect(teachLine({ phase: { kind: 'failed', message: 'The PDF reader was closed.' }, step: 3, found: 140, toCheck: null, unsure: [], fixes: [] }, 1, true)).toEqual({ text: 'The book could not be read again, so nothing was changed: The PDF reader was closed.', alert: true });
    expect(teachLine({ phase: { kind: 'reading' }, step: 3, found: 140, toCheck: null, unsure: [], fixes: [] }, 1, true)).toBeNull();
  });

  it('says every field is checked once no question the bar counts is left, whatever the reading still doubts where the screen asks nothing', () => {
    const settled = { phase: { kind: 'settled' }, step: 3, found: 12, toCheck: 2, unsure: [], fixes: [] } as const;
    expect(teachLine(settled, 0, true)).toEqual({ text: 'Every field checked. Ready to import.', alert: false });
    expect(teachLine(settled, 1, true)).toEqual({ text: 'Confident now: 12 statblocks found.', alert: false });
    // Nothing is ticked: nothing is ready to import.
    expect(teachLine(settled, 0, false)).toEqual({ text: 'Confident now: 12 statblocks found.', alert: false });
  });
});
