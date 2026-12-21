import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

const zIndex = (selector: string): number => Number(declarations(selector).find((each) => each.startsWith('z-index:'))?.slice('z-index:'.length));

describe('the line over the spread', () => {
  it('stands over a question\'s card on the page, so the card covers none of what the line says', () => {
    expect(zIndex('.asi-importer .asi-book-status')).toBeGreaterThan(zIndex('.asi-importer .asi-teach-card'));
  });
});
