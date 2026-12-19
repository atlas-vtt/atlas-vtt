import { describe, expect, it } from 'vitest';
import { shiftInside } from '../../src/ui/read/useInsideView';

describe('a popover kept inside the spread view', () => {
  const view = { left: 0, right: 800 };

  it('stays where it stands when it fits', () => {
    expect(shiftInside({ left: 100, right: 400 }, view)).toBe(0);
  });

  it('moves left past the right edge, keeping the margin', () => {
    expect(shiftInside({ left: 600, right: 891 }, view)).toBe(-99);
  });

  it('never moves past the left edge, even when wider than the view', () => {
    expect(shiftInside({ left: 20, right: 900 }, view)).toBe(-12);
  });

  it('moves right when it starts left of the view', () => {
    expect(shiftInside({ left: -40, right: 250 }, view)).toBe(48);
  });
});
