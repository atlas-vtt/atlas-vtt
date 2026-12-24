import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('a token\'s row, its picture pressed', () => {
  it('is tinted whole, and the picture takes no tint of its own', () => {
    expect(declarations('.asi-importer .asi-token-row:has(> .asi-token-row__show:active:not(:disabled))').some((each) => each.startsWith('background-image: linear-gradient('))).toBe(true);
    expect(declarations('.asi-importer .asi-token-row__show')).toContain('background-size: 0 0');
  });
});

describe('a token\'s row under the pointer', () => {
  it('takes its ground and shows its button at once, and fades only as the pointer leaves', () => {
    expect(declarations('.asi-importer .asi-token-row:hover')).toContain('transition-duration: 0s');
    expect(declarations('.asi-importer .asi-token-row:hover .asi-token-row__remove')).toContain('transition-duration: 0s');
    expect(declarations('.asi-importer .asi-token-row').some((each) => each.startsWith('transition: background-color'))).toBe(true);
  });
});
