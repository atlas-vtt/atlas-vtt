// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { layoutHeight } from '../../src/ui/common/observeScrollerRect';

describe('a virtual list\'s row height', () => {
  it('is the row\'s laid out height, not its rectangle on screen, which a panel flying in scales', () => {
    const row = document.createElement('li');
    Object.defineProperty(row, 'offsetHeight', { value: 30 });
    row.getBoundingClientRect = (): DOMRect => DOMRect.fromRect({ width: 90, height: 11.4 });
    expect(layoutHeight(row, 36)).toBe(30);
  });

  it('is the estimate for a row not laid out yet', () => {
    expect(layoutHeight(document.createElement('li'), 36)).toBe(36);
  });
});
