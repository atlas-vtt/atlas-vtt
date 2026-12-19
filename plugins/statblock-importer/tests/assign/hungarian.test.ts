import { describe, expect, it } from 'vitest';
import { solveAssignment, solveWithNone } from '../../src/textReader/assign/hungarian';

function bruteForce(costs: number[][]): number {
  const rows = costs.length;
  const cols = costs[0]?.length ?? 0;
  let best = Infinity;
  const used = new Array<boolean>(cols).fill(false);
  const walk = (row: number, sum: number, assigned: number): void => {
    if (row === rows) {
      if (assigned === Math.min(rows, cols)) best = Math.min(best, sum);
      return;
    }
    if (rows > cols) walk(row + 1, sum, assigned);
    for (let j = 0; j < cols; j++) {
      if (used[j]) continue;
      used[j] = true;
      walk(row + 1, sum + (costs[row]?.[j] ?? 0), assigned + 1);
      used[j] = false;
    }
  };
  walk(0, 0, 0);
  return best;
}

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe('solveAssignment', () => {
  it('pairs a square matrix at the least cost', () => {
    const result = solveAssignment([
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ]);
    expect(result.cost).toBe(5);
    expect(result.columns).toEqual([1, 0, 2]);
  });

  it('matches brute force on rectangular matrices both ways', () => {
    const random = seeded(7);
    for (let trial = 0; trial < 60; trial++) {
      const rows = 1 + Math.floor(random() * 5);
      const cols = 1 + Math.floor(random() * 5);
      const costs = Array.from({ length: rows }, () =>
        Array.from({ length: cols }, () => Math.round(random() * 20)),
      );
      const result = solveAssignment(costs);
      expect(result.cost).toBe(bruteForce(costs));
      const taken = result.columns.filter((c) => c >= 0);
      expect(new Set(taken).size).toBe(taken.length);
      expect(taken.length).toBe(Math.min(rows, cols));
    }
  });

  it('handles empty input', () => {
    expect(solveAssignment([]).columns).toEqual([]);
    expect(solveAssignment([[], []]).columns).toEqual([-1, -1]);
  });
});

describe('solveWithNone', () => {
  it('leaves a row unpaired when every pairing costs more than none', () => {
    const result = solveWithNone(
      [
        [1, 9],
        [9, 9],
      ],
      () => 5,
    );
    expect(result.columns).toEqual([0, -1]);
    expect(result.cost).toBe(6);
  });

  it('never gives two rows the same column', () => {
    const result = solveWithNone([[0], [0], [0]], () => 1);
    expect(result.columns.filter((c) => c === 0)).toHaveLength(1);
    expect(result.cost).toBe(2);
  });
});
