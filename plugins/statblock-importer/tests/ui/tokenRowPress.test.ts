import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('a token\'s row, its picture pressed', () => {
  it('is tinted whole, and the picture takes no tint of its own', () => {
    expect(declarations('.asi-importer .asi-token-row:has(> .asi-token-row__show:active:not(:disabled))').some((each) => each.startsWith('background-image: linear-gradient('))).toBe(true);
    expect(declarations('.asi-importer .asi-token-row__show')).toContain('background-size: 0 0');
  });
});
