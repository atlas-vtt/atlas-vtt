/** A pseudo-random number generator of its own seed (mulberry32), so an order of events is made again from its seed alone. */
export function seeded(seed: number): (below: number) => number {
  let state = seed >>> 0;
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * below);
  };
}

/** Each step in words, for a failure's message: its kind and values joined by colons. */
export const described = (steps: readonly object[]): string => steps.map((step) => Object.values(step).map((value: unknown) => value ?? '-').join(':')).join(' ');
