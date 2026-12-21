import { describe, expect, it } from 'vitest';
import { bookLine } from '../../src/ui/library/bookLine';

describe('the line under a book\'s title', () => {
  it('says its statblocks, how many have art and whether it is imported, or how far it is read', () => {
    expect(bookLine({ stage: { kind: 'draft', statblocks: 48, withArt: 10, save: 'changed' } })).toBe('48 statblocks · 10 with art · Changes since importing');
    expect(bookLine({ stage: { kind: 'draft', statblocks: 1, withArt: 0, save: 'unsaved' } })).toBe('1 statblock · 0 with art · Not imported yet');
    expect(bookLine({ stage: { kind: 'reading', share: 0.426, found: 3 } })).toBe('Reading · 43 %');
    expect(bookLine({ stage: { kind: 'read', found: 12 } })).toBe('12 statblocks found');
    expect(bookLine({ stage: { kind: 'read', found: 0 } })).toBe('No statblocks found');
    expect(bookLine({ stage: { kind: 'stopped', share: 0.25, found: 1 } })).toBe('Stopped at 25 % · 1 statblock found');
  });
});
