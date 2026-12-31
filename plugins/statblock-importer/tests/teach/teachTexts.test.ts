import { describe, expect, it } from 'vitest';
import type { TeachState } from '../../src/teach/teachMachine';
import { teachBarText, teachLine } from '../../src/ui/scan/book/teachTexts';

describe('the line over the spread while a book is taught', () => {
  const settled: TeachState = { phase: { kind: 'settled' }, step: 3, read: true, toCheck: 2, unsure: [], fixes: [] };

  it('says that a step failed as an alert, and nothing while the book is read', () => {
    expect(teachLine({ ...settled, phase: { kind: 'failed', message: 'The PDF reader was closed.' } })).toEqual({ text: 'The book could not be read again, so nothing was changed: The PDF reader was closed.', alert: true });
    expect(teachLine({ ...settled, phase: { kind: 'reading' } })).toBeNull();
  });

  it('never says that all is checked: the reading doubts nothing, which nobody may have looked at', () => {
    expect([teachLine(settled), teachBarText(settled, 0), teachBarText(settled, 2)]).toEqual([null, '', '2 to check']);
  });
});
