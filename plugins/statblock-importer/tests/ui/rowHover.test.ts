import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

describe('a row or a token of the strip under the pointer', () => {
  it.each(['.asi-import-row', '.asi-token-cell'])('takes its ground at once, and fades only as the pointer leaves: %s', (selector) => {
    expect(declarations(`.asi-importer ${selector}:hover`)).toContain('transition-duration: 0s, 260ms');
    expect(declarations(`.asi-importer ${selector}`).some((each) => each.startsWith('transition: background-color'))).toBe(true);
  });
});
