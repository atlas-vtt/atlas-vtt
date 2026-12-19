import { describe, expect, it } from 'vitest';
import { kindProbe } from '../../src/textReader/teach/boxes/kindProbe';
import { record } from '../support/jobFixtures';

const records = [
  record(0, { variant: 'v1', detection: { score: 0.9, reasons: [] } }),
  record(1, { variant: 'v2', detection: { score: 0.6, reasons: [] } }),
  record(2, { variant: 'v2', detection: { score: 0.8, reasons: [] } }),
  record(3, { variant: 'v3', detection: { score: 0.95, reasons: [] } }),
];

describe('kindProbe', () => {
  it('asks about the kind with the most records by its surest record', () => {
    expect(kindProbe(records, new Set(['v1']))).toBe(2);
  });

  it('asks about the surer of two kinds of as many records', () => {
    expect(kindProbe(records, new Set(['v2']))).toBe(3);
  });

  it('asks nothing once every kind is taught, found or answered', () => {
    expect(kindProbe(records, new Set(['v1', 'v2', 'v3']))).toBeNull();
  });
});
